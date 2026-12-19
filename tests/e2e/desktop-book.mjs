// End-to-end check of book view in the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-book.mjs <dir> [screenshot dir]
//    <dir> holds 300-pages.pdf and outline.pdf (copies of the generated fixtures).
//
// Checks: cover alone, arrow keys / buttons / click to turn, lazy rendering (only ±4
// spreads have images), jumping far, outline in book view, night pages, one page at a
// time on a narrow window, the layout is remembered, find leaves book view, and
// "Save as book view" (copy written with /PageLayout /TwoPageRight, original untouched,
// reported as already a book when reopened).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const f = (n) => path.join(dir, n);
for (const n of ['300-pages.pdf', 'outline.pdf']) {
	if (!fs.existsSync(f(n))) throw new Error(`missing ${n}; usage: desktop-book.mjs <dir>`);
}
for (const n of fs.readdirSync(dir)) if (/_book( \(\d+\))?\.pdf$/.test(n)) fs.rmSync(f(n));
const outlineBefore = fs.readFileSync(f('outline.pdf'));

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser
	.contexts()[0]
	.pages()
	.find((p) => p.url().includes('localhost:1420'));
if (!page) throw new Error('app page not found');
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// The checks below look for English text, and WebView2 follows the system language.
await page.evaluate(() => localStorage.setItem('pdfm.locale', 'en'));
const results = {};
const check = (name, ok, detail = '') => {
	results[name] = ok ? 'ok' : `FAIL ${detail}`;
};

await page.goto('http://localhost:1420/read', { waitUntil: 'networkidle' });
await page.evaluate(async () => {
	const inv = window.__TAURI_INTERNALS__.invoke;
	await inv('prefs_set', { key: 'recent', value: [] });
	await inv('prefs_set', { key: 'reader', value: {} });
	await inv('prefs_set', { key: 'outputDirs', value: {} });
});
await page.reload({ waitUntil: 'networkidle' });

const drop = (paths) =>
	page.evaluate(
		(paths) =>
			window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
				event: 'tauri://drag-drop',
				payload: { paths, position: { x: 10, y: 10 } }
			}),
		paths
	);
const pageNo = () => page.locator('.pagebox input').inputValue();
const waitPage = (n) =>
	page.waitForFunction((n) => document.querySelector('.pagebox input')?.value === String(n), n, {
		timeout: 8000
	});
/** Page numbers of the leaves page-flip currently shows. */
const visible = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.book .leaf')]
			.filter((l) => getComputedStyle(l).display !== 'none')
			.map((l) => Number(l.dataset.page))
			.sort((a, b) => a - b)
	);
/** Page numbers that currently hold an image. */
const withImage = () =>
	page.evaluate(() =>
		[...document.querySelectorAll('.book .leaf')]
			.filter((l) => l.querySelector('img[src]'))
			.map((l) => Number(l.dataset.page))
	);
const settle = () => page.waitForTimeout(900); // turning animation is 650 ms
const shot = async (name) => {
	if (shots) await page.screenshot({ path: path.join(shots, name) });
};

// ---- 300 pages: lazy window -------------------------------------------------
await drop([f('300-pages.pdf')]);
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
await page.selectOption('select[aria-label="Page layout"]', 'book');
await page.waitForSelector('.book .stf__block', { timeout: 8000 });
await page.waitForFunction(
	() => document.querySelector('.book .leaf[data-page="1"] img[src]'),
	null,
	{
		timeout: 10000
	}
);
check(
	'book view opens on the cover, alone',
	JSON.stringify(await visible()) === '[1]',
	JSON.stringify(await visible())
);
check('pdf.js viewer is gone in book view', (await page.locator('.pdfViewer').count()) === 0);
check(
	'zoom controls hidden in book view',
	(await page.locator('select[aria-label="Zoom"]').count()) === 0
);

await page.keyboard.press('ArrowRight');
await settle();
check(
	'arrow right turns to pages 2–3',
	(await pageNo()) === '2' && JSON.stringify(await visible()) === '[2,3]',
	`${await pageNo()} ${JSON.stringify(await visible())}`
);
await page.getByRole('button', { name: 'Next page' }).click();
await settle();
check('next button turns a spread', (await pageNo()) === '4');
await page.keyboard.press('ArrowLeft');
await settle();
check('arrow left turns back', (await pageNo()) === '2');

// Let the window fill, then count: ±4 spreads around pages 2–3 = pages 1–11 at most.
await page.waitForTimeout(2500);
let imgs = await withImage();
check(
	'only ±4 spreads have images',
	imgs.length > 0 && imgs.length <= 18 && Math.max(...imgs) <= 11,
	JSON.stringify(imgs)
);

// Jump far with the page box: images move with the reader.
await page.locator('.pagebox input').fill('150');
await page.locator('.pagebox input').press('Enter');
await waitPage(150).catch(() => {});
await page.waitForFunction(
	() => document.querySelector('.book .leaf[data-page="150"] img[src]'),
	null,
	{
		timeout: 10000
	}
);
await page.waitForTimeout(2500);
imgs = await withImage();
check(
	'jump to page 150',
	(await pageNo()) === '150' && (await visible()).includes(150),
	`${await pageNo()} ${JSON.stringify(await visible())}`
);
check(
	'far pages are released after a jump',
	imgs.length <= 18 && imgs.every((n) => n >= 140 && n <= 160) && !imgs.includes(1),
	JSON.stringify(imgs)
);
await page.keyboard.press('End');
await settle();
check('End shows the last page', (await visible()).includes(300), JSON.stringify(await visible()));
await page.keyboard.press('Home');
await settle();
check('Home shows the cover', JSON.stringify(await visible()) === '[1]');

// Click on the right half of the book turns forward.
const box = await page.locator('.book .stf__block').boundingBox();
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
await settle();
check('click on the right page turns forward', (await pageNo()) === '2', await pageNo());

// ---- remembered across reloads --------------------------------------------------
await page.waitForTimeout(500);
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.recent button', { hasText: '300-pages.pdf' }).first().click();
await page.waitForSelector('.book .stf__block', { timeout: 10000 });
await page.waitForTimeout(800);
check(
	'book view and position are remembered',
	(await pageNo()) === '2' && (await visible()).includes(2),
	`${await pageNo()}`
);

// ---- outline.pdf: bookmarks, night, narrow, save -------------------------------
await drop([f('outline.pdf')]);
await page.waitForSelector('.book .stf__block', { timeout: 10000 });
await page.waitForFunction(() => document.querySelector('.book .leaf img[src]'), null, {
	timeout: 10000
});
await page.waitForTimeout(800);
await shot('book-light.png');

// Contents in the sidebar jumps in book view too.
await page.getByRole('radio', { name: 'Contents' }).click();
await page.waitForSelector('[role="tree"] .entry', { timeout: 8000 });
const entry = page.locator('[role="tree"] .entry').last();
if (await entry.count()) {
	const target = await entry
		.locator('.pg')
		.textContent()
		.catch(() => null);
	await entry.click();
	await settle();
	const want = Number((target ?? '').trim());
	check(
		'outline jumps in book view',
		want > 0 && (await visible()).includes(want),
		`${target} → ${JSON.stringify(await visible())}`
	);
} else check('outline jumps in book view', false, 'no outline entries');

// Night pages: images are re-rendered.
const before = await page.locator('.book .leaf img[src]').first().getAttribute('src');
await page.getByRole('button', { name: 'Night pages' }).click();
await page.waitForFunction(
	(b) => {
		const s = document.querySelector('.book .leaf img[src]')?.getAttribute('src');
		return s && s !== b;
	},
	before,
	{ timeout: 10000 }
);
await page.waitForTimeout(800);
check('night pages re-render the book', true);
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(400);
await shot('book-dark-night.png');
await page.getByRole('button', { name: 'Night pages' }).click();
await page.emulateMedia({ colorScheme: 'light' });

// Narrow window: one page at a time.
await page.setViewportSize({ width: 420, height: 820 });
await page.waitForTimeout(1200);
const narrowVisible = await visible();
check('narrow window shows one page', narrowVisible.length === 1, JSON.stringify(narrowVisible));
await page.keyboard.press('ArrowRight');
await settle();
check('narrow: arrow right moves one page', (await visible()).length === 1);
await shot('book-narrow.png');
// Back to the window's own size.
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.clearDeviceMetricsOverride');
await page.waitForTimeout(1200);
check('wide again shows a spread or the cover', (await visible()).length >= 1);

// Save as book view.
await page.getByRole('button', { name: 'Save as book view…' }).click();
await page.waitForSelector('dialog[open] .notes li', { timeout: 8000 });
const notes = await page.locator('dialog[open] .notes li').allTextContents();
check(
	'save dialog explains the change',
	notes.some((n) => /cover on its own/.test(n)) && notes.some((n) => /bookmarks panel/.test(n)),
	JSON.stringify(notes)
);
check('default name', (await page.locator('#book-name').inputValue()) === 'outline_book.pdf');
await shot('book-save-dialog.png');
await page.getByRole('button', { name: 'Save copy' }).click();
await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 8000 });
await page.waitForTimeout(500);
const out = f('outline_book.pdf');
const outOk = fs.existsSync(out);
const bytes = outOk ? fs.readFileSync(out) : Buffer.alloc(0);
check(
	'copy written as an incremental update',
	outOk &&
		bytes.subarray(0, outlineBefore.length).equals(outlineBefore) &&
		bytes.includes('/TwoPageRight') &&
		bytes.includes('/UseOutlines'),
	outOk ? `${bytes.length} bytes` : 'no file'
);
check('original untouched', fs.readFileSync(f('outline.pdf')).equals(outlineBefore));

// The copy opens, and is reported as already a book.
await drop([out]);
await page.waitForSelector('.book .stf__block', { timeout: 10000 });
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Save as book view…' }).click();
await page.waitForSelector('dialog[open] .notes li', { timeout: 8000 });
const again = await page.locator('dialog[open] .notes li').first().textContent();
check('copy is already a book', /already opens as a book/.test(again ?? ''), again ?? '');
check(
	'no save button when nothing would change',
	(await page.getByRole('button', { name: 'Save copy' }).count()) === 0
);
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 8000 });
// The back button (Android) closes a dialog and stays in the Reader. Saving and Esc above
// must not have left history entries behind, or Back would land elsewhere.
const readUrl = page.url();
await page.getByRole('button', { name: 'Save as book view…' }).click();
await page.waitForSelector('dialog[open]');
await page.goBack();
await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 8000 });
await page.waitForTimeout(300);
check(
	'Back closes the dialog and stays in book view',
	page.url() === readUrl && (await page.locator('.book .stf__block').count()) > 0,
	page.url()
);

// Find leaves book view.
await page.waitForTimeout(300);
await page.keyboard.press('Control+f');
await page.waitForSelector('.find input', { timeout: 5000 });
await page.waitForSelector('.pdfViewer .page', { timeout: 10000 });
check('Ctrl+F leaves book view and opens find', (await page.locator('.book').count()) === 0);
await page.keyboard.press('Escape');
await page.selectOption('select[aria-label="Page layout"]', 'continuous');

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(JSON.stringify(results, null, 2));
const failed = Object.values(results).filter((v) => v !== 'ok').length;
console.log(failed ? `${failed} FAILED` : 'all ok');
await browser.close();
process.exit(failed ? 1 : 0);
