import { describe, expect, it } from 'vitest';
import { dirLabel } from './FileGateway.ts';
import { errorMessage } from '../ipc/errors.ts';

describe('dirLabel', () => {
	it('shows desktop paths in full', () => {
		expect(dirLabel({ kind: 'path', path: 'C:\\Docs\\out' })).toBe('C:\\Docs\\out');
	});
	it('shows the last segment of an Android tree URI', () => {
		const uri = 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2FPDFs';
		expect(dirLabel({ kind: 'uri', uri, documentTopTreeUri: null })).toBe('PDFs');
	});
	it('handles no folder', () => {
		expect(dirLabel(null)).toBe('Not chosen');
		expect(dirLabel({ kind: 'appDocuments' })).toBe('Documents/PDF Manager');
	});
});

describe('errorMessage', () => {
	it('maps structured PDF errors', () => {
		expect(errorMessage({ kind: 'passwordRequired' })).toMatch(/password-protected/);
		expect(
			errorMessage({
				kind: 'range',
				error: { kind: 'outOfBounds', page: 52, total: 50 },
				token: '52',
				start: 0,
				end: 2
			})
		).toBe('Page 52 is past the end: this PDF has 50 pages.');
	});
	it('passes I/O messages through', () => {
		expect(errorMessage({ message: 'Could not write "x": the disk is full.' })).toBe(
			'Could not write "x": the disk is full.'
		);
	});
	it('never returns an empty string', () => {
		expect(errorMessage(undefined)).toBeTruthy();
		expect(errorMessage(42)).toBeTruthy();
	});
});

describe('recent files', async () => {
	const { withRecent, MAX_RECENT } = await import('../prefs.svelte.ts');
	const entry = (path: string, openedAt = 0) => ({
		file: { kind: 'path' as const, path },
		name: path,
		size: 1,
		openedAt,
		page: 1,
		pageCount: 1
	});
	it('puts the latest first without duplicates', () => {
		const list = withRecent([entry('a'), entry('b')], entry('b', 5));
		expect(list.map((r) => r.name)).toEqual(['b', 'a']);
		expect(list[0]?.openedAt).toBe(5);
	});
	it('is capped', () => {
		let list: ReturnType<typeof withRecent> = [];
		for (let i = 0; i < MAX_RECENT + 5; i++) list = withRecent(list, entry(String(i)));
		expect(list.length).toBe(MAX_RECENT);
		expect(list[0]?.name).toBe(String(MAX_RECENT + 4));
	});
});
