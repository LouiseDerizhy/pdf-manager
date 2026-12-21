// PDF.js loading and thumbnail rendering. PDF.js is used for *rendering only*;
// every structural change to a PDF happens in Rust (pdf-core).
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fileKey } from '#lib/ipc/fileref.ts';
import type { FileRef } from '#lib/ipc/types.ts';
import { files } from '#lib/platform/index.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ASSETS = '/pdfjs/';

export { fileKey };

interface OpenDoc {
	doc: Promise<PDFDocumentProxy>;
	close: () => void;
}

const docs = new Map<string, OpenDoc>();
const MAX_DOCS = 4;
/** Files up to this size are read in one go; larger ones load on demand in chunks. */
const WHOLE_FILE_LIMIT = 2 * 1024 * 1024;
const CHUNK = 256 * 1024;

/**
 * Open (or reuse) a PDF for rendering. Large files are never read whole: PDF.js asks
 * for byte ranges through a PDFDataRangeTransport backed by the platform gateway.
 */
export function openPdf(file: FileRef, password?: string | null): Promise<PDFDocumentProxy> {
	const key = fileKey(file);
	const cached = docs.get(key);
	if (cached) return cached.doc;

	let close = () => {};
	const doc = (async () => {
		const src = await files().openRange(file);
		let task: ReturnType<typeof pdfjs.getDocument> | null = null;
		close = () => {
			src.close();
			void task?.destroy();
		};
		const initial = src.length <= WHOLE_FILE_LIMIT ? await src.read(0, src.length) : null;
		const transport = new pdfjs.PDFDataRangeTransport(src.length, initial, !!initial);
		transport.requestDataRange = (begin: number, end: number) => {
			src.read(begin, end).then(
				(chunk) => transport.onDataRange(begin, chunk),
				() => void task?.destroy()
			);
		};
		task = pdfjs.getDocument({
			range: transport,
			rangeChunkSize: CHUNK,
			disableAutoFetch: true,
			disableStream: true,
			password: password ?? undefined,
			cMapUrl: ASSETS + 'cmaps/',
			cMapPacked: true,
			standardFontDataUrl: ASSETS + 'standard_fonts/',
			wasmUrl: ASSETS + 'wasm/',
			iccUrl: ASSETS + 'iccs/',
			useSystemFonts: false,
			enableXfa: false
		});
		return task.promise;
	})();
	docs.set(key, { doc, close: () => close() });
	doc.catch(() => {
		if (docs.get(key)?.doc === doc) {
			docs.get(key)?.close();
			docs.delete(key);
		}
	});
	// Keep only a few documents open (never one the Reader is showing).
	for (const k of [...docs.keys()]) {
		if (docs.size <= MAX_DOCS) break;
		if (!pinned.has(k) && k !== key) closePdf(k);
	}
	return doc;
}

const pinned = new Set<string>();

/** Keep a document open while a view (the Reader) uses it. */
export function pinPdf(file: FileRef, on: boolean) {
	const key = fileKey(file);
	if (on) pinned.add(key);
	else pinned.delete(key);
}

/** Bumped when a document is closed, so queued thumbnail jobs for it are dropped. */
const epochs = new Map<string, number>();
const epochOf = (key: string) => epochs.get(key) ?? 0;

export function closePdf(key: string) {
	epochs.set(key, epochOf(key) + 1);
	const d = docs.get(key);
	docs.delete(key);
	d?.close();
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
	const docKey = fileKey(file);
	const epoch = epochOf(docKey);
	return schedule(async () => {
		const again = thumbs.get(key);
		if (again) return again;
		// The document was closed while this job waited: don't reopen it.
		if (epochOf(docKey) !== epoch) throw new Error('document closed');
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
		if (epochOf(docKey) !== epoch) {
			URL.revokeObjectURL(url);
			throw new Error('document closed');
		}
		thumbs.set(key, url);
		return url;
	});
}
