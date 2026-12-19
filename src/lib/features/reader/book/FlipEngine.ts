// The page-turning engine behind book view. page-flip (StPageFlip, MIT) is no longer
// maintained, so it is used only through this adapter: replacing it means rewriting
// this file, not the Reader. Pages are plain elements owned by the caller; the engine
// only moves them.
import { PageFlip } from 'page-flip/dist/js/page-flip.module.js';
import { stepTarget, spreadOf, tapStep, type BookOrientation, type TouchMark } from './spreads.ts';

export interface FlipEngineOptions {
	/** One element per page, in order. */
	pages: HTMLElement[];
	/** Page proportions (any unit): the book is laid out at this aspect ratio. */
	pageWidth: number;
	pageHeight: number;
	/** 0-based page to open at. */
	startPage: number;
	/** Below twice this width (CSS px) the book shows one page at a time. */
	minPageWidth: number;
	/** No turning animation, shadows or corner peel. */
	reducedMotion: boolean;
	onFlip(page: number): void;
	onOrientation(orientation: BookOrientation): void;
}

export interface FlipEngine {
	/** 0-based first page of the visible spread. */
	readonly page: number;
	readonly orientation: BookOrientation;
	next(): void;
	prev(): void;
	/** Show `page` (0-based). Neighbouring spreads turn with animation, far ones jump. */
	go(page: number): void;
	/** Re-measure after the host changed size. */
	resize(): void;
	destroy(): void;
}

export function createFlipEngine(host: HTMLElement, opts: FlipEngineOptions): FlipEngine {
	const count = opts.pages.length;
	const pf = new PageFlip(host, {
		size: 'stretch',
		width: opts.pageWidth,
		height: opts.pageHeight,
		minWidth: opts.minPageWidth,
		maxWidth: 10_000,
		minHeight: 100,
		maxHeight: 10_000,
		// The host is sized by CSS; page-flip fits the book inside it.
		autoSize: false,
		startPage: Math.min(Math.max(0, opts.startPage), Math.max(0, count - 1)),
		showCover: true,
		usePortrait: true,
		drawShadow: !opts.reducedMotion,
		maxShadowOpacity: 0.35,
		flippingTime: opts.reducedMotion ? 1 : 650,
		showPageCorners: !opts.reducedMotion,
		mobileScrollSupport: false,
		swipeDistance: 30
	});
	pf.on('flip', (e) => opts.onFlip(e.data));
	pf.on('changeOrientation', (e) => opts.onOrientation(e.data));
	pf.loadFromHTML(opts.pages);
	// With showCover, page-flip makes the cover and a lone last page "hard": they swing
	// round instead of curling, with a full-strength shadow over the empty half from the
	// first frame, and do not follow a finger. Every page soft turns them like the rest.
	for (let i = 0; i < count; i++) {
		const page = pf.getPage(i);
		page.setDensity('soft');
		page.setDrawingDensity('soft');
	}

	const orientation = (): BookOrientation =>
		pf.getOrientation() === 'portrait' ? 'portrait' : 'landscape';
	const busy = () => pf.getState() !== 'read';

	function step(dir: 1 | -1) {
		if (busy()) return;
		if (opts.reducedMotion) {
			pf.turnToPage(stepTarget(pf.getCurrentPageIndex(), dir, count, orientation()));
		} else if (dir > 0) pf.flipNext();
		else pf.flipPrev();
	}

	// page-flip reacts to a touch only once it has been held for 250 ms, so a quick tap
	// did nothing on phones and tablets. Quick taps are handled here instead.
	let touchStart: TouchMark | null = null;
	const onTouchStart = (e: TouchEvent) => {
		const p = e.touches.length === 1 ? e.touches[0] : undefined;
		touchStart = p ? { x: p.clientX, y: p.clientY, t: e.timeStamp } : null;
	};
	const onTouchEnd = (e: TouchEvent) => {
		const p = e.changedTouches[0];
		const start = touchStart;
		touchStart = null;
		if (!start || !p) return;
		const r = host.getBoundingClientRect();
		const dir = tapStep(start, { x: p.clientX, y: p.clientY, t: e.timeStamp }, r.left, r.width);
		if (dir) step(dir);
	};
	host.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
	host.addEventListener('touchend', onTouchEnd, { passive: true, capture: true });

	return {
		get page() {
			return pf.getCurrentPageIndex();
		},
		get orientation() {
			return orientation();
		},
		next: () => step(1),
		prev: () => step(-1),
		go(page) {
			const p = Math.min(Math.max(0, page), count - 1);
			const o = orientation();
			const from = spreadOf(pf.getCurrentPageIndex(), o);
			const to = spreadOf(p, o);
			if (from === to) return;
			if (!opts.reducedMotion && !busy() && Math.abs(to - from) === 1) pf.flip(p);
			else pf.turnToPage(p);
		},
		resize: () => pf.update(),
		destroy() {
			host.removeEventListener('touchstart', onTouchStart, { capture: true });
			host.removeEventListener('touchend', onTouchEnd, { capture: true });
			pf.destroy();
		}
	};
}
