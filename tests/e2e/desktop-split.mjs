// End-to-end check of the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging:
//      $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"; pnpm tauri dev
// 2. node tests/e2e/desktop-split.mjs <path-to-a-copy-of-a-pdf>
//
// Simulates dropping the PDF onto the window, splits it through the UI (bad range, named ranges, one file per page)
// and checks the files on disk. The source file must be a throwaway copy.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const [, , pdfPath] = process.argv;
if (!pdfPath || !fs.existsSync(pdfPath)) throw new Error('usage: desktop-split.mjs <pdf>');
const abs = path.resolve(pdfPath);
const before = fs.readFileSync(abs);
const outDir = path.join(path.dirname(abs), path.basename(abs, '.pdf') + '_split');
fs.rmSync(outDir, { recursive: true, force: true });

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
// Simulated native file drop (same event Tauri emits for a real drag & drop).
await page.evaluate(
	(p) =>
		window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
			event: 'tauri://drag-drop',
			payload: { paths: [p], position: { x: 10, y: 10 } }
		}),
	abs
);
// 1. A bad range is reported in words and blocks the split.
const rangeInput = page.locator('#split-ranges');
await rangeInput.waitFor({ timeout: 10000 });
await rangeInput.fill('1-3, 99');
await page
	.getByText(/is past the end/)
	.first()
	.waitFor({ timeout: 5000 });
const runButton = page.getByRole('button', { name: /^Split/ });
const blocked = await runButton.isDisabled();

// 2. Two ranges with names typed in the textarea.
await rangeInput.fill('1-3, 4-end');
await page.locator('#split-names').fill('intro\nrest');
await page.getByRole('button', { name: 'Split into 2 files' }).waitFor({ timeout: 5000 });
await page.getByRole('button', { name: 'Split into 2 files' }).click();
await page.getByRole('heading', { name: 'Created' }).waitFor({ timeout: 30000 });
const named = fs
	.readdirSync(outDir)
	.filter((f) => f.endsWith('.pdf'))
	.sort();

// 3. One file per page, names from the default pattern.
fs.rmSync(outDir, { recursive: true, force: true });
await page.locator('#split-names').fill('');
await page.getByRole('radio', { name: 'Each page' }).click();
const pages = Number((await page.locator('.file .meta').innerText()).match(/\d+/)[0]);
const button = page.getByRole('button', { name: `Split into ${pages} files` });
await button.waitFor({ timeout: 5000 });
await button.click();
await page.waitForFunction((n) => document.querySelectorAll('.results li').length === n, pages, {
	timeout: 30000
});
await page.screenshot({ path: path.join(path.dirname(abs), 'e2e-split-done.png'), fullPage: true });

const outputs = fs
	.readdirSync(outDir)
	.filter((f) => f.endsWith('.pdf'))
	.sort();
const stray = fs.readdirSync(outDir).filter((f) => f.endsWith('.tmp'));
const unchanged = Buffer.compare(before, fs.readFileSync(abs)) === 0;
const ok =
	blocked &&
	named.join() === 'intro.pdf,rest.pdf' &&
	outputs.length === pages &&
	!stray.length &&
	unchanged &&
	!errors.length;
console.log(JSON.stringify({ blocked, named, pages, outputs, stray, unchanged, errors }, null, 1));
if (!ok) process.exit(1);
await browser.close();
