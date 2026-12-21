// Thin wrapper over PDF.js's PDFViewer: page virtualization, text layer (selection,
// copy), link handling, find controller, scroll/spread modes and zoom all come from
// pdfjs-dist's viewer component; this file only wires it up for the app.
// Scoped copy of pdfjs-dist/web/pdf_viewer.css (see scripts/copy-pdfjs-assets.mjs).
import '#lib/pdf/pdf_viewer.scoped.css';
import '#lib/pdf/global.ts';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
	EventBus,
	FindState,
	PDFFindController,
	PDFLinkService,
	PDFViewer,
	ScrollMode,
	SpreadMode
} from 'pdfjs-dist/web/pdf_viewer.mjs';
import type { ScrollKind, SpreadKind } from '#lib/prefs.svelte.ts';
import { fitScale, isFitKind, type FitKind } from './fit.ts';

export { FindState };

/** CSS px per PDF point: PDF.js lays pages out at 96 dpi. */
const CSS_PER_POINT = 96 / 72;
/**
 * Documents up to this many pages have all their page sizes read in the background, so
 * the fitted zooms can use the widest page. Bigger ones are streamed and reading every
 * page would fetch most of the file: they use the pages PDF.js has loaded so far.
 */
const SCAN_LIMIT = 300;
const SCAN_BATCH = 20;

/** Width of the widest page among the first `SCAN_LIMIT`, at scale 1 in CSS px. */
async function scanWidest(doc: PDFDocumentProxy, stop: () => boolean): Promise<number> {
	let widest = 0;
	const count = Math.min(doc.numPages, SCAN_LIMIT);
	for (let from = 1; from <= count && !stop(); from += SCAN_BATCH) {
		const numbers = Array.from(
			{ length: Math.min(SCAN_BATCH, count - from + 1) },
			(_, i) => from + i
		);
		const pages = await Promise.all(numbers.map((n) => doc.getPage(n)));
		for (const page of pages) {
			widest = Math.max(widest, page.getViewport({ scale: CSS_PER_POINT }).width);
		}
	}
	return widest;
}

export interface FindResult {
	state: 'found' | 'notFound' | 'wrapped' | 'pending';
	current: number;
	total: number;
}

export interface ViewerEvents {
	/** Pages are laid out: safe to set zoom, modes and position. */
	onReady(): void;
	onPage(page: number): void;
	onScale(value: string, scale: number): void;
	onFind(result: FindResult): void;
}

export interface Viewer {
	readonly pdf: PDFViewer;
	readonly links: PDFLinkService;
	goTo(page: number): void;
	goToDest(dest: unknown): Promise<void>;
	setScroll(kind: ScrollKind): void;
	setSpread(kind: SpreadKind): void;
	setZoom(value: string): void;
	zoomBy(steps: number): void;
	/** Smooth zoom around a point in the container (wheel, pinch). */
	zoomAt(factor: number, origin: [number, number]): void;
	find(query: string, opts: { again?: boolean; previous?: boolean }): void;
	clearFind(): void;
	destroy(): void;
}

const findStates: Record<number, FindResult['state']> = {
	[FindState.FOUND]: 'found',
	[FindState.NOT_FOUND]: 'notFound',
	[FindState.WRAPPED]: 'wrapped',
	[FindState.PENDING]: 'pending'
};

export interface CreateOptions {
	container: HTMLDivElement;
	viewer: HTMLDivElement;
	doc: PDFDocumentProxy;
	/** Night mode: page colours for text and vector art; images keep their colours. */
	pageColors: { background: string; foreground: string } | null;
	events: ViewerEvents;
}

export function createViewer({
	container,
	viewer,
	doc,
	pageColors,
	events
}: CreateOptions): Viewer {
	const eventBus = new EventBus();
	const links = new PDFLinkService({ eventBus });
	// Offline app: links to the web are shown (title) but never opened.
	links.externalLinkEnabled = false;
	const findController = new PDFFindController({ eventBus, linkService: links });
	const pdf = new PDFViewer({
		container,
		viewer,
		eventBus,
		linkService: links,
		findController,
		textLayerMode: 1,
		removePageBorders: false,
		pageColors: pageColors ?? undefined,
		// Bound canvas memory on phones; PDF.js falls back to CSS zoom above this.
		maxCanvasPixels: 2 ** 24
	});
	links.setViewer(pdf);
	pdf.setDocument(doc);
	links.setDocument(doc, null);

	// "auto" and "page-width" are fitted here (see fit.ts) and handed to PDF.js as plain
	// numbers; `named` remembers which one is active so a resize or a layout change can
	// fit again, and so the zoom menu keeps showing the name. Any other zoom clears it.
	let named: FitKind | null = null;
	let applying = false;
	let destroyed = false;
	let scanned = 0;

	/** Widest page at scale 1: the background scan, or else the pages loaded so far. */
	function widestPage(): number {
		let widest = scanned;
		for (let i = 0; i < pdf.pagesCount; i++) {
			const view = pdf.getPageView(i);
			if (view?.scale > 0) widest = Math.max(widest, view.width / view.scale);
		}
		return widest;
	}

	function applyNamed() {
		if (!named || !pdf.pagesCount) return;
		const first = pdf.getPageView(0);
		if (!first || !(first.scale > 0)) return;
		const scale = fitScale(named, {
			area: { width: container.clientWidth, height: container.clientHeight },
			widest: widestPage(),
			first: { width: first.width / first.scale, height: first.height / first.scale },
			across: pdf.spreadMode !== SpreadMode.NONE && pdf.scrollMode !== ScrollMode.HORIZONTAL ? 2 : 1
		});
		if (scale === null) return;
		applying = true;
		try {
			pdf.currentScale = scale;
		} finally {
			applying = false;
		}
	}

	eventBus.on('pagesinit', () => events.onReady());
	eventBus.on('pagechanging', (e: { pageNumber: number }) => events.onPage(e.pageNumber));
	eventBus.on('scalechanging', (e: { scale: number; presetValue?: string }) =>
		events.onScale(applying && named ? named : (e.presetValue ?? String(e.scale)), e.scale)
	);
	// Page sizes known now: fit again (a no-op when all pages are the same size).
	scanWidest(doc, () => destroyed).then(
		(widest) => {
			if (destroyed) return;
			scanned = widest;
			applyNamed();
		},
		() => {}
	);
	const onFind = (e: { state?: number; matchesCount?: { current: number; total: number } }) => {
		const m = e.matchesCount ?? { current: 0, total: 0 };
		events.onFind({
			state: e.state === undefined ? 'found' : (findStates[e.state] ?? 'found'),
			current: m.current,
			total: m.total
		});
	};
	eventBus.on('updatefindcontrolstate', onFind);
	eventBus.on('updatefindmatchescount', onFind);

	// PDF.js does not watch its container: refit named zooms and re-render on resize
	// (window resize, sidebar toggle, rotating a phone).
	let lastSize = '';
	const resize = new ResizeObserver(() => {
		const size = `${container.clientWidth}x${container.clientHeight}`;
		if (size === lastSize || !pdf.pagesCount) return;
		lastSize = size;
		if (named) applyNamed();
		else if (pdf.currentScaleValue === 'page-fit') pdf.currentScaleValue = 'page-fit';
		pdf.update();
	});
	resize.observe(container);

	let lastQuery = '';
	return {
		pdf,
		links,
		goTo(page) {
			pdf.currentPageNumber = Math.max(1, Math.min(pdf.pagesCount, Math.round(page)));
		},
		goToDest: (dest) => links.goToDestination(dest as string | unknown[]),
		setScroll(kind) {
			pdf.scrollMode = kind === 'single' ? ScrollMode.PAGE : ScrollMode.VERTICAL;
			applyNamed();
		},
		setSpread(kind) {
			// PDF.js: ODD = 1|2 3|4 (plain spread), EVEN = 1 2|3 (cover page alone).
			pdf.spreadMode =
				kind === 'spread' ? SpreadMode.ODD : kind === 'cover' ? SpreadMode.EVEN : SpreadMode.NONE;
			// One page or two across changes the fitted scale.
			applyNamed();
		},
		setZoom(value) {
			named = isFitKind(value) ? value : null;
			if (named) applyNamed();
			else pdf.currentScaleValue = value;
		},
		zoomBy(steps) {
			named = null;
			if (steps > 0) pdf.increaseScale({ steps });
			else if (steps < 0) pdf.decreaseScale({ steps: -steps });
		},
		zoomAt(factor, origin) {
			named = null;
			pdf.updateScale({ scaleFactor: factor, origin, drawingDelay: 300 });
		},
		find(query, { again = false, previous = false }) {
			const type = again && query === lastQuery ? 'again' : '';
			lastQuery = query;
			eventBus.dispatch('find', {
				source: null,
				type,
				query,
				caseSensitive: false,
				entireWord: false,
				highlightAll: true,
				findPrevious: previous,
				matchDiacritics: false
			});
		},
		clearFind() {
			lastQuery = '';
			eventBus.dispatch('findbarclose', { source: null });
		},
		destroy() {
			destroyed = true;
			resize.disconnect();
			pdf.cleanup();
			pdf.setDocument(null as unknown as PDFDocumentProxy);
			links.setDocument(null, null);
		}
	};
}
