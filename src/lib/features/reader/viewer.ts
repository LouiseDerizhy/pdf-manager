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

export { FindState };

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

	eventBus.on('pagesinit', () => events.onReady());
	eventBus.on('pagechanging', (e: { pageNumber: number }) => events.onPage(e.pageNumber));
	eventBus.on('scalechanging', (e: { scale: number; presetValue?: string }) =>
		events.onScale(e.presetValue ?? String(e.scale), e.scale)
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
		const value = pdf.currentScaleValue;
		if (value === 'auto' || value === 'page-width' || value === 'page-fit') {
			pdf.currentScaleValue = value;
		}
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
		},
		setSpread(kind) {
			// PDF.js: ODD = 1|2 3|4 (plain spread), EVEN = 1 2|3 (cover page alone).
			pdf.spreadMode =
				kind === 'spread' ? SpreadMode.ODD : kind === 'cover' ? SpreadMode.EVEN : SpreadMode.NONE;
		},
		setZoom(value) {
			pdf.currentScaleValue = value;
		},
		zoomBy(steps) {
			if (steps > 0) pdf.increaseScale({ steps });
			else if (steps < 0) pdf.decreaseScale({ steps: -steps });
		},
		zoomAt(factor, origin) {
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
			resize.disconnect();
			pdf.cleanup();
			pdf.setDocument(null as unknown as PDFDocumentProxy);
			links.setDocument(null, null);
		}
	};
}
