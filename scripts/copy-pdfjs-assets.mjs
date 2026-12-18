// Copies the PDF.js runtime assets (CMaps, standard fonts, ICC profiles, image decoders)
// into static/pdfjs so they are served locally. The app is offline: nothing comes from a CDN.
// QuickJS (PDF scripting sandbox) is deliberately not copied: scripting stays disabled.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'node_modules', 'pdfjs-dist');
const dest = path.join(root, 'static', 'pdfjs');

fs.rmSync(dest, { recursive: true, force: true });
for (const dir of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
	fs.cpSync(path.join(src, dir), path.join(dest, dir), {
		recursive: true,
		filter: (p) => !path.basename(p).startsWith('quickjs')
	});
}
console.log('pdfjs assets copied to static/pdfjs');
