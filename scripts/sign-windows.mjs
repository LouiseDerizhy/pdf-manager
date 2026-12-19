// Windows code signing for `pnpm tauri build` (bundle.windows.signCommand).
// Tauri calls this for the app executable and for each installer.
//
// The certificate is chosen per machine, never committed: the thumbprint of a
// code-signing certificate in the user's certificate store, from the environment
// variable PDFM_SIGN_THUMBPRINT or from ~/.pdfmanager/windows-signing.json
// ({ "thumbprint": "…", "timestampUrl": "…" (optional) }). Without one the file is
// left unsigned and the build carries on.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const file = process.argv[2];
if (!file) throw new Error('usage: sign-windows.mjs <file>');

const configPath = path.join(os.homedir(), '.pdfmanager', 'windows-signing.json');
const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
const thumbprint = (process.env.PDFM_SIGN_THUMBPRINT ?? config.thumbprint ?? '').replace(/\s/g, '');
if (!thumbprint) {
	console.log(`sign-windows: no certificate configured, ${path.basename(file)} left unsigned`);
	process.exit(0);
}

/** signtool.exe from the newest installed Windows SDK. */
function findSigntool() {
	if (process.env.PDFM_SIGNTOOL) return process.env.PDFM_SIGNTOOL;
	const root = path.join(
		process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)',
		'Windows Kits/10/bin'
	);
	const versions = fs.existsSync(root)
		? fs
				.readdirSync(root)
				.filter((v) => /^10\./.test(v))
				.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
		: [];
	for (const v of versions) {
		const exe = path.join(root, v, 'x64', 'signtool.exe');
		if (fs.existsSync(exe)) return exe;
	}
	throw new Error('signtool.exe not found: install the Windows SDK or set PDFM_SIGNTOOL');
}

const args = ['sign', '/sha1', thumbprint, '/fd', 'sha256', '/d', 'PDF Manager'];
// A timestamp keeps the signature valid after the certificate expires. It contacts the
// timestamp server during the build only; the app itself never goes online.
if (config.timestampUrl) args.push('/tr', config.timestampUrl, '/td', 'sha256');
args.push(file);
execFileSync(findSigntool(), args, { stdio: 'inherit' });
