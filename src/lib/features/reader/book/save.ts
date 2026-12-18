// "Save as book view": default file name and the plain-language summary of the plan.
import type { BookLayoutPlan } from '#lib/ipc/types.ts';

/** "Report.pdf" → "Report_book.pdf". */
export function bookFileName(name: string): string {
	const base = name.replace(/\.pdf$/i, '').trim() || 'document';
	return `${base}_book.pdf`;
}

const LAYOUTS: Record<string, string> = {
	SinglePage: 'one page at a time',
	OneColumn: 'continuous pages',
	TwoColumnLeft: 'two pages side by side',
	TwoColumnRight: 'two pages side by side, cover alone',
	TwoPageLeft: 'two pages at a time',
	TwoPageRight: 'two pages at a time, cover alone'
};

/** What the copy changes, one sentence per line. */
export function planNotes(plan: BookLayoutPlan): string[] {
	if (plan.already) {
		return [
			'This PDF already opens as a book: two pages at a time with the cover alone.',
			'No copy is needed.'
		];
	}
	const notes = [
		'The copy opens in other PDF readers two pages at a time, with the cover on its own.'
	];
	const now = plan.pageLayout && LAYOUTS[plan.pageLayout];
	if (now) notes.push(`Right now it opens as ${now}.`);
	if (plan.hasOutlines) notes.push('The bookmarks panel opens with it.');
	if (plan.encrypted) notes.push('The copy keeps the same password.');
	notes.push(
		plan.incremental
			? 'Pages and content are not touched; only the opening layout changes.'
			: 'The file had a damaged index, so the copy is rebuilt with a fresh one.'
	);
	notes.push('The original stays as it is.');
	return notes;
}
