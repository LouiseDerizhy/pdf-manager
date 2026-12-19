// Types for the parts of page-flip 2.0.7 (MIT, StPageFlip) that FlipEngine uses.
// The package ships no declarations; only FlipEngine.ts may import it.
declare module 'page-flip/dist/js/page-flip.module.js' {
	export interface PageFlipSettings {
		startPage?: number;
		size?: 'fixed' | 'stretch';
		width: number;
		height: number;
		minWidth?: number;
		maxWidth?: number;
		minHeight?: number;
		maxHeight?: number;
		drawShadow?: boolean;
		flippingTime?: number;
		usePortrait?: boolean;
		startZIndex?: number;
		autoSize?: boolean;
		maxShadowOpacity?: number;
		showCover?: boolean;
		mobileScrollSupport?: boolean;
		clickEventForward?: boolean;
		useMouseEvents?: boolean;
		swipeDistance?: number;
		showPageCorners?: boolean;
		disableFlipByClick?: boolean;
	}

	/** One page as page-flip models it. */
	export interface Page {
		/** The density the page was created with. */
		setDensity(density: 'soft' | 'hard'): void;
		/** The density it is drawn with now (also sets the `--soft` / `--hard` class). */
		setDrawingDensity(density: 'soft' | 'hard'): void;
		getDensity(): 'soft' | 'hard';
	}

	export interface PageFlipEvent<T> {
		data: T;
		object: PageFlip;
	}

	export class PageFlip {
		constructor(element: HTMLElement, settings: PageFlipSettings);
		loadFromHTML(items: HTMLElement[]): void;
		updateFromHtml(items: HTMLElement[]): void;
		update(): void;
		destroy(): void;
		turnToPage(page: number): void;
		flipNext(corner?: 'top' | 'bottom'): void;
		flipPrev(corner?: 'top' | 'bottom'): void;
		flip(page: number, corner?: 'top' | 'bottom'): void;
		getPageCount(): number;
		getPage(index: number): Page;
		getCurrentPageIndex(): number;
		getOrientation(): 'portrait' | 'landscape';
		getState(): 'user_fold' | 'fold_corner' | 'flipping' | 'read';
		on(event: 'flip', cb: (e: PageFlipEvent<number>) => void): PageFlip;
		on(
			event: 'changeOrientation',
			cb: (e: PageFlipEvent<'portrait' | 'landscape'>) => void
		): PageFlip;
		on(event: 'changeState', cb: (e: PageFlipEvent<string>) => void): PageFlip;
		on(
			event: 'init' | 'update',
			cb: (e: PageFlipEvent<{ page: number; mode: string }>) => void
		): PageFlip;
		off(event: string): void;
	}
}
