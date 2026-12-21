import { describe, expect, it } from 'vitest';
import { fileKey, isFileRef, sameFile } from './fileref.ts';
import type { FileRef } from './types.ts';

// What Rust sends (struct field order) and what the prefs store gives back after a
// restart (serde_json sorts object keys).
const live: FileRef = {
	kind: 'uri',
	uri: 'content://com.android.externalstorage.documents/document/primary%3ADownload%2Fa.pdf',
	documentTopTreeUri: null
};
const stored = JSON.parse(
	'{"documentTopTreeUri":null,"kind":"uri","uri":"content://com.android.externalstorage.documents/document/primary%3ADownload%2Fa.pdf"}'
) as FileRef;

describe('fileKey', () => {
	it('does not depend on field order', () => {
		expect(JSON.stringify(live)).not.toBe(JSON.stringify(stored));
		expect(fileKey(live)).toBe(fileKey(stored));
		expect(sameFile(live, stored)).toBe(true);
	});

	it('tells different files apart', () => {
		expect(sameFile(live, { ...live, uri: live.uri + 'x' })).toBe(false);
		expect(sameFile(live, { ...live, documentTopTreeUri: 'content://tree' })).toBe(false);
		expect(sameFile({ kind: 'path', path: '/a.pdf' }, { kind: 'memory', id: '/a.pdf' })).toBe(
			false
		);
	});

	it('treats a missing documentTopTreeUri like null', () => {
		const old = { kind: 'uri', uri: live.uri } as unknown as FileRef;
		expect(sameFile(old, live)).toBe(true);
	});
});

describe('isFileRef', () => {
	it('accepts the known shapes and rejects the rest', () => {
		expect(isFileRef(live)).toBe(true);
		expect(isFileRef({ kind: 'path', path: '/a.pdf' })).toBe(true);
		expect(isFileRef(null)).toBe(false);
		expect(isFileRef({ kind: 'path' })).toBe(false);
		expect(isFileRef({ kind: 'uri', uri: 1 })).toBe(false);
		expect(isFileRef({ kind: 'other' })).toBe(false);
	});
});
