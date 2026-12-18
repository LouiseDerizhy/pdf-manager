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
