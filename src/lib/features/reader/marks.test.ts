import { describe, expect, it } from 'vitest';
import type { FileRef } from '#lib/ipc/types.ts';
import {
	MAX_MARKED_FILES,
	MAX_NOTE,
	marksFor,
	marksInRange,
	normalizeMarkSets,
	removeMark,
	setNote,
	toggleMark,
	type MarkSet
} from './marks.ts';

const a: FileRef = { kind: 'path', path: 'C:/a.pdf' };
const b: FileRef = { kind: 'path', path: 'C:/b.pdf' };

describe('marks', () => {
	it('toggles a bookmark on and off, sorted by page', () => {
		let s: MarkSet[] = [];
		s = toggleMark(s, a, 9, 1);
		s = toggleMark(s, a, 2, 2);
		expect(marksFor(s, a).map((m) => m.page)).toEqual([2, 9]);
		s = toggleMark(s, a, 9, 3);
		expect(marksFor(s, a).map((m) => m.page)).toEqual([2]);
		s = toggleMark(s, a, 2, 4);
		expect(s).toEqual([]);
	});

	it('keeps files apart and puts the last changed file first', () => {
		let s = toggleMark([], a, 1, 1);
		s = toggleMark(s, b, 1, 2);
		expect(s.map((x) => x.file)).toEqual([b, a]);
		s = setNote(s, a, 1, 'x', 3);
		expect(s.map((x) => x.file)).toEqual([a, b]);
		expect(marksFor(s, b)).toHaveLength(1);
	});

	it('a note marks the page and replaces the earlier note', () => {
		let s = setNote([], a, 4, 'first', 1);
		s = setNote(s, a, 4, 'second', 2);
		expect(marksFor(s, a)).toEqual([{ page: 4, note: 'second', at: 2 }]);
		// Toggling a page with a note removes the note too.
		expect(toggleMark(s, a, 4, 3)).toEqual([]);
	});

	it('limits note length and the number of files', () => {
		const s = setNote([], a, 1, 'x'.repeat(MAX_NOTE + 50), 1);
		expect(marksFor(s, a)[0]!.note).toHaveLength(MAX_NOTE);
		let many: MarkSet[] = [];
		for (let i = 0; i < MAX_MARKED_FILES + 5; i++) {
			many = toggleMark(many, { kind: 'path', path: `f${i}` }, 1, i);
		}
		expect(many).toHaveLength(MAX_MARKED_FILES);
		expect(marksFor(many, { kind: 'path', path: 'f0' })).toEqual([]);
	});

	it('removes one mark and filters marks outside the document', () => {
		let s = toggleMark([], a, 1, 1);
		s = toggleMark(s, a, 30, 2);
		s = removeMark(s, a, 1);
		expect(marksFor(s, a).map((m) => m.page)).toEqual([30]);
		expect(marksInRange(marksFor(s, a), 10)).toEqual([]);
	});
});

describe('normalizeMarkSets', () => {
	const live: FileRef = { kind: 'uri', uri: 'content://x/a.pdf', documentTopTreeUri: null };
	const stored = JSON.parse('{"documentTopTreeUri":null,"kind":"uri","uri":"content://x/a.pdf"}');

	it('finds marks of a file stored with its fields in another order', () => {
		const sets = normalizeMarkSets([{ file: stored, marks: [{ at: 1, note: '', page: 3 }] }]);
		expect(marksFor(sets, live)).toEqual([{ page: 3, note: '', at: 1 }]);
	});

	it('merges sets of the same file, the newest mark per page wins', () => {
		const sets = normalizeMarkSets([
			{ file: live, marks: [{ page: 3, note: 'new', at: 5 }] },
			{
				file: stored,
				marks: [
					{ page: 3, note: 'old', at: 1 },
					{ page: 8, note: '', at: 2 }
				]
			}
		]);
		expect(sets).toHaveLength(1);
		expect(sets[0]!.marks).toEqual([
			{ page: 3, note: 'new', at: 5 },
			{ page: 8, note: '', at: 2 }
		]);
	});

	it('drops unusable entries', () => {
		expect(normalizeMarkSets(null)).toEqual([]);
		expect(normalizeMarkSets([null, { file: { kind: 'x' }, marks: [] }, { file: a }])).toEqual([]);
		expect(normalizeMarkSets([{ file: a, marks: [{ page: 'x' }] }])).toEqual([]);
	});
});
