// Reader view settings: page layouts and zoom presets.
import { formatNumber, i18n, t } from '#lib/i18n/index.svelte.ts';
import type { ScrollKind, SpreadKind } from '#lib/prefs.svelte.ts';

export type ViewMode = 'continuous' | 'single' | 'spread' | 'cover' | 'book';

/** The four layouts of SPEC R6, each a scroll + spread combination. */
export const VIEW_MODES: {
	value: Exclude<ViewMode, 'book'>;
	scroll: ScrollKind;
	spread: SpreadKind;
}[] = [
	{ value: 'continuous', scroll: 'continuous', spread: 'none' },
	{ value: 'single', scroll: 'single', spread: 'none' },
	{ value: 'spread', scroll: 'continuous', spread: 'spread' },
	{ value: 'cover', scroll: 'continuous', spread: 'cover' }
];

/** Layout menu: the PDF.js layouts, then book view (SPEC 3.1). Labels: i18n `reader.layouts`. */
export const LAYOUT_OPTIONS: ViewMode[] = [...VIEW_MODES.map((v) => v.value), 'book'];

export function modeOf(scroll: ScrollKind, spread: SpreadKind, book = false): ViewMode {
	if (book) return 'book';
	if (spread === 'spread') return 'spread';
	if (spread === 'cover') return 'cover';
	return scroll === 'single' ? 'single' : 'continuous';
}

/** Zoom menu values: the named fits, then fixed scales. */
export const ZOOM_PRESETS = [
	'auto',
	'page-width',
	'page-fit',
	'0.5',
	'0.75',
	'1',
	'1.25',
	'1.5',
	'2',
	'3',
	'4'
] as const;

/** Menu label for a zoom value: a named fit, or a percentage. */
export function zoomPresetLabel(value: string): string {
	const named = t().reader.zoomPresets as Record<string, string>;
	return named[value] ?? zoomLabel(Number(value));
}

export const zoomLabel = (scale: number) => `${formatNumber(Math.round(scale * 100))}%`;

/** "Page 12 of 300" style position, for the recent list. */
export function readingPosition(page: number, pageCount: number): string {
	if (pageCount <= 0) return '';
	const p = Math.min(Math.max(1, page), pageCount);
	return p >= pageCount && pageCount > 1
		? t().reader.finished(pageCount)
		: t().reader.position1(p, pageCount);
}

/** Short relative day for "opened" times: Today, Yesterday, or a date. */
export function openedLabel(at: number, now = Date.now()): string {
	const day = (t: number) => {
		const d = new Date(t);
		return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	};
	const diff = Math.round((day(now) - day(at)) / 86_400_000);
	if (diff <= 0) return t().reader.today;
	if (diff === 1) return t().reader.yesterday;
	return new Date(at).toLocaleDateString(i18n.locale, {
		day: 'numeric',
		month: 'short',
		year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
	});
}
