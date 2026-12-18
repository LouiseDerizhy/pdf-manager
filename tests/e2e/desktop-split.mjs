// End-to-end check of the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging:
//      $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"; pnpm tauri dev
// 2. node tests/e2e/desktop-split.mjs <path-to-a-copy-of-a-pdf>
//
// Simulates dropping the PDF onto the window, splits it into single pages through the UI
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
const button = page.getByRole('button', { name: /Split into \d+ single pages/ });
await button.waitFor({ timeout: 10000 });
const pages = Number((await button.innerText()).match(/\d+/)[0]);
await button.click();
await page.getByText('Done').waitFor({ timeout: 30000 });
await page.screenshot({ path: path.join(path.dirname(abs), 'e2e-split-done.png') });

const outputs = fs
	.readdirSync(outDir)
	.filter((f) => f.endsWith('.pdf'))
	.sort();
const stray = fs.readdirSync(outDir).filter((f) => f.endsWith('.tmp'));
const unchanged = Buffer.compare(before, fs.readFileSync(abs)) === 0;
console.log(JSON.stringify({ pages, outputs, stray, unchanged, errors }, null, 1));
if (outputs.length !== pages || stray.length || !unchanged || errors.length) process.exit(1);
await browser.close();
