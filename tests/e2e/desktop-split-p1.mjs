// End-to-end check of the Splitter's P1 options in the real desktop app.
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-split-p1.mjs <copy-of-outline.pdf> <copy-of-300-pages.pdf>
//
// Splits a PDF with bookmarks into ranges (bookmarks kept), then a large PDF by
// maximum size, and checks the files on disk. Inputs must be throwaway copies.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const [, , outlinePdf, bigPdf] = process.argv.map((p) => p && path.resolve(p));
if (!outlinePdf || !bigPdf) throw new Error('usage: desktop-split-p1.mjs <outline.pdf> <big.pdf>');
const splitDir = (f) => path.join(path.dirname(f), path.basename(f, '.pdf') + '_split');
for (const f of [outlinePdf, bigPdf]) fs.rmSync(splitDir(f), { recursive: true, force: true });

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
await page.goto('http://localhost:1420/split', { waitUntil: 'networkidle' });

const drop = (p) =>
	page.evaluate(
		(p) =>
			window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
				event: 'tauri://drag-drop',
				payload: { paths: [p], position: { x: 10, y: 10 } }
			}),
		p
	);
const runAndWait = async (n) => {
	const button = page.getByRole('button', { name: `Split into ${n} files` });
	await button.waitFor({ timeout: 15000 });
	await button.click();
	await page.waitForFunction((n) => document.querySelectorAll('.results li').length === n, n, {
		timeout: 60000
	});
};

// 1. Bookmarks: the toggle is shown for a PDF with an outline and is on by default.
await drop(outlinePdf);
await page.locator('#split-ranges').fill('1-5, 4-8');
const bookmarksOn = await page.locator('#split-bookmarks').isChecked();
await runAndWait(2);

// 2. Max size: 300 small pages, 30 KB per file.
await drop(bigPdf);
await page.getByRole('radio', { name: 'Max size' }).click();
await page.locator('#split-maxsize').fill('0.03');
const label = await page
	.getByRole('button', { name: /^Split into \d+ files$/ })
	.innerText({ timeout: 15000 });
const files = Number(label.match(/\d+/)[0]);
await runAndWait(files);
await page.screenshot({ path: path.join(path.dirname(bigPdf), 'e2e-split-p1.png') });

const limit = 0.03 * 1024 * 1024;
const sized = fs
	.readdirSync(splitDir(bigPdf))
	.filter((f) => f.endsWith('.pdf'))
	.map((f) => fs.statSync(path.join(splitDir(bigPdf), f)).size);
const overLimitShown = await page.getByText(/came out larger than/).count();
const result = {
	bookmarksOn,
	outlineOutputs: fs.readdirSync(splitDir(outlinePdf)).sort(),
	files,
	largest: Math.max(...sized),
	limit,
	overLimitShown,
	errors
};
console.log(JSON.stringify(result, null, 1));
const ok =
	bookmarksOn &&
	result.outlineOutputs.length === 2 &&
	files > 1 &&
	sized.length === files &&
	(result.largest <= limit || overLimitShown > 0) &&
	!errors.length;
if (!ok) process.exit(1);
await browser.close();
