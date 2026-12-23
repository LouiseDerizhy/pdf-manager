// Printing from the Reader. The webview can only print its own page, so the PDF's pages
// are rendered to images in a print-only container that hides the app on paper, then
// the print dialog opens on it. In the app that is the system's own dialog (Rust
// `print_page`: on Windows WebView2's ShowPrintUI with the Windows Print dialog, not
// the Edge print preview); in a plain browser it is window.print(). Android's WebView
// cannot print a page, so the Reader offers no print there.
import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist';

export interface Size {
	width: number;
	height: number;
}

export interface PrintPlan {
	/** Paper size in PDF points: the first page's, as PDF viewers print. */
	sheet: Size;
	/** Per page: turned a quarter so its orientation matches the sheet's. */
	turn: boolean[];
}

const landscape = (s: Size) => s.width > s.height;
const square = (s: Size) => s.width === s.height;

/**
 * Paper and orientation for a print run. Pages are given after their /Rotate. Pages
 * whose orientation differs from the first page are turned, so a landscape table in a
 * portrait report fills the sheet instead of printing small in the middle.
 */
export function printPlan(pages: Size[]): PrintPlan {
	const sheet = pages[0] ?? { width: 595, height: 842 };
	return {
		sheet: { width: sheet.width, height: sheet.height },
		turn: pages.map((p) => !square(p) && !square(sheet) && landscape(p) !== landscape(sheet))
	};
}

/** Print resolution: enough for text and scans, as PDF.js prints. */
export const PRINT_DPI = 150;
/** Canvas pixel ceiling per page, as in the viewer: bounds memory for huge pages. */
export const MAX_PRINT_PIXELS = 2 ** 24;

/** Render scale (pixels per PDF point) for a page: `dpi`, lowered for huge pages. */
export function printScale(page: Size, dpi = PRINT_DPI, maxPixels = MAX_PRINT_PIXELS): number {
	const scale = dpi / 72;
	const pixels = page.width * scale * page.height * scale;
	return pixels > maxPixels ? scale * Math.sqrt(maxPixels / pixels) : scale;
}

/** The print-only page CSS. Sizes in points so the paper matches the PDF's. */
export function printCss(sheet: Size): string {
	const w = `${sheet.width}pt`;
	const h = `${sheet.height}pt`;
	return `
@page { size: ${w} ${h}; margin: 0; }
.print-sheets { display: none; }
@media print {
	html, body { height: auto !important; overflow: visible !important; background: none !important; }
	body > :not(.print-sheets) { display: none !important; }
	.print-sheets { display: block; }
	.print-sheets > div {
		width: ${w}; height: ${h};
		display: flex; align-items: center; justify-content: center;
		overflow: hidden; break-inside: avoid; break-after: page;
	}
	.print-sheets > div:last-child { break-after: auto; }
	.print-sheets img { display: block; max-width: 100%; max-height: 100%; }
}`;
}

/** The container of the last print run, kept until printing is over. */
let sheets: { root: HTMLElement; style: HTMLStyleElement; urls: string[] } | null = null;

/** Remove the print container and free its images. */
export function clearPrint() {
	if (!sheets) return;
	sheets.root.remove();
	sheets.style.remove();
	for (const url of sheets.urls) URL.revokeObjectURL(url);
	sheets = null;
}

export interface PrintOptions {
	signal: AbortSignal;
	/** Pages ready so far. */
	onProgress(done: number, total: number): void;
	/** Opens the print dialog on the page once the pages are ready. */
	openDialog(): unknown;
}

/**
 * Render every page for print and open the system print dialog. Resolves once the
 * dialog is open or done (the webview decides); rejects with an AbortError if
 * `signal` is aborted while the pages are rendered.
 */
export async function printDocument(
	doc: PDFDocumentProxy,
	{ signal, onProgress, openDialog }: PrintOptions
) {
	clearPrint();
	const total = doc.numPages;
	const sizes: Size[] = [];
	for (let n = 1; n <= total; n++) {
		signal.throwIfAborted();
		const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
		sizes.push({ width: vp.width, height: vp.height });
	}
	const plan = printPlan(sizes);

	const style = document.createElement('style');
	style.textContent = printCss(plan.sheet);
	const root = document.createElement('div');
	root.className = 'print-sheets';
	root.setAttribute('aria-hidden', 'true');
	const urls: string[] = [];
	const canvas = document.createElement('canvas');
	const run = { root, style, urls };
	try {
		onProgress(0, total);
		for (let n = 1; n <= total; n++) {
			signal.throwIfAborted();
			const page = await doc.getPage(n);
			const turn = plan.turn[n - 1] ?? false;
			const viewport = page.getViewport({
				scale: printScale(sizes[n - 1]!),
				rotation: (page.rotate + (turn ? 90 : 0)) % 360
			});
			canvas.width = Math.ceil(viewport.width);
			canvas.height = Math.ceil(viewport.height);
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('canvas unavailable');
			// Paper is white: transparent page areas must not print as the theme's colour.
			ctx.fillStyle = 'white';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			const task = page.render({
				canvas,
				viewport,
				intent: 'print',
				// Form field values and annotations print as they show.
				annotationMode: AnnotationMode.ENABLE_STORAGE
			});
			const stop = () => task.cancel();
			signal.addEventListener('abort', stop, { once: true });
			try {
				await task.promise;
			} finally {
				signal.removeEventListener('abort', stop);
				page.cleanup();
			}
			signal.throwIfAborted();
			const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
			if (!blob) throw new Error('page image failed');
			const url = URL.createObjectURL(blob);
			urls.push(url);
			const sheet = document.createElement('div');
			const img = document.createElement('img');
			img.alt = '';
			img.src = url;
			sheet.append(img);
			root.append(sheet);
			// Decoded now, so the print layout never waits on (or misses) an image.
			await img.decode().catch(() => {});
			onProgress(n, total);
		}
	} catch (e) {
		for (const url of urls) URL.revokeObjectURL(url);
		throw e;
	} finally {
		canvas.width = canvas.height = 0;
	}
	signal.throwIfAborted();

	document.head.append(style);
	document.body.append(root);
	sheets = run;
	// The system dialog opens without blocking and prints after it closes, so the
	// container stays until the next print or until the Reader closes (clearPrint). Only
	// the browser's window.print() is followed by afterprint once printing is over.
	await openDialog();
}
