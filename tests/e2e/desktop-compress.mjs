// End-to-end check of Compress in the real desktop app (Windows / WebView2).
//
// 1. Start the app with remote debugging (see desktop-split.mjs).
// 2. node tests/e2e/desktop-compress.mjs <dir> [screenshot dir]
//    <dir> holds photos.pdf (high-resolution photos), text-only.pdf (300-pages fixture),
//    locked.pdf (encrypted-password-secret fixture) and notes.pdf (not a PDF).
//
// Drops four files: the bad one is reported on its row, the locked one asks for its
// password. Balanced compresses the photos a lot, keeps the password, and keeps the
// text-only original when it cannot be made smaller. Bad custom settings block the run.
// Originals stay unchanged; a second run adds "(2)" instead of overwriting.
import { chromium } from 'playwright';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const names = ['photos.pdf', 'text-only.pdf', 'locked.pdf', 'notes.pdf'];
const inputs = names.map((n) => path.join(dir, n));
if (!inputs.every((f) => fs.existsSync(f))) throw new Error('usage: desktop-compress.mjs <dir>');
for (const f of fs.readdirSync(dir)) if (f.includes('_compressed')) fs.rmSync(path.join(dir, f));
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const before = inputs.map(hash);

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
const check = (name, ok, detail = '') => (results[name] = ok ? 'ok' : `FAIL ${detail}`);

await page.goto('http://localhost:1420/compress', { waitUntil: 'networkidle' });
await page.evaluate(() =>
	window.__TAURI_INTERNALS__.invoke('prefs_set', { key: 'outputDirs', value: {} })
);
await page.reload({ waitUntil: 'networkidle' });
await page.evaluate(
	(paths) =>
		window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
			event: 'tauri://drag-drop',
			payload: { paths, position: { x: 10, y: 10 } }
		}),
	inputs
);
const rows = page.locator('ul.files > li');
await page.waitForFunction(() => document.querySelectorAll('ul.files > li').length === 4);
const row = (name) => rows.filter({ hasText: name });

// Analysis: photos are mostly image data, the text file is not, the bad file is reported.
await row('photos.pdf')
	.getByText(/3 images, \d+% of the file; 3 to reduce/)
	.waitFor({ timeout: 30000 });
await row('text-only.pdf')
	.getByText(/No images/)
	.first()
	.waitFor({ timeout: 30000 });
await row('notes.pdf').getByText('This file is not a PDF.').waitFor({ timeout: 10000 });
check('analysis', true);
const expectPhotos = await row('photos.pdf').locator('.expect').innerText();
check('honest expectation', /3 images will be reduced to 150 DPI/.test(expectPhotos), expectPhotos);

// Password.
const pw = row('locked.pdf').getByLabel('Password');
await pw.fill('nope');
await row('locked.pdf').getByRole('button', { name: 'Unlock' }).click();
await row('locked.pdf').getByText('The password is incorrect.').waitFor({ timeout: 10000 });
await pw.fill('secret');
await row('locked.pdf').getByRole('button', { name: 'Unlock' }).click();
await row('locked.pdf')
	.getByText(/keeps the same password/)
	.waitFor({ timeout: 10000 });
check('password', true);

await page.getByRole('button', { name: 'Remove notes.pdf' }).click();
await page.waitForFunction(() => document.querySelectorAll('ul.files > li').length === 3);

// Custom with a bad value blocks the run and names the field.
await page.getByRole('radio', { name: 'Custom' }).click();
await page.getByLabel('JPEG quality (1–100)').fill('0');
await page.getByText('Use a whole number from 1 to 100.').waitFor();
const blocked = await page.getByRole('button', { name: /^Compress 3 files/ }).isDisabled();
check('custom validation', blocked);
await page.getByRole('radio', { name: 'Balanced' }).click();
await page.getByRole('switch', { name: 'Document information and XMP metadata' }).click();

// Run.
await page.getByRole('button', { name: /^Compress 3 files/ }).click();
await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 3, null, {
	timeout: 120000
});
await page.getByRole('button', { name: 'Cancel' }).waitFor({ state: 'detached', timeout: 60000 });
const table = await page.locator('table tbody tr').allInnerTexts();
if (shots)
	await page.screenshot({ path: path.join(shots, 'compress-results.png'), fullPage: true });

const out = (n) => path.join(dir, n.replace('.pdf', '_compressed.pdf'));
const photosOut = fs.existsSync(out('photos.pdf')) ? fs.statSync(out('photos.pdf')).size : 0;
const photosIn = fs.statSync(inputs[0]).size;
check('photos compressed', photosOut > 0 && photosOut < photosIn / 5, `${photosIn} → ${photosOut}`);
const photoRow = table.find((t) => t.includes('photos'));
check(
	'photo notes',
	/3 images reduced/.test(photoRow ?? '') && /removed metadata/.test(photoRow ?? ''),
	photoRow
);
const lockedRow = table.find((t) => t.includes('locked')) ?? '';
check('locked row', /password kept|Already optimal/i.test(lockedRow), lockedRow);
const textRow = table.find((t) => t.includes('text-only')) ?? '';
const textOut = fs.existsSync(out('text-only.pdf'));
check(
	'never grows',
	textOut
		? fs.statSync(out('text-only.pdf')).size < fs.statSync(inputs[1]).size
		: /Already optimal/.test(textRow),
	textRow
);
check(
	'originals unchanged',
	inputs.every((f, i) => hash(f) === before[i])
);
check('no temp files', !fs.readdirSync(dir).some((f) => f.includes('.tmp')));

// Second run: names do not collide.
await page.getByRole('button', { name: /^Compress 3 files/ }).click();
await page.getByRole('button', { name: 'Cancel' }).waitFor({ state: 'detached', timeout: 120000 });
await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 3);
check('second run renames', fs.existsSync(path.join(dir, 'photos_compressed (2).pdf')));

check('no page errors', errors.length === 0, errors.join('\n'));
console.log(JSON.stringify({ results, table }, null, 2));
await browser.close();
if (Object.values(results).some((r) => r !== 'ok')) process.exit(1);
