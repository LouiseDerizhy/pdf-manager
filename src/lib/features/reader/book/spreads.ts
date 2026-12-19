import { t } from '#lib/i18n/index.svelte.ts';

// Spread arithmetic for book view. Pages are 0-based here (page-flip's indices).
// Landscape shows the cover alone, then pairs: [0] [1 2] [3 4] … ; portrait shows
// one page at a time.

export type BookOrientation = 'portrait' | 'landscape';

/** Index of the spread that holds `page`. */
export function spreadOf(page: number, orientation: BookOrientation): number {
	if (page <= 0) return 0;
	return orientation === 'portrait' ? page : Math.floor((page + 1) / 2);
}

/** First and last page of spread `s` (clamped to the book). */
export function pagesOf(
	s: number,
	pageCount: number,
	orientation: BookOrientation
): [number, number] {
	const last = Math.max(0, pageCount - 1);
	if (s <= 0) return [0, 0];
	if (orientation === 'portrait') {
		const p = Math.min(s, last);
		return [p, p];
	}
	const first = Math.min(2 * s - 1, last);
	return [first, Math.min(2 * s, last)];
}

export function spreadCount(pageCount: number, orientation: BookOrientation): number {
	if (pageCount <= 0) return 0;
	return spreadOf(pageCount - 1, orientation) + 1;
}

/**
 * Pages that should have an image: the current spread and `around` spreads on each
 * side (SPEC: only ±4 spreads around the reading position, never the whole book).
 * Returns an inclusive 0-based page range.
 */
export function renderWindow(
	page: number,
	pageCount: number,
	orientation: BookOrientation,
	around = 4
): [number, number] {
	if (pageCount <= 0) return [0, -1];
	const s = spreadOf(Math.min(Math.max(0, page), pageCount - 1), orientation);
	const lastSpread = spreadCount(pageCount, orientation) - 1;
	const from = pagesOf(Math.max(0, s - around), pageCount, orientation)[0];
	const to = pagesOf(Math.min(lastSpread, s + around), pageCount, orientation)[1];
	return [from, to];
}

/** Render order inside the window: the visible spread first, then outwards. */
export function renderOrder(
	page: number,
	pageCount: number,
	orientation: BookOrientation,
	around = 4
): number[] {
	const [from, to] = renderWindow(page, pageCount, orientation, around);
	const s = spreadOf(Math.min(Math.max(0, page), Math.max(0, pageCount - 1)), orientation);
	const out: number[] = [];
	const add = (sp: number) => {
		if (sp < 0) return;
		const [a, b] = pagesOf(sp, pageCount, orientation);
		for (let p = a; p <= b; p++) if (p >= from && p <= to && !out.includes(p)) out.push(p);
	};
	for (let d = 0; d <= around; d++) {
		add(s + d);
		if (d) add(s - d);
	}
	return out;
}

/** Page shown first after an instant (no animation) step forward or back. */
export function stepTarget(
	page: number,
	dir: 1 | -1,
	pageCount: number,
	orientation: BookOrientation
): number {
	const s = spreadOf(page, orientation) + dir;
	const last = spreadCount(pageCount, orientation) - 1;
	return pagesOf(Math.min(Math.max(0, s), last), pageCount, orientation)[0];
}

/** "Pages 2–3" style label for the visible spread (1-based for people). */
export function spreadLabel(page: number, pageCount: number, orientation: BookOrientation): string {
	const [a, b] = pagesOf(spreadOf(page, orientation), pageCount, orientation);
	return a === b ? t().reader.spreadOne(a + 1) : t().reader.spreadTwo(a + 1, b + 1);
}
