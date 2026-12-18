import { describe, expect, it } from 'vitest';
import type { BookLayoutPlan } from '#lib/ipc/types.ts';
import { bookFileName, planNotes } from './save.ts';

const plan = (p: Partial<BookLayoutPlan> = {}): BookLayoutPlan => ({
	pageLayout: null,
	pageMode: null,
	hasOutlines: false,
	already: false,
	incremental: true,
	encrypted: false,
	pageCount: 10,
	...p
});

describe('save as book view', () => {
	it('names the copy after the original', () => {
		expect(bookFileName('Report.pdf')).toBe('Report_book.pdf');
		expect(bookFileName('scan.PDF')).toBe('scan_book.pdf');
		expect(bookFileName('notes')).toBe('notes_book.pdf');
		expect(bookFileName('.pdf')).toBe('document_book.pdf');
	});

	it('explains a plain change', () => {
		const notes = planNotes(plan());
		expect(notes[0]).toMatch(/two pages at a time, with the cover on its own/);
		expect(notes).toContain('The original stays as it is.');
		expect(notes.some((n) => /bookmarks/.test(n))).toBe(false);
		expect(notes.some((n) => /password/.test(n))).toBe(false);
	});

	it('mentions the current layout, bookmarks, password and a rebuilt index', () => {
		const notes = planNotes(
			plan({ pageLayout: 'OneColumn', hasOutlines: true, encrypted: true, incremental: false })
		);
		expect(notes).toContain('Right now it opens as continuous pages.');
		expect(notes).toContain('The bookmarks panel opens with it.');
		expect(notes).toContain('The copy keeps the same password.');
		expect(notes.some((n) => /damaged index/.test(n))).toBe(true);
	});

	it('says so when nothing would change', () => {
		const notes = planNotes(plan({ already: true, pageLayout: 'TwoPageRight' }));
		expect(notes[0]).toMatch(/already opens as a book/);
		expect(notes).toHaveLength(2);
	});
});
