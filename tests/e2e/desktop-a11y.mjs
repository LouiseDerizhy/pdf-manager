// Accessibility check of every screen in the real desktop app (Windows / WebView2) with
// axe-core: WCAG 2.1 A/AA rules including colour contrast, in Light and Dark, English and
// Indonesian, empty and with files loaded. Also checks that every focusable control shows
// a visible focus ring and that the Indonesian UI has no English left in it.
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-a11y.mjs <dir> [screenshot dir]
//    <dir> holds outline.pdf and encrypted-password-secret.pdf (generated fixtures).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const dir = path.resolve(process.argv[2] ?? '');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const f = (n) => path.join(dir, n);
for (const n of ['outline.pdf', 'encrypted-password-secret.pdf']) {
	if (!fs.existsSync(f(n))) throw new Error(`missing ${n}; usage: desktop-a11y.mjs <dir>`);
}

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser
	.contexts()[0]
	.pages()
	.find((p) => p.url().includes('localhost:1420'));
if (!page) throw new Error('app page not found');
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const results = {};
const check = (name, ok, detail = '') => {
	results[name] = ok ? 'ok' : `FAIL ${detail}`;
};

const drop = (paths) =>
	page.evaluate(
		(paths) =>
			window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
				event: 'tauri://drag-drop',
				payload: { paths, position: { x: 10, y: 10 } }
			}),
		paths
	);

async function setup(theme, locale) {
	await page.evaluate(
		([theme, locale]) => {
			localStorage.setItem('pdfm.theme', theme);
			localStorage.setItem('pdfm.locale', locale);
		},
		[theme, locale]
	);
}

async function audit(label) {
	await page.evaluate(axeSource);
	const r = await page.evaluate(async () => {
		// eslint-disable-next-line no-undef
		const res = await axe.run(document, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
			// PDF.js text layers are transparent text over the canvas by design.
			exclude: [['.textLayer'], ['.stf__block']]
		});
		return res.violations.map((v) => ({
			id: v.id,
			impact: v.impact,
			nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + n.failureSummary)
		}));
	});
	check(`axe ${label}`, r.length === 0, JSON.stringify(r, null, 1));
	if (shots) await page.screenshot({ path: path.join(shots, `a11y-${label}.png`) });
}

/** Visible focus: tab through the page and require an outline or box-shadow change. */
async function focusRings(label) {
	await page.mouse.click(5, 300);
	const missing = [];
	for (let i = 0; i < 40; i++) {
		await page.keyboard.press('Tab');
		const r = await page.evaluate(() => {
			const el = document.activeElement;
			if (!el || el === document.body) return null;
			const s = getComputedStyle(el);
			const ring =
				(s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
				(s.boxShadow && s.boxShadow !== 'none');
			const name =
				el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName;
			return { ring, name };
		});
		if (r && !r.ring) missing.push(r.name);
	}
	check(`focus ring ${label}`, missing.length === 0, JSON.stringify([...new Set(missing)]));
}

/** Words that should not appear on an Indonesian screen (outside file names and data). */
// "File" is also the Indonesian word, so it is not listed.
const ENGLISH =
	/\b(Choose|Drop|Save|Cancel|Folder chosen|Password|Pages|Settings|Merge|Split|Compress|Read|Open|Remove|Keep|Replace|Skip)\b/;
async function noEnglish(label) {
	const text = await page.evaluate(() => {
		const out = [];
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const n = walk.currentNode;
			const el = n.parentElement;
			if (!el || el.closest('.mono, .name, .textLayer, script, style, kbd, .brand')) continue;
			const s = n.textContent.trim();
			if (s) out.push(s);
		}
		for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
			for (const a of ['aria-label', 'title', 'placeholder']) {
				const v = el.getAttribute(a);
				if (v && !el.closest('.thumb, .sheets')) out.push(v);
			}
		}
		return out;
	});
	const english = text.filter((s) => ENGLISH.test(s) && !/\.pdf/i.test(s));
	check(`indonesian only ${label}`, english.length === 0, JSON.stringify(english.slice(0, 8)));
}

const ROUTES = ['split', 'merge', 'compress', 'read', 'settings'];

for (const theme of ['light', 'dark']) {
	for (const locale of ['en', 'id']) {
		await page.goto('http://localhost:1420/split', { waitUntil: 'networkidle' });
		await setup(theme, locale);
		for (const r of ROUTES) {
			await page.goto(`http://localhost:1420/${r}`, { waitUntil: 'networkidle' });
			await page.waitForTimeout(300);
			const label = `${r}-${theme}-${locale}`;
			await audit(label);
			if (locale === 'id') await noEnglish(label);
			if (theme === 'light' && locale === 'en') await focusRings(r);
		}

		// With files loaded.
		const loaded = `${theme}-${locale}`;
		await page.goto('http://localhost:1420/split', { waitUntil: 'networkidle' });
		await drop([f('outline.pdf')]);
		await page.waitForSelector('.names', { timeout: 15000 });
		await page.waitForTimeout(800);
		await audit(`split-loaded-${loaded}`);
		if (locale === 'id') await noEnglish(`split-loaded-${loaded}`);

		await page.goto('http://localhost:1420/merge', { waitUntil: 'networkidle' });
		await drop([f('outline.pdf'), f('encrypted-password-secret.pdf')]);
		await page.waitForSelector('.files .row', { timeout: 15000 });
		await page.waitForTimeout(1200);
		await audit(`merge-loaded-${loaded}`);
		if (locale === 'id') await noEnglish(`merge-loaded-${loaded}`);

		await page.goto('http://localhost:1420/compress', { waitUntil: 'networkidle' });
		await drop([f('outline.pdf')]);
		await page.waitForSelector('.expect', { timeout: 15000 });
		await audit(`compress-loaded-${loaded}`);
		if (locale === 'id') await noEnglish(`compress-loaded-${loaded}`);

		await page.goto('http://localhost:1420/read', { waitUntil: 'networkidle' });
		await drop([f('outline.pdf')]);
		await page.waitForSelector('.pdfViewer .page, .book', { timeout: 15000 });
		await page.waitForTimeout(800);
		await audit(`read-loaded-${loaded}`);
		if (locale === 'id') await noEnglish(`read-loaded-${loaded}`);
		await page.locator('select.mode').selectOption('book');
		await page.waitForSelector('.book .leaf img[src]', { timeout: 15000 });
		await page.waitForTimeout(800);
		await audit(`book-${loaded}`);
		await page.locator('.tools button').first().click();
		await page.waitForSelector('dialog[open] .notes li', { timeout: 8000 });
		await audit(`book-dialog-${loaded}`);
		if (locale === 'id') await noEnglish(`book-dialog-${loaded}`);
		await page.keyboard.press('Escape');
		await page.locator('select.mode').selectOption('continuous');
		await page.locator('header.bar button').last().click(); // close document
	}
}

// Leave the app as it was.
await page.evaluate(() => {
	localStorage.removeItem('pdfm.theme');
	localStorage.removeItem('pdfm.locale');
});
await page.goto('http://localhost:1420/split', { waitUntil: 'networkidle' });

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(JSON.stringify(results, null, 2));
const failed = Object.values(results).filter((v) => v !== 'ok').length;
console.log(failed ? `${failed} FAILED` : 'all ok');
await browser.close();
process.exit(failed ? 1 : 0);
