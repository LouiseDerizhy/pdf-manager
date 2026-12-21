// Zoom fitting for the Reader. PDF.js fits "page width" to the page that happens to be
// current and caps "auto" at 125 %. So on a wide screen pages stayed far narrower than
// the screen, and in a PDF whose pages differ in size the wider ones ran past it. These
// two values are fitted to the widest page of the document instead.

/** Space PDF.js keeps beside a fitted page: page margins and the scrollbar. */
export const FIT_PADDING = 40;
/** Space PDF.js keeps above and below a page that is fitted to the height. */
const VERTICAL_PADDING = 5;
/** PDF.js zoom limits. */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 10;

/** The named zooms the app fits itself. */
export type FitKind = 'auto' | 'page-width';

export const isFitKind = (value: string): value is FitKind =>
	value === 'auto' || value === 'page-width';

export interface FitInput {
	/** The reading area, in CSS px. */
	area: { width: number; height: number };
	/** Width of the widest page at scale 1, in CSS px. */
	widest: number;
	/** The first page at scale 1, in CSS px. */
	first: { width: number; height: number };
	/** Pages side by side: 2 in the spread layouts. */
	across: 1 | 2;
}

/**
 * Scale that makes the widest page fill the reading area, or null while the area or
 * the pages have no size yet. `auto` is the same, except that a document that opens on
 * a landscape page (slides) shows that page whole.
 */
export function fitScale(kind: FitKind, { area, widest, first, across }: FitInput): number | null {
	if (!(area.width > FIT_PADDING) || !(widest > 0)) return null;
	let scale = (area.width - FIT_PADDING) / (widest * across);
	if (kind === 'auto' && first.width > first.height && first.height > 0) {
		if (area.height > VERTICAL_PADDING) {
			scale = Math.min(scale, (area.height - VERTICAL_PADDING) / first.height);
		}
	}
	return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}
