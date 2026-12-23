// End-to-end check of printing from the Reader, in a browser against the Vite dev server.
//
// 1. pnpm dev
// 2. node tests/e2e/browser-reader-print.mjs [fixture dir] [base url]
//    <fixture dir> defaults to crates/pdf-core/tests/fixtures/generated and needs
//    mixed-sizes-rotation.pdf and 300-pages.pdf.
//
// Ctrl+P renders the PDF's own pages for print and opens the print dialog (stubbed
// here); printing the page (Chromium's PDF output, print media) gives one sheet per
// PDF page, no app UI, the first page's paper size, and Escape cancels a long run.
// Elsewhere (and in the Reader with no PDF open) Ctrl+P is swallowed, so the app
// never prints its own screen; neither does its right-click menu, which is off
// outside text fields.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const dir = path.resolve(process.argv[2] ?? 'crates/pdf-core/tests/fixtures/generated');
const base = process.argv[3] ?? 'http://localhost:1420';
const f = (n) => path.join(dir, n);
for (const n of ['mixed-sizes-rotation.pdf', '300-pages.pdf']) {
	if (!fs.existsSync(f(n)))
		throw new Error(`missing ${n}; usage: browser-reader-print.mjs [dir] [url]`);
}

let failed = 0;
const check = (name, ok, detail = '') => {
	if (!ok) failed++;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};

/** Page sizes (after /Rotate, in points) and text item counts of a PDF. */
async function describe(bytes) {
	const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
	const pages = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const p = await doc.getPage(n);
		const vp = p.getViewport({ scale: 1 });
		const text = await p.getTextContent();
		pages.push({ w: Math.round(vp.width), h: Math.round(vp.height), text: text.items.length });
	}
	await doc.cleanup();
	return pages;
}

const browser = await chromium.launch();

async function open(file) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.addInitScript(() => {
		window.__prints = 0;
		window.print = () => {
			window.__prints++;
		};
	});
	await page.goto(`${base}/read`);
	await page.waitForTimeout(600);
	const [chooser] = await Promise.all([
		page.waitForEvent('filechooser'),
		page.getByRole('button', { name: 'Open PDF' }).first().click()
	]);
	await chooser.setFiles(f(file));
	await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
	await page.waitForTimeout(800);
	return { context, page, errors };
}

{
	const source = await describe(fs.readFileSync(f('mixed-sizes-rotation.pdf')));
	const { context, page, errors } = await open('mixed-sizes-rotation.pdf');
	await page.locator('.pdfViewer').click();
	await page.keyboard.press('Control+p');
	await page.waitForFunction(() => window.__prints > 0, null, { timeout: 30000 });
	const sheets = await page.locator('.print-sheets img').count();
	check(
		'Ctrl+P opens print once, after every page is ready',
		sheets === source.length,
		`${sheets} images for ${source.length} pages`
	);
	check(
		'the print container is hidden on screen',
		!(await page.locator('.print-sheets').isVisible())
	);
	check('the progress note is gone', (await page.getByRole('status').count()) === 0);

	const out = await describe(await page.pdf({ preferCSSPageSize: true, printBackground: false }));
	check(
		'one printed sheet per PDF page',
		out.length === source.length,
		`${out.length} sheets, ${source.length} pages`
	);
	const first = source[0];
	check(
		'paper is the first page size',
		out.every((p) => Math.abs(p.w - first.w) <= 1 && Math.abs(p.h - first.h) <= 1),
		JSON.stringify({ first, out })
	);
	check(
		'no app UI on paper (sheets are page images)',
		out.every((p) => p.text === 0),
		JSON.stringify(out)
	);
	check('no page errors', errors.length === 0, errors.join('; '));
	console.log('      source pages', JSON.stringify(source.map(({ w, h }) => [w, h])));
	await context.close();
}

{
	const { context, page, errors } = await open('300-pages.pdf');
	await page.locator('.pdfViewer').click();
	await page.keyboard.press('Control+p');
	await page.getByRole('status').filter({ hasText: 'Preparing pages' }).waitFor({ timeout: 10000 });
	await page.keyboard.press('Escape');
	await page.waitForTimeout(1500);
	check('Escape cancels a long print run', (await page.evaluate(() => window.__prints)) === 0);
	check(
		'nothing is left to print after cancelling',
		(await page.locator('.print-sheets').count()) === 0
	);
	check('the progress note closes', (await page.getByRole('status').count()) === 0);
	check('no page errors after cancel', errors.length === 0, errors.join('; '));
	await context.close();
}

{
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const page = await context.newPage();
	// Runs before the app's handlers; reads the outcome once they all ran.
	await page.addInitScript(() => {
		window.__blocked = [];
		window.addEventListener('keydown', (e) => {
			if (e.key.toLowerCase() === 'p') setTimeout(() => window.__blocked.push(e.defaultPrevented));
		});
	});
	for (const route of ['split', 'merge', 'compress', 'settings', 'read']) {
		await page.goto(`${base}/${route}`);
		// Hydrated: the app's own keyboard handlers are in place.
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(300);
		await page.evaluate(() => (window.__blocked = []));
		await page.keyboard.press('Control+p');
		await page.keyboard.press('Control+Shift+P');
		await page.waitForTimeout(100);
		const blocked = await page.evaluate(() => window.__blocked);
		check(
			`Ctrl+P and Ctrl+Shift+P do not print the app on /${route}`,
			blocked.length === 2 && blocked.every(Boolean),
			JSON.stringify(blocked)
		);
	}
	await context.close();
}

{
	const context = await browser.newContext({
		viewport: { width: 1280, height: 800 },
		permissions: ['clipboard-read', 'clipboard-write']
	});
	const page = await context.newPage();
	await page.addInitScript(() => {
		window.__menus = [];
		window.addEventListener('contextmenu', (e) =>
			setTimeout(() => window.__menus.push(e.defaultPrevented))
		);
	});
	const menu = page
		.getByRole('menu')
		.filter({ has: page.getByRole('menuitem') })
		.last();
	const items = async () =>
		(await menu.getByRole('menuitem').allTextContents()).map((l) => l.replace(/\s+/g, ' ').trim());

	await page.goto(`${base}/split`);
	await page.waitForLoadState('networkidle');
	await page.waitForTimeout(300);
	await page.mouse.click(900, 600, { button: 'right' });
	await page.waitForTimeout(100);
	check(
		'no webview menu on the app (no Print)',
		(await page.evaluate(() => window.__menus[0])) === true
	);
	check('no app menu without selected text', (await page.locator('.ctx').count()) === 0);

	const lede = page.locator('.lede').first();
	await lede.selectText();
	const want = (await page.evaluate(() => window.getSelection()?.toString() ?? '')).trim();
	await lede.click({ button: 'right' });
	await menu.waitFor();
	check(
		'selected text: the menu offers Copy only',
		JSON.stringify(await items()) === JSON.stringify(['Copy Ctrl+C']),
		JSON.stringify(await items())
	);
	await menu.getByRole('menuitem', { name: /Copy/ }).click();
	const got = (await page.evaluate(() => navigator.clipboard.readText())).trim();
	check(
		'Copy puts the selected text on the clipboard',
		got === want && got.length > 0,
		JSON.stringify({ want, got })
	);
	check('choosing an item closes the menu', (await page.locator('.ctx').count()) === 0);

	await lede.click({ button: 'right' });
	await menu.waitFor();
	const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');
	check('the first item has the focus', focused.startsWith('Copy'), focused);
	await page.keyboard.press('Escape');
	check('Escape closes the menu', (await page.locator('.ctx').count()) === 0);

	await page.evaluate(() => {
		const input = document.createElement('input');
		input.id = 'probe';
		document.querySelector('main')?.prepend(input);
	});
	await page.evaluate(() => (window.__menus = []));
	await page.locator('#probe').click({ button: 'right' });
	await page.waitForTimeout(100);
	check(
		'text fields keep the webview menu (cut, copy, paste)',
		(await page.evaluate(() => window.__menus[0])) === false &&
			(await page.locator('.ctx').count()) === 0
	);
	await context.close();
}

{
	const { context, page } = await open('mixed-sizes-rotation.pdf');
	const menu = page
		.getByRole('menu')
		.filter({ has: page.getByRole('menuitem') })
		.last();
	await page
		.locator('.pdfViewer .page')
		.first()
		.click({ button: 'right', position: { x: 60, y: 60 } });
	await menu.waitFor();
	const labels = (await menu.getByRole('menuitem').allTextContents()).map((l) =>
		l.replace(/\s+/g, ' ').trim()
	);
	check(
		'Reader: the menu has Copy and Print…',
		JSON.stringify(labels) === JSON.stringify(['Copy Ctrl+C', 'Print… Ctrl+P']),
		JSON.stringify(labels)
	);
	check(
		'Reader: Copy is off with nothing selected',
		await menu.getByRole('menuitem', { name: /Copy/ }).isDisabled()
	);
	const box = await menu.boundingBox();
	check('the menu opens at the pointer', !!box && box.x > 0 && box.y > 0, JSON.stringify(box));
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => window.__prints > 0, null, { timeout: 30000 });
	check(
		'Print… from the menu prints the PDF',
		(await page.locator('.print-sheets img').count()) === 8
	);
	await context.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
