// End-to-end check of the Reader in the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-read.mjs <dir> [screenshot dir]
//    <dir> holds big.pdf (> 2 MB, 200 pages, "Needle" on every 50th page), 300-pages.pdf,
//    outline.pdf and encrypted-password-secret.pdf (copies of the generated fixtures).
//
// Checks range loading (the big file is never read whole), virtualization, keyboard
// navigation, find, zoom, layouts, night pages, sidebar thumbnails + contents, recent
// files with resume, the password flow and a recent file that has disappeared.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const f = (n) => path.join(dir, n);
for (const n of ['big.pdf', '300-pages.pdf', 'outline.pdf', 'encrypted-password-secret.pdf']) {
	if (!fs.existsSync(f(n))) throw new Error(`missing ${n}; usage: desktop-read.mjs <dir>`);
}
const bigSize = fs.statSync(f('big.pdf')).size;
fs.copyFileSync(f('300-pages.pdf'), f('gone.pdf'));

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

// Start from an empty recent list and default reader settings.
await page.goto('http://localhost:1420/read', { waitUntil: 'networkidle' });
await page.evaluate(async () => {
	const inv = window.__TAURI_INTERNALS__.invoke;
	await inv('prefs_set', { key: 'recent', value: [] });
	await inv('prefs_set', { key: 'reader', value: {} });
});
await page.reload({ waitUntil: 'networkidle' });

// Count bytes fetched through read_range (IPC goes over http://ipc.localhost/<command>).
const loaded = { calls: 0, bytes: 0 };
page.on('response', async (r) => {
	if (!r.url().includes('/read_range')) return;
	loaded.calls++;
	loaded.bytes += (await r.body().catch(() => Buffer.alloc(0))).length;
});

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

// ---- big file: range loading + virtualization -------------------------------
await drop([f('big.pdf')]);
await page.waitForFunction(
	() => document.querySelectorAll('.pdfViewer .page').length === 200,
	null,
	{
		timeout: 20000
	}
);
await page.waitForSelector('.pdfViewer .page canvas', { timeout: 15000 });
await page.waitForTimeout(1500);
check('range loading', loaded.calls > 0 && loaded.bytes < bigSize / 2, JSON.stringify(loaded));
const canvases = await page.locator('.pdfViewer .page canvas').count();
check('virtualized', canvases > 0 && canvases < 15, `canvases=${canvases}`);
check('text layer', (await page.locator('.textLayer').first().innerText()).includes('Big page 1'));

// ---- keyboard ----------------------------------------------------------------
await page.locator('.scroller').focus();
await page.keyboard.press('End');
await waitPage(200);
await page.keyboard.press('Home');
await waitPage(1);
await page.keyboard.press('ArrowRight');
await waitPage(2);
await page.keyboard.press('PageDown');
await waitPage(3);
await page.keyboard.press('ArrowLeft');
await waitPage(2);
await page.keyboard.press('Control+g');
await page.keyboard.type('150');
await page.keyboard.press('Enter');
await waitPage(150);
check('keyboard navigation', true);

// ---- find --------------------------------------------------------------------
await page.keyboard.press('Control+f');
await page.locator('.find input').fill('needle');
await page.waitForFunction(
	() => document.querySelector('.find .status')?.textContent?.includes('of 4'),
	null,
	{
		timeout: 20000
	}
);
const firstHit = await page.locator('.find .status').innerText();
await page.keyboard.press('Enter');
await page.waitForFunction(
	(t) => document.querySelector('.find .status')?.textContent !== t,
	firstHit
);
const secondHit = await page.locator('.find .status').innerText();
await page.waitForSelector('.textLayer .highlight.selected', { timeout: 8000 });
check(
	'find',
	/of 4/.test(firstHit) && /of 4/.test(secondHit) && firstHit !== secondHit,
	`${firstHit} → ${secondHit}`
);
await page.locator('.find input').fill('zzqx');
await page.waitForFunction(() =>
	document.querySelector('.find .status')?.textContent?.includes('No matches')
);
check('find, no matches', true);
await page.keyboard.press('Escape');
check('find closes', (await page.locator('.find').count()) === 0);

// ---- zoom --------------------------------------------------------------------
const zoom = page.getByLabel('Zoom', { exact: true });
await zoom.selectOption('2');
await page.waitForFunction(() =>
	/200/.test(document.querySelector('select.zoom')?.selectedOptions[0]?.textContent ?? '')
);
const w200 = await page
	.locator('.pdfViewer .page')
	.first()
	.evaluate((e) => e.getBoundingClientRect().width);
await zoom.selectOption('1');
await page.waitForTimeout(300);
const w100 = await page
	.locator('.pdfViewer .page')
	.first()
	.evaluate((e) => e.getBoundingClientRect().width);
await page.locator('.scroller').focus();
await page.keyboard.press('Control+=');
await page.waitForTimeout(300);
const wPlus = await page
	.locator('.pdfViewer .page')
	.first()
	.evaluate((e) => e.getBoundingClientRect().width);
const box = await page.locator('.stage').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -200);
await page.keyboard.up('Control');
await page.waitForTimeout(500);
const wWheel = await page
	.locator('.pdfViewer .page')
	.first()
	.evaluate((e) => e.getBoundingClientRect().width);
await zoom.selectOption('page-width');
check(
	'zoom',
	Math.abs(w200 / w100 - 2) < 0.05 && wPlus > w100 && wWheel > wPlus,
	JSON.stringify({ w100, w200, wPlus, wWheel })
);

// ---- layouts -----------------------------------------------------------------
const layout = page.getByLabel('Page layout');
await layout.selectOption('spread');
await page.waitForSelector('.pdfViewer .spread');
const firstSpread = await page.locator('.pdfViewer .spread').first().locator('.page').count();
await layout.selectOption('cover');
await page.waitForTimeout(300);
const coverSpread = await page.locator('.pdfViewer .spread').first().locator('.page').count();
await layout.selectOption('single');
// Single page: PDF.js keeps only the current page in the document.
await page.waitForFunction(() => document.querySelectorAll('.pdfViewer .page').length === 1);
const singleAt = await pageNo();
await page.locator('.scroller').focus();
await page.keyboard.press('ArrowRight');
await waitPage(Number(singleAt) + 1);
await layout.selectOption('continuous');
await page.waitForFunction(() => document.querySelectorAll('.pdfViewer .page').length === 200);
await page.keyboard.press('Control+g');
await page.keyboard.type('150');
await page.keyboard.press('Enter');
await waitPage(150);
check(
	'layouts',
	firstSpread === 2 && coverSpread === 1,
	`spread=${firstSpread} cover=${coverSpread}`
);

// ---- night pages -------------------------------------------------------------
await page.getByRole('button', { name: 'Night pages' }).click();
await page.waitForSelector('.reader.night .pdfViewer .page canvas', { timeout: 10000 });
check('night survives rebuild', (await pageNo()) === '150', `page=${await pageNo()}`);
if (shots) await page.screenshot({ path: path.join(shots, 'reader-night.png') });
await page.getByRole('button', { name: 'Night pages' }).click();
await page.waitForSelector('.reader:not(.night) .pdfViewer .page canvas', { timeout: 10000 });

// ---- sidebar: thumbnails -----------------------------------------------------
if ((await page.locator('.side').count()) === 0)
	await page.getByRole('button', { name: 'Show sidebar' }).click();
await page.waitForSelector('.thumbs img', { timeout: 10000 });
await page.locator('.thumb[aria-current="page"]').waitFor();
await page.locator('.thumbs').evaluate((e) => (e.scrollTop = 0));
await page.getByRole('button', { name: 'Page 3', exact: true }).click();
await waitPage(3);
check('thumbnail jump', true);
if (shots) await page.screenshot({ path: path.join(shots, 'reader-light.png') });

// ---- recent + resume ---------------------------------------------------------
await page.getByRole('button', { name: 'Close document' }).click();
await page.getByText('Page 3 of 200').waitFor({ timeout: 5000 });
await page
	.getByRole('button', { name: /big\.pdf/ })
	.first()
	.click();
await waitPage(3);
check('resume from recent', true);

// ---- outline -----------------------------------------------------------------
await drop([f('outline.pdf')]);
await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'outline.pdf');
await page.getByRole('radio', { name: 'Contents' }).click();
const entries = page.locator('.tree button.entry');
await entries.first().waitFor({ timeout: 5000 });
const titles = await entries.allInnerTexts();
await entries.last().click();
await page.waitForTimeout(500);
const afterOutline = await pageNo();
check(
	'outline',
	titles.length > 0 && afterOutline !== '1',
	`${titles.join(' | ')} → page ${afterOutline}`
);
await page.getByRole('radio', { name: 'Pages' }).click();

// ---- password ----------------------------------------------------------------
await drop([f('encrypted-password-secret.pdf')]);
await page.getByLabel('Password').waitFor({ timeout: 8000 });
await page.getByLabel('Password').fill('wrong');
await page.getByRole('button', { name: 'Unlock' }).click();
await page.getByText('That password is not correct.').waitFor({ timeout: 8000 });
await page.getByLabel('Password').fill('secret');
await page.getByRole('button', { name: 'Unlock' }).click();
await page.waitForSelector('.pdfViewer .page canvas', { timeout: 10000 });
check('password', true);

// ---- missing recent file -----------------------------------------------------
await drop([f('gone.pdf')]);
await page.waitForFunction(() => document.querySelector('.name')?.textContent === 'gone.pdf');
// Every dropped file is a tab now: close them all to get back to the start screen.
while (await page.locator('.reader').count()) {
	await page.getByRole('button', { name: /^Close document/ }).click();
	await page.waitForTimeout(200);
}
fs.rmSync(f('gone.pdf'));
await page.getByRole('button', { name: /^gone\.pdf/ }).click();
await page
	.getByRole('alert')
	.getByText(/moved, renamed or deleted/)
	.waitFor({ timeout: 8000 });
await page.getByRole('button', { name: 'Remove from recent' }).click();
check('missing file', (await page.getByRole('button', { name: /^gone\.pdf/ }).count()) === 0);
if (shots) await page.screenshot({ path: path.join(shots, 'reader-start.png') });

// Recent and position survive a restart of the page (prefs store on disk).
await page.waitForTimeout(600);
await page.reload({ waitUntil: 'networkidle' });
await page.getByText('Page 3 of 200').waitFor({ timeout: 5000 });
check('recent persisted', true);

check('no page errors', errors.length === 0, errors.join('\n'));
console.log(JSON.stringify(results, null, 2));
await browser.close();
if (Object.values(results).some((r) => r !== 'ok')) process.exit(1);
