// Personal bookmarks and notes per page (SPEC R9). Kept in the local prefs store,
// never written into the PDF. One mark per page: a bookmark is a mark without a note.
import { fileKey, isFileRef, sameFile } from '#lib/ipc/fileref.ts';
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

const byPage = (a: Mark, b: Mark) => a.page - b.page;

export function marksFor(sets: MarkSet[], file: FileRef): Mark[] {
	return sets.find((s) => sameFile(s.file, file))?.marks ?? [];
}

/** The list with this file's marks replaced; the file moves to the front. Pure. */
function withMarks(sets: MarkSet[], file: FileRef, marks: Mark[]): MarkSet[] {
	const rest = sets.filter((s) => !sameFile(s.file, file));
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

/**
 * Stored mark sets, cleaned: unusable entries dropped and sets of the same file merged
 * (one mark per page, the newest wins). Earlier versions keyed files by field order, so
 * a settings file can hold the same file twice. Pure.
 */
export function normalizeMarkSets(raw: unknown): MarkSet[] {
	if (!Array.isArray(raw)) return [];
	const byFile = new Map<string, { file: FileRef; pages: Map<number, Mark> }>();
	for (const s of raw as Array<Partial<MarkSet> | null>) {
		if (!s || !isFileRef(s.file) || !Array.isArray(s.marks)) continue;
		const k = fileKey(s.file);
		let entry = byFile.get(k);
		if (!entry) byFile.set(k, (entry = { file: s.file, pages: new Map() }));
		for (const m of s.marks as Array<Partial<Mark> | null>) {
			if (!m || !Number.isInteger(m.page)) continue;
			const mark: Mark = {
				page: m.page!,
				note: typeof m.note === 'string' ? m.note : '',
				at: typeof m.at === 'number' ? m.at : 0
			};
			const had = entry.pages.get(mark.page);
			if (!had || had.at < mark.at) entry.pages.set(mark.page, mark);
		}
	}
	return [...byFile.values()]
		.filter((e) => e.pages.size)
		.map((e) => ({ file: e.file, marks: [...e.pages.values()].sort(byPage) }))
		.slice(0, MAX_MARKED_FILES);
}
