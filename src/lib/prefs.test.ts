import { describe, expect, it } from 'vitest';
import type { FileRef } from '#lib/ipc/types.ts';
import { normalizeRecent, withRecent, type RecentFile } from './prefs.svelte.ts';

const live: FileRef = { kind: 'uri', uri: 'content://x/a.pdf', documentTopTreeUri: null };
const stored = JSON.parse('{"documentTopTreeUri":null,"kind":"uri","uri":"content://x/a.pdf"}');
const entry = (file: FileRef, page: number): RecentFile => ({
	file,
	name: 'a.pdf',
	size: 10,
	openedAt: page,
	page,
	pageCount: 50
});

describe('recent files', () => {
	it('a file reopened after a restart replaces its stored entry', () => {
		// Before the fix this kept both, and after the next restart the Reader's keyed
		// recent list had two equal keys: Svelte threw and the Reader showed 500.
		const list = withRecent([entry(stored, 7)], entry(live, 9));
		expect(list).toHaveLength(1);
		expect(list[0]!.page).toBe(9);
	});

	it('cleans a settings file that already holds the same file twice', () => {
		const raw = JSON.parse(JSON.stringify([entry(live, 9), entry(stored, 7)]));
		const list = normalizeRecent(raw);
		expect(list).toHaveLength(1);
		expect(list[0]!.page).toBe(9);
	});

	it('drops unusable entries and fills missing numbers', () => {
		const list = normalizeRecent([
			null,
			{ name: 'no file' },
			{ file: { kind: 'path' } },
			{ file: { kind: 'path', path: '/b.pdf' }, name: 'b.pdf' }
		]);
		expect(list).toEqual([
			{
				file: { kind: 'path', path: '/b.pdf' },
				name: 'b.pdf',
				size: 0,
				openedAt: 0,
				page: 1,
				pageCount: 0
			}
		]);
		expect(normalizeRecent({})).toEqual([]);
		expect(normalizeRecent(null)).toEqual([]);
	});
});
