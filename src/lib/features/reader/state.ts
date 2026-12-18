// Reader view settings: page layouts and zoom presets.
import type { ScrollKind, SpreadKind } from '#lib/prefs.svelte.ts';

export type ViewMode = 'continuous' | 'single' | 'spread' | 'cover' | 'book';

/** The four layouts of SPEC R6, each a scroll + spread combination. */
export const VIEW_MODES: {
	value: Exclude<ViewMode, 'book'>;
	label: string;
	scroll: ScrollKind;
	spread: SpreadKind;
}[] = [
	{ value: 'continuous', label: 'Continuous', scroll: 'continuous', spread: 'none' },
	{ value: 'single', label: 'Single page', scroll: 'single', spread: 'none' },
	{ value: 'spread', label: 'Two pages', scroll: 'continuous', spread: 'spread' },
	{ value: 'cover', label: 'Two pages, cover', scroll: 'continuous', spread: 'cover' }
];

/** Layout menu: the PDF.js layouts, then book view (SPEC 3.1). */
export const LAYOUT_OPTIONS: { value: ViewMode; label: string }[] = [
	...VIEW_MODES.map(({ value, label }) => ({ value, label })),
	{ value: 'book', label: 'Book' }
];

export function modeOf(scroll: ScrollKind, spread: SpreadKind, book = false): ViewMode {
	if (book) return 'book';
	if (spread === 'spread') return 'spread';
	if (spread === 'cover') return 'cover';
	return scroll === 'single' ? 'single' : 'continuous';
}

export const ZOOM_PRESETS: { value: string; label: string }[] = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'page-width', label: 'Fit width' },
	{ value: 'page-fit', label: 'Fit page' },
	{ value: '0.5', label: '50%' },
	{ value: '0.75', label: '75%' },
	{ value: '1', label: '100%' },
	{ value: '1.25', label: '125%' },
	{ value: '1.5', label: '150%' },
	{ value: '2', label: '200%' },
	{ value: '3', label: '300%' },
	{ value: '4', label: '400%' }
];

export const zoomLabel = (scale: number) => `${Math.round(scale * 100)}%`;

/** "Page 12 of 300" style position, for the recent list. */
export function readingPosition(page: number, pageCount: number): string {
	if (pageCount <= 0) return '';
	const p = Math.min(Math.max(1, page), pageCount);
	return p >= pageCount && pageCount > 1
		? `Finished, ${pageCount} pages`
		: `Page ${p} of ${pageCount}`;
}

/** Short relative day for "opened" times: Today, Yesterday, or a date. */
export function openedLabel(at: number, now = Date.now()): string {
	const day = (t: number) => {
		const d = new Date(t);
		return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	};
	const diff = Math.round((day(now) - day(at)) / 86_400_000);
	if (diff <= 0) return 'Today';
	if (diff === 1) return 'Yesterday';
	return new Date(at).toLocaleDateString(undefined, {
		day: 'numeric',
		month: 'short',
		year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
	});
}
