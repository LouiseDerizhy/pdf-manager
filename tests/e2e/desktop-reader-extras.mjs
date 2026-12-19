// End-to-end check of the Reader extras in the real desktop app (Windows / WebView2):
// tabs (R11), personal bookmarks + notes (R9), presentation and full screen (R8),
// quick actions to Split / Merge / Compress (R13), and Compress "Compare" (SPEC 4).
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-reader-extras.mjs <dir> [screenshot dir]
//    <dir> holds 300-pages.pdf, outline.pdf and photos.pdf (generated fixtures).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const axeSource = fs.readFileSync(
	createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
	'utf8'
);

const dir = path.resolve(process.argv[2] ?? '');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const f = (n) => path.join(dir, n);
for (const n of ['300-pages.pdf', 'outline.pdf', 'photos.pdf']) {
	if (!fs.existsSync(f(n))) throw new Error(`missing ${n}; usage: desktop-reader-extras.mjs <dir>`);
}
for (const n of fs.readdirSync(dir)) if (n.includes('_compressed')) fs.rmSync(f(n));
const before = Object.fromEntries(
	['300-pages.pdf', 'outline.pdf', 'photos.pdf'].map((n) => [n, fs.readFileSync(f(n))])
);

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
const shot = (n) => shots && page.screenshot({ path: path.join(shots, `extras-${n}.png`) });
/** axe-core WCAG 2.1 AA on the current screen (text layers are transparent by design). */
async function audit(label) {
	await page.evaluate(axeSource);
	const v = await page.evaluate(async () => {
		// eslint-disable-next-line no-undef
		const r = await axe.run(document, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
			exclude: [['.textLayer']]
		});
		return r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`);
	});
	check(`axe ${label}`, v.length === 0, JSON.stringify(v));
}

await page.goto('http://localhost:1420/read', { waitUntil: 'networkidle' });
await page.evaluate(async () => {
	const inv = window.__TAURI_INTERNALS__.invoke;
	await inv('prefs_set', { key: 'recent', value: [] });
	await inv('prefs_set', { key: 'reader', value: {} });
	await inv('prefs_set', { key: 'marks', value: [] });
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
		timeout: 10000
	});
const shown = () => page.locator('.reader .bar .name').innerText();
const tabNames = () => page.locator('[role="tab"]').allInnerTexts();

// ---- tabs ----------------------------------------------------------------------
await drop([f('outline.pdf'), f('300-pages.pdf')]);
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
check('two files open as two tabs', (await tabNames()).length === 2, String(await tabNames()));
check('first dropped file is shown', (await shown()) === 'outline.pdf', await shown());
await page.locator('.pagebox input').fill('7');
await page.locator('.pagebox input').press('Enter');
await waitPage(7);
await page.getByRole('tab', { name: '300-pages.pdf' }).click();
await page.waitForFunction(
	() => document.querySelector('.reader .bar .name')?.textContent === '300-pages.pdf'
);
await page.waitForSelector('.pdfViewer .page');
await page.locator('.pagebox input').fill('120');
await page.locator('.pagebox input').press('Enter');
await waitPage(120);
await page.keyboard.press('Control+Tab');
await page.waitForFunction(
	() => document.querySelector('.reader .bar .name')?.textContent === 'outline.pdf'
);
await waitPage(7);
check('Ctrl+Tab switches back and keeps the page', (await pageNo()) === '7');
await shot('tabs');
// Tabs survive a visit to another feature.
await page.locator('nav.sidebar a[href$="/merge"]').click();
await page.waitForURL(/merge/);
await page.locator('nav.sidebar a[href$="/read"]').click();
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
check(
	'tabs are kept while visiting other features',
	(await tabNames()).length === 2 && (await shown()) === 'outline.pdf',
	String(await tabNames())
);
// Keyboard on the tab list.
await page.getByRole('tab', { name: 'outline.pdf' }).focus();
await page.keyboard.press('ArrowRight');
await page.waitForFunction(
	() => document.querySelector('.reader .bar .name')?.textContent === '300-pages.pdf'
);
check('arrow keys move between tabs', (await shown()) === '300-pages.pdf');
await page.waitForSelector('.pdfViewer .page');
await page.waitForTimeout(500);
check('arrow keys on the tabs do not turn the page', (await pageNo()) === '120', await pageNo());

// ---- bookmarks and notes --------------------------------------------------------
await page.locator('.scroller').focus();
await page.keyboard.press('Control+d');
check(
	'Ctrl+D bookmarks the page',
	(await page.getByRole('button', { name: /Remove bookmark from this page/ }).count()) === 1
);
await page.getByRole('radio', { name: 'Bookmarks' }).click();
const items = page.locator('.marks li');
check('bookmark listed in the sidebar', (await items.count()) === 1);
await page.getByRole('textbox', { name: 'Note for page 120' }).fill('Check the totals here');
await page.locator('.pagebox input').fill('3');
await page.locator('.pagebox input').press('Enter');
await waitPage(3);
await page.getByRole('button', { name: /^Bookmark this page/ }).click();
check(
	'marks sorted by page',
	JSON.stringify(await page.locator('.mark-go').allInnerTexts()) ===
		JSON.stringify(['Page 3', 'Page 120']),
	String(await page.locator('.mark-go').allInnerTexts())
);
await page.locator('.mark-go', { hasText: 'Page 120' }).click();
await waitPage(120);
check('a bookmark jumps to its page', (await pageNo()) === '120');
await shot('marks');
await audit('tabs and bookmarks');
await page.waitForTimeout(600); // settings are written after 300 ms
// A reload is an app restart: tabs are per session, bookmarks are kept.
await page.reload({ waitUntil: 'networkidle' });
await drop([f('300-pages.pdf'), f('outline.pdf')]);
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
const stored = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('prefs_get'));
const set = stored.marks?.find((s) => s.file.path?.endsWith('300-pages.pdf'));
check(
	'bookmarks and the note are saved locally',
	set?.marks.length === 2 && set.marks[1].note === 'Check the totals here',
	JSON.stringify(stored.marks)
);
check(
	'PDF files are not modified by bookmarks',
	fs.readFileSync(f('300-pages.pdf')).equals(before['300-pages.pdf'])
);
await page.getByRole('button', { name: 'Remove bookmark on page 3' }).click();
check('a bookmark can be removed', (await page.locator('.marks li').count()) === 1);

// ---- presentation and full screen -------------------------------------------------
const readerPrefs = async () =>
	(await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('prefs_get'))).reader ?? {};
const prefsBefore = JSON.stringify(await readerPrefs());
const winH = await page.evaluate(() => window.innerHeight);
await page.keyboard.press('F5');
await page.waitForSelector('.reader.presenting');
await page.waitForTimeout(800);
const pres = await page.evaluate(() => ({
	bar: getComputedStyle(document.querySelector('.reader .bar')).display,
	nav: getComputedStyle(document.querySelector('nav.sidebar')).display,
	h: window.innerHeight
}));
check(
	'F5 hides the toolbar and app navigation',
	pres.bar === 'none' && pres.nav === 'none',
	JSON.stringify(pres)
);
check('presentation fills the screen', pres.h > winH, `${pres.h} vs ${winH}`);
const p0 = Number(await pageNo());
await page.mouse.click(page.viewportSize()?.width ? page.viewportSize().width - 100 : 900, 300);
await page.keyboard.press('Space');
await page.waitForTimeout(400);
check(
	'click and Space go forward',
	Number(await pageNo()) === p0 + 2,
	`${p0} -> ${await pageNo()}`
);
await page.keyboard.press('Backspace');
await page.waitForTimeout(300);
check('Backspace goes back', Number(await pageNo()) === p0 + 1);
await shot('present');
await audit('presentation');
await page.keyboard.press('Escape');
await page.waitForSelector('.reader:not(.presenting)');
await page.waitForTimeout(800);
check(
	'Esc ends the presentation and restores the window',
	(await page.evaluate(() => window.innerHeight)) <= winH + 1 &&
		(await page.evaluate(() => getComputedStyle(document.querySelector('nav.sidebar')).display)) !==
			'none'
);
await page.waitForTimeout(500);
check(
	'presentation does not change saved layout or zoom',
	JSON.stringify(await readerPrefs()) === prefsBefore
);
await page.keyboard.press('F11');
await page.waitForTimeout(800);
check(
	'F11 full screen keeps the toolbar, hides the navigation',
	(await page.evaluate(() => getComputedStyle(document.querySelector('.reader .bar')).display)) !==
		'none' &&
		(await page.evaluate(() => getComputedStyle(document.querySelector('nav.sidebar')).display)) ===
			'none' &&
		(await page.evaluate(() => window.innerHeight)) > winH
);
await page.keyboard.press('Escape');
await page.waitForTimeout(800);
check('Esc leaves full screen', (await page.evaluate(() => window.innerHeight)) <= winH + 1);
// The back button (Android) ends a presentation and stays in the Reader; Esc above must
// not have left extra history entries behind.
const urlBefore = page.url();
await page.keyboard.press('F5');
await page.waitForSelector('.reader.presenting');
await page.goBack();
await page.waitForSelector('.reader:not(.presenting)');
await page.waitForTimeout(800);
check(
	'Back ends the presentation and stays in the Reader',
	page.url() === urlBefore &&
		(await page.locator('.reader .bar').isVisible()) &&
		(await page.evaluate(() => window.innerHeight)) <= winH + 1,
	page.url()
);

// ---- toolbar at every width -------------------------------------------------------
// The compact toolbar follows the Reader's own width, not the window's: a tablet in
// portrait (777 CSS px) keeps the app navigation, leaving the Reader ~560 px.
{
	const cdp = await page.context().newCDPSession(page);
	const overlaps = () =>
		page.evaluate(() => {
			const bar = document.querySelector('.reader .bar');
			const els = [...bar.querySelectorAll('button, select, input')].filter(
				(e) => e.getClientRects().length
			);
			const bad = [];
			for (let i = 0; i < els.length; i++)
				for (let j = i + 1; j < els.length; j++) {
					const a = els[i].getBoundingClientRect();
					const b = els[j].getBoundingClientRect();
					const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
					const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
					if (ox > 1 && oy > 1) bad.push(els[i].getAttribute('aria-label') ?? els[i].tagName);
				}
			return bad;
		});
	const bad = [];
	for (const w of [1100, 950, 850, 777, 721, 600, 420]) {
		await cdp.send('Emulation.setDeviceMetricsOverride', {
			width: w,
			height: 900,
			deviceScaleFactor: 1,
			mobile: false
		});
		await page.waitForTimeout(350);
		const o = await overlaps();
		if (o.length) bad.push(`${w}: ${o.join(', ')}`);
	}
	check('toolbar controls never overlap, 420–1100 px', bad.length === 0, bad.join(' | '));
	await cdp.send('Emulation.setDeviceMetricsOverride', {
		width: 777,
		height: 900,
		deviceScaleFactor: 1,
		mobile: false
	});
	await page.waitForTimeout(350);
	check(
		'a narrow Reader beside the navigation floats its sidebar',
		(await page.locator('nav.sidebar').isVisible()) &&
			(await page.locator('.reader .sidebar:not(.overlay)').count()) === 0
	);
	await cdp.send('Emulation.clearDeviceMetricsOverride');
	await page.waitForTimeout(500);
}

// ---- quick actions ----------------------------------------------------------------
await page.locator('.pagebox input').fill('40');
await page.locator('.pagebox input').press('Enter');
await waitPage(40);
await page.getByRole('button', { name: 'More actions' }).click();
const menuItems = await page.getByRole('menuitem').allInnerTexts();
await audit('menu');
check(
	'menu lists presentation, full screen and quick actions',
	menuItems.includes('Split from page 40') && menuItems.includes('Send to Merge'),
	String(menuItems)
);
await page.keyboard.press('Escape');
check('Esc closes the menu', (await page.getByRole('menuitem').count()) === 0);
await page.getByRole('button', { name: 'More actions' }).press('ArrowDown');
check(
	'↓ opens the menu on the first item',
	(await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'menuitem'
);
await page.keyboard.press('Escape');
await page.getByRole('button', { name: 'More actions' }).click();
await page.getByRole('menuitem', { name: 'Split from page 40' }).click();
await page.waitForURL(/split/);
await page.waitForSelector('.names', { timeout: 15000 });
const cut = await page.locator('#split-cuts').inputValue();
check('Split from here opens Split cut after page 39', cut.trim() === '39', `"${cut}"`);
check(
	'Split has the file',
	(await page.locator('.file .meta').innerText()).includes('300'),
	await page.locator('.file .meta').innerText()
);

await page.locator('nav.sidebar a[href$="/read"]').click();
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
await page.getByRole('button', { name: 'More actions' }).click();
await page.getByRole('menuitem', { name: 'Send to Merge' }).click();
await page.waitForURL(/merge/);
await page.waitForSelector('.files .row', { timeout: 15000 });
check('Send to Merge adds the file', (await page.locator('.files .row').count()) === 1);

await page.locator('nav.sidebar a[href$="/read"]').click();
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
await page.getByRole('tab', { name: 'outline.pdf' }).click();
await page.waitForFunction(
	() => document.querySelector('.reader .bar .name')?.textContent === 'outline.pdf'
);
await page.getByRole('button', { name: 'More actions' }).click();
await page.getByRole('menuitem', { name: 'Compress this PDF' }).click();
await page.waitForURL(/compress/);
await page.waitForSelector('.expect', { timeout: 15000 });
check('Compress gets the file', (await page.getByText('outline.pdf').count()) > 0);

// ---- closing tabs ------------------------------------------------------------------
await page.locator('nav.sidebar a[href$="/read"]').click();
await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
await page.keyboard.press('Control+w');
await page.waitForTimeout(500);
check(
	'Ctrl+W closes the tab and shows the other one',
	(await shown()) === '300-pages.pdf' && (await page.locator('[role="tab"]').count()) === 0
);
await page.getByRole('button', { name: /Close document/ }).click();
await page.waitForSelector('.start');
check(
	'closing the last tab returns to the start screen',
	(await page.locator('.reader').count()) === 0
);

// ---- Compress: compare ---------------------------------------------------------------
await page.goto('http://localhost:1420/compress', { waitUntil: 'networkidle' });
await drop([f('photos.pdf')]);
await page.waitForSelector('.expect', { timeout: 15000 });
await page.getByRole('button', { name: /^Compress 1 file/ }).click();
await page.getByRole('button', { name: 'Cancel' }).waitFor({ state: 'detached', timeout: 120000 });
await page.getByRole('button', { name: /^Compare photos_compressed\.pdf/ }).click();
await page.waitForSelector('.compare .pdfViewer .page canvas', { timeout: 20000 });
await page.waitForTimeout(800);
check(
	'Compare shows original and compressed',
	(await page.locator('.compare .pane').count()) === 2
);
const sizes = await page.locator('.compare .meta').allInnerTexts();
check(
	'captions show both sizes and the saving',
	/MB/.test(sizes[0]) && /−\d+%/.test(sizes[1]),
	String(sizes)
);
await page
	.locator('.compare .scroller')
	.first()
	.evaluate((el) => (el.scrollTop = 400));
await page.waitForTimeout(300);
const tops = await page
	.locator('.compare .scroller')
	.evaluateAll((els) => els.map((e) => Math.round(e.scrollTop)));
check('both sides scroll together', tops[0] === 400 && tops[1] === 400, String(tops));
await page.locator('.compare select').selectOption('page-fit');
await page.waitForTimeout(400);
const widths = await page
	.locator('.compare .pane')
	.evaluateAll((panes) => panes.map((p) => p.querySelector('.pdfViewer .page').clientWidth));
check('zoom applies to both sides', Math.abs(widths[0] - widths[1]) <= 1, String(widths));
await shot('compare');
await audit('compare');
await page.keyboard.press('Escape');
await page.waitForSelector('.compare', { state: 'detached' });
check(
	'Esc closes Compare and the results stay',
	(await page.getByRole('button', { name: /^Compare photos_compressed\.pdf/ }).count()) === 1
);
// The back button (Android) closes Compare and stays in Compress with the results.
const compressUrl = page.url();
await page.getByRole('button', { name: /^Compare photos_compressed\.pdf/ }).click();
await page.waitForSelector('.compare');
await page.goBack();
await page.waitForSelector('.compare', { state: 'detached' });
await page.waitForTimeout(300);
check(
	'Back closes Compare and the results stay',
	page.url() === compressUrl &&
		(await page.getByRole('button', { name: /^Compare photos_compressed\.pdf/ }).count()) === 1,
	page.url()
);

for (const [n, bytes] of Object.entries(before)) {
	check(`${n} unchanged`, fs.readFileSync(f(n)).equals(bytes));
}
check('no page errors', errors.length === 0, errors.join(' | '));
console.log(JSON.stringify(results, null, 2));
const failed = Object.values(results).filter((v) => v !== 'ok').length;
console.log(failed ? `${failed} FAILED` : 'all ok');
await browser.close();
process.exit(failed ? 1 : 0);
