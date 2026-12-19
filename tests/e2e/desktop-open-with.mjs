// End-to-end check of "Open with" in the real desktop app (Windows / WebView2).
//
// node tests/e2e/desktop-open-with.mjs <app exe> <dir>
//   <app exe> a built app, e.g. target/release/pdf-manager.exe (no other copy may run:
//             the single-instance plugin would hand the files to that one).
//   <dir>     holds outline.pdf and 300-pages.pdf (copies of the generated fixtures).
//
// Windows starts the app with the PDF as an argument. Checks: a file given at start-up
// opens in the Reader; a second launch with another file adds a tab to the running
// window and exits; a launch while another feature is shown switches to the Reader.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const exe = path.resolve(process.argv[2] ?? '');
const dir = path.resolve(process.argv[3] ?? '');
const f = (n) => path.join(dir, n);
if (!fs.existsSync(exe)) throw new Error('usage: desktop-open-with.mjs <app exe> <dir>');
for (const n of ['300-pages.pdf', 'outline.pdf']) {
	if (!fs.existsSync(f(n))) throw new Error(`missing ${n}`);
}

const env = {
	...process.env,
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222'
};
/** Start the app with `args`; resolves with its exit code, or null while it runs. */
function launch(args) {
	const child = spawn(exe, args, { env, stdio: 'ignore' });
	const exited = new Promise((r) => child.on('exit', (code) => r(code)));
	return { child, exited };
}
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

const results = {};
const check = (name, ok, detail = '') => {
	results[name] = ok ? 'ok' : `FAIL ${detail}`;
};

const first = launch([f('outline.pdf')]);
let browser;
for (let i = 0; i < 60 && !browser; i++) {
	browser = await chromium.connectOverCDP('http://127.0.0.1:9222').catch(() => null);
	if (!browser) await new Promise((r) => setTimeout(r, 500));
}
if (!browser) throw new Error('could not connect to the app');
let page;
for (let i = 0; i < 40 && !page; i++) {
	page = browser
		.contexts()[0]
		?.pages()
		.find((p) => /tauri\.localhost|tauri:\/\//.test(p.url()));
	if (!page) await new Promise((r) => setTimeout(r, 250));
}
if (!page) throw new Error('app page not found');
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

const tabNames = () => page.locator('[role="tab"]').allInnerTexts();
const waitShown = (name) =>
	page.waitForFunction(
		(name) => document.querySelector('.reader .bar .name')?.textContent === name,
		name,
		{ timeout: 15000 }
	);

try {
	await waitShown('outline.pdf');
	check('file given at start-up opens in the Reader', new URL(page.url()).pathname === '/read');

	const second = launch([f('300-pages.pdf')]);
	const code = await within(second.exited, 10000);
	check('second launch exits', code === 0, `exit ${code}`);
	await waitShown('300-pages.pdf');
	const tabs = await tabNames();
	check(
		'second file opens as a tab in the running window',
		tabs.length === 2 && tabs.includes('outline.pdf'),
		String(tabs)
	);

	await page.locator('nav.sidebar a:not(.brand)[href$="/split"]').click();
	await page.waitForURL(/\/split/);
	const third = launch([f('outline.pdf')]);
	await within(third.exited, 10000);
	await page.waitForURL(/\/read/, { timeout: 10000 });
	await waitShown('outline.pdf');
	check(
		'a launch while Split is shown switches to the Reader, no duplicate tab',
		(await tabNames()).length === 2,
		String(await tabNames())
	);
	check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
	await browser.close().catch(() => {});
	first.child.kill();
}

console.log(JSON.stringify(results, null, 2));
const failed = Object.values(results).some((v) => v !== 'ok');
console.log(failed ? 'FAILED' : 'all ok');
process.exit(failed ? 1 : 0);
