// Personal bookmarks and notes per page (SPEC R9). Kept in the local prefs store,
// never written into the PDF. One mark per page: a bookmark is a mark without a note.
import type { FileRef } from '#lib/ipc/types.ts';

export interface Mark {
	page: number;
	note: string;
	/** ms since epoch, last change */
	at: number;
}

export interface MarkSet {
	file: FileRef;
	marks: Mark[];
}

/** Files with marks that are remembered; the oldest are dropped first. */
export const MAX_MARKED_FILES = 200;
/** Keeps one runaway note from filling the settings file. */
export const MAX_NOTE = 4000;

const same = (a: FileRef, b: FileRef) => JSON.stringify(a) === JSON.stringify(b);
const byPage = (a: Mark, b: Mark) => a.page - b.page;

export function marksFor(sets: MarkSet[], file: FileRef): Mark[] {
	return sets.find((s) => same(s.file, file))?.marks ?? [];
}

/** The list with this file's marks replaced; the file moves to the front. Pure. */
function withMarks(sets: MarkSet[], file: FileRef, marks: Mark[]): MarkSet[] {
	const rest = sets.filter((s) => !same(s.file, file));
	if (!marks.length) return rest;
	return [{ file, marks: [...marks].sort(byPage) }, ...rest].slice(0, MAX_MARKED_FILES);
}

/** Bookmark the page, or remove its mark (and note) when there is one. */
export function toggleMark(sets: MarkSet[], file: FileRef, page: number, now: number): MarkSet[] {
	const marks = marksFor(sets, file);
	return marks.some((m) => m.page === page)
		? withMarks(
				sets,
				file,
				marks.filter((m) => m.page !== page)
			)
		: withMarks(sets, file, [...marks, { page, note: '', at: now }]);
}

/** Set the note of a page; a page without a mark gets one. */
export function setNote(
	sets: MarkSet[],
	file: FileRef,
	page: number,
	note: string,
	now: number
): MarkSet[] {
	const text = note.slice(0, MAX_NOTE);
	const marks = marksFor(sets, file).filter((m) => m.page !== page);
	return withMarks(sets, file, [...marks, { page, note: text, at: now }]);
}

export function removeMark(sets: MarkSet[], file: FileRef, page: number): MarkSet[] {
	return withMarks(
		sets,
		file,
		marksFor(sets, file).filter((m) => m.page !== page)
	);
}

/** Marks that still fit the document (a file can be replaced by a shorter one). */
export function marksInRange(marks: Mark[], pageCount: number): Mark[] {
	return marks.filter((m) => m.page >= 1 && m.page <= pageCount);
}
