// "Save as book view": default file name and the plain-language summary of the plan.
import { t } from '#lib/i18n/index.svelte.ts';
import type { BookLayoutPlan } from '#lib/ipc/types.ts';

/** "Report.pdf" → "Report_book.pdf". */
export function bookFileName(name: string): string {
	const base = name.replace(/\.pdf$/i, '').trim() || 'document';
	return `${base}_book.pdf`;
}

/** What the copy changes, one sentence per line. */
export function planNotes(plan: BookLayoutPlan): string[] {
	const m = t().reader.plan;
	if (plan.already) return [m.already, m.noCopy];
	const notes = [m.opens];
	const now = plan.pageLayout && m.layouts[plan.pageLayout];
	if (now) notes.push(m.now(now));
	if (plan.hasOutlines) notes.push(m.bookmarks);
	if (plan.encrypted) notes.push(m.password);
	notes.push(plan.incremental ? m.incremental : m.rebuilt);
	notes.push(m.original);
	return notes;
}
