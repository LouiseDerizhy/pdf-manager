// End-to-end check of how the Reader fits pages to the screen, in a browser against the
// Vite dev server (no Tauri needed: the browser gateway opens files through a file chooser).
//
// 1. pnpm dev
// 2. node tests/e2e/browser-reader-fit.mjs [fixture dir] [base url]
//    <fixture dir> defaults to crates/pdf-core/tests/fixtures/generated and needs
//    one-page.pdf, 300-pages.pdf and mixed-sizes-rotation.pdf.
//
// "Auto" and "Fit width" fill the reading area on every screen width (no 125 % ceiling),
// the widest page of a mixed-size PDF decides the scale so no page runs past the screen,
// resizing the window fits again, and a manual zoom is left alone.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'crates/pdf-core/tests/fixtures/generated');
const base = process.argv[3] ?? 'http://localhost:1420';
const f = (n) => path.join(dir, n);
for (const n of ['one-page.pdf', '300-pages.pdf', 'mixed-sizes-rotation.pdf']) {
	if (!fs.existsSync(f(n)))
		throw new Error(`missing ${n}; usage: browser-reader-fit.mjs [dir] [url]`);
}

let failed = 0;
const check = (name, ok, detail = '') => {
	if (!ok) failed++;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};

/** PDF.js keeps 40 px beside a fitted page: page margins and the scrollbar. */
const MARGIN = 40;

const browser = await chromium.launch();

async function open(file, viewport, reader = {}) {
	const context = await browser.newContext({ viewport });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.addInitScript(
		(r) => localStorage.setItem('pdfm.prefs', JSON.stringify({ reader: { zoom: 'auto', ...r } })),
		reader
	);
	await page.goto(`${base}/read`);
	await page.waitForTimeout(600);
	const [chooser] = await Promise.all([
		page.waitForEvent('filechooser'),
		page.getByRole('button', { name: 'Open PDF' }).first().click()
	]);
	await chooser.setFiles(f(file));
	await page.waitForSelector('.pdfViewer .page', { timeout: 15000 });
	await page.waitForTimeout(1200);
	return { context, page, errors };
}

const measure = (page) =>
	page.evaluate(() => {
		const scroller = document.querySelector('.scroller');
		const widths = [...document.querySelectorAll('.pdfViewer .page')].map((p) =>
			Math.round(p.getBoundingClientRect().width)
		);
		return {
			area: scroller.clientWidth,
			scrollWidth: scroller.scrollWidth,
			max: Math.max(...widths),
			min: Math.min(...widths)
		};
	});

// ---- every screen width, every zoom that fits ------------------------------------
for (const width of [2400, 1400, 1000, 390]) {
	for (const file of ['one-page.pdf', '300-pages.pdf', 'mixed-sizes-rotation.pdf']) {
		for (const zoom of ['auto', 'page-width']) {
			const { context, page, errors } = await open(
				file,
				{ width, height: 800 },
				{ zoom, sidebar: null }
			);
			const m = await measure(page);
			check(
				`${width}px ${file} ${zoom}: widest page fills the area, nothing past it`,
				m.area - m.max === MARGIN && m.scrollWidth <= m.area && errors.length === 0,
				JSON.stringify({ ...m, errors })
			);
			await context.close();
		}
	}
}

// ---- the sidebar takes room: the same holds with it open, and after a resize ---------
{
	const { context, page, errors } = await open(
		'mixed-sizes-rotation.pdf',
		{ width: 1400, height: 800 },
		{ sidebar: 'thumbs' }
	);
	let m = await measure(page);
	check(
		'sidebar open: fits',
		m.area - m.max === MARGIN && m.scrollWidth <= m.area,
		JSON.stringify(m)
	);
	for (const width of [2200, 700]) {
		await page.setViewportSize({ width, height: 900 });
		await page.waitForTimeout(900);
		m = await measure(page);
		check(
			`resized to ${width}px: fits again`,
			m.area - m.max === MARGIN && m.scrollWidth <= m.area,
			JSON.stringify(m)
		);
	}
	check('no page errors', errors.length === 0, errors.join(' | '));
	await context.close();
}

// ---- the zoom menu and manual zoom --------------------------------------------------
{
	const { context, page } = await open('one-page.pdf', { width: 1400, height: 800 });
	const zoom = page.getByLabel('Zoom', { exact: true });
	check('menu shows Auto', (await zoom.inputValue()) === 'auto', await zoom.inputValue());
	await page
		.getByRole('button', { name: /zoom in/i })
		.first()
		.click();
	await page.waitForTimeout(500);
	const manual = await zoom.inputValue();
	check('zoom in leaves Auto', manual !== 'auto', manual);
	await page.setViewportSize({ width: 1700, height: 800 });
	await page.waitForTimeout(700);
	check('a manual zoom is not fitted again on resize', (await zoom.inputValue()) === manual);
	await page.keyboard.press('Control+0');
	await page.waitForTimeout(600);
	const m = await measure(page);
	check(
		'Ctrl+0 fits again',
		(await zoom.inputValue()) === 'auto' && m.area - m.max === MARGIN,
		JSON.stringify(m)
	);
	await context.close();
}

// ---- two pages across and one page at a time -----------------------------------------
for (const spread of ['spread', 'cover']) {
	const { context, page } = await open(
		'300-pages.pdf',
		{ width: 1600, height: 900 },
		{ spread, sidebar: null }
	);
	const m = await page.evaluate(() => {
		const scroller = document.querySelector('.scroller');
		const box = scroller.getBoundingClientRect();
		const pair = [...document.querySelectorAll('.pdfViewer .spread')].find(
			(s) => s.querySelectorAll('.page').length === 2
		);
		const pages = pair
			? [...pair.querySelectorAll('.page')].map((p) => p.getBoundingClientRect())
			: [];
		return {
			area: scroller.clientWidth,
			scrollWidth: scroller.scrollWidth,
			pair: Math.round(pages.reduce((n, r) => n + r.width, 0)),
			left: pages[0] ? Math.round(pages[0].left - box.left) : -1,
			right: pages[1]
				? Math.round(box.right - pages[1].right - (scroller.offsetWidth - scroller.clientWidth))
				: -1
		};
	});
	check(
		`${spread}: the pair fills the area, centred`,
		m.scrollWidth <= m.area &&
			Math.abs(m.pair - (m.area - MARGIN)) <= 1 &&
			Math.abs(m.left - m.right) <= 1,
		JSON.stringify(m)
	);
	await context.close();
}
{
	const { context, page } = await open(
		'mixed-sizes-rotation.pdf',
		{ width: 1000, height: 700 },
		{ scroll: 'single', sidebar: null }
	);
	let worst = 0;
	for (let i = 0; i < 8; i++) {
		const m = await measure(page);
		worst = Math.max(worst, m.scrollWidth - m.area);
		await page.keyboard.press('ArrowRight');
		await page.waitForTimeout(250);
	}
	check('one page at a time: no page runs past the screen', worst <= 0, `overflow ${worst}px`);
	await context.close();
}

await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
