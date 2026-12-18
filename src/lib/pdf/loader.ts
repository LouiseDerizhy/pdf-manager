// PDF.js loading and thumbnail rendering. PDF.js is used for *rendering only*;
// every structural change to a PDF happens in Rust (pdf-core).
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { FileRef } from '#lib/ipc/types.ts';
import { files } from '#lib/platform/index.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ASSETS = '/pdfjs/';

export const fileKey = (f: FileRef) => JSON.stringify(f);

const docs = new Map<string, Promise<PDFDocumentProxy>>();
const MAX_DOCS = 4;

/**
 * Open (or reuse) a PDF for rendering.
 * TODO(Phase 5): stream large files with PDFDataRangeTransport instead of reading them whole.
 */
export function openPdf(file: FileRef, password?: string | null): Promise<PDFDocumentProxy> {
	const key = fileKey(file);
	const cached = docs.get(key);
	if (cached) return cached;
	const p = files()
		.readBytes(file)
		.then(
			(data) =>
				pdfjs.getDocument({
					data: new Uint8Array(data),
					password: password ?? undefined,
					cMapUrl: ASSETS + 'cmaps/',
					cMapPacked: true,
					standardFontDataUrl: ASSETS + 'standard_fonts/',
					wasmUrl: ASSETS + 'wasm/',
					iccUrl: ASSETS + 'iccs/',
					useSystemFonts: false,
					enableXfa: false
				}).promise
		);
	docs.set(key, p);
	p.catch(() => docs.delete(key));
	// Keep only a few documents open.
	while (docs.size > MAX_DOCS) {
		const oldest = docs.keys().next().value as string;
		closePdf(oldest);
	}
	return p;
}

export function closePdf(key: string) {
	const p = docs.get(key);
	docs.delete(key);
	p?.then((d) => d.loadingTask.destroy()).catch(() => {});
	for (const [k, url] of thumbs) {
		if (k.startsWith(key + '#')) {
			URL.revokeObjectURL(url);
			thumbs.delete(k);
		}
	}
}

// ---- thumbnails ------------------------------------------------------------

const thumbs = new Map<string, string>();
let active = 0;
const queue: Array<() => void> = [];
const MAX_PARALLEL = 2;

function schedule<T>(job: () => Promise<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const run = () => {
			active++;
			job()
				.then(resolve, reject)
				.finally(() => {
					active--;
					queue.shift()?.();
				});
		};
		if (active < MAX_PARALLEL) run();
		else queue.push(run);
	});
}

/** Render page `n` (1-based) to an image URL about `cssWidth` px wide. Cached. */
export function thumbnail(file: FileRef, n: number, cssWidth: number): Promise<string> {
	const key = `${fileKey(file)}#${n}@${cssWidth}`;
	const hit = thumbs.get(key);
	if (hit) return Promise.resolve(hit);
	return schedule(async () => {
		const again = thumbs.get(key);
		if (again) return again;
		const doc = await openPdf(file);
		const page = await doc.getPage(n);
		// Width after /Rotate, so rotated pages get the same displayed width.
		const base = page.getViewport({ scale: 1 });
		const scale = (cssWidth * Math.min(window.devicePixelRatio || 1, 2)) / base.width;
		const viewport = page.getViewport({ scale });
		const canvas = document.createElement('canvas');
		canvas.width = Math.ceil(viewport.width);
		canvas.height = Math.ceil(viewport.height);
		await page.render({ canvas, viewport }).promise;
		page.cleanup();
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
		if (!blob) throw new Error('thumbnail failed');
		const url = URL.createObjectURL(blob);
		thumbs.set(key, url);
		return url;
	});
}
