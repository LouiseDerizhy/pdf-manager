// End-to-end check of Merge in the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-merge.mjs <dir with copies of mixed.pdf, one.pdf, outline.pdf>
//
// Drops three PDFs, sorts, checks a bad page range is reported on its row, reorders
// with the keyboard, merges with original sizes and then with one page size (A4).
// Prints the output paths; validate them with `cargo run -p pdf-core --example inspect`.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const inputs = ['mixed.pdf', 'one.pdf', 'outline.pdf'].map((f) => path.join(dir, f));
if (!inputs.every((f) => fs.existsSync(f))) throw new Error('usage: desktop-merge.mjs <dir>');
const before = inputs.map((f) => fs.readFileSync(f));
for (const f of fs.readdirSync(dir)) if (f.includes('_merged')) fs.rmSync(path.join(dir, f));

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
await page.goto('http://localhost:1420/merge', { waitUntil: 'networkidle' });

await page.evaluate(
	(paths) =>
		window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
			event: 'tauri://drag-drop',
			payload: { paths, position: { x: 10, y: 10 } }
		}),
	[inputs[2], inputs[0], inputs[1]]
);
const rows = page.locator('ol.files > li');
await page.waitForFunction(() => document.querySelectorAll('ol.files > li').length === 3);
const order = async () => rows.locator('.name').allInnerTexts();

// Sort by name.
await page.getByRole('button', { name: 'Name A–Z' }).click();
const sorted = await order();

// A bad range is reported on its own row and blocks the merge.
const ranges = rows.nth(2).locator('input');
await ranges.fill('99');
await rows
	.nth(2)
	.getByText(/is past the end/)
	.waitFor({ timeout: 5000 });
const blocked = await page.getByRole('button', { name: /^Merge 3 files/ }).isDisabled();
await ranges.fill('1-3');

// Keyboard reorder: move the first file down one place.
await rows.nth(0).locator('.handle').focus();
await page.keyboard.press('ArrowDown');
const reordered = await order();

// 1. Original sizes. outline.pdf pages 1-3 + mixed 8 + one 1 = 12 pages.
const run = async () => {
	const button = page.getByRole('button', { name: /^Merge 3 files into \d+ pages$/ });
	await button.waitFor({ timeout: 10000 });
	const pages = Number((await button.innerText()).match(/into (\d+)/)[1]);
	await button.click();
	await page.locator('.result').waitFor({ timeout: 60000 });
	const name = await page.locator('.result .name').innerText();
	return { pages, file: path.join(dir, name) };
};
const keep = await run();

// 2. One page size: A4, fit, auto-rotate.
await page.getByRole('radio', { name: 'Make all pages one size' }).click();
await page.locator('ol.sheets > li').first().waitFor();
await page.waitForTimeout(600);
await page.locator('section[aria-labelledby="preview"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: path.join(dir, 'e2e-merge-uniform.png') });
const uniform = await run();

// 3. "Open in Reader" hands the result to the Reader.
await page.getByRole('button', { name: 'Open in Reader' }).click();
await page.waitForURL(/\/read/, { timeout: 10000 });
const readerName = path.basename(uniform.file);
const inReader = await page
	.waitForFunction(
		(n) => document.querySelector('.reader .bar .name')?.textContent === n,
		readerName,
		{ timeout: 15000 }
	)
	.then(() => true)
	.catch(() => false);

const unchanged = inputs.every((f, i) => Buffer.compare(before[i], fs.readFileSync(f)) === 0);
const result = {
	inReader,
	sorted,
	blocked,
	reordered,
	keep,
	uniform,
	exists: [keep.file, uniform.file].map((f) => fs.existsSync(f)),
	stray: fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
	unchanged,
	errors
};
console.log(JSON.stringify(result, null, 1));
const ok =
	sorted.join() === 'mixed.pdf,one.pdf,outline.pdf' &&
	blocked &&
	reordered.join() === 'one.pdf,mixed.pdf,outline.pdf' &&
	keep.pages === 12 &&
	uniform.pages === 12 &&
	keep.file !== uniform.file &&
	inReader &&
	result.exists.every(Boolean) &&
	!result.stray.length &&
	unchanged &&
	!errors.length;
if (!ok) process.exit(1);
await browser.close();
