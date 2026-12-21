// Identity of a file reference. FileRefs come from Rust (fields in struct order) and
// from the prefs store, which round-trips them through serde_json maps that sort the
// keys. `JSON.stringify` of the same file therefore differs between the two, so every
// comparison and key goes through `fileKey`, which does not depend on field order.
import type { FileRef } from './types.ts';

/** Stable key for a file reference: equal for the same file, whatever the field order. */
export function fileKey(f: FileRef): string {
	switch (f.kind) {
		case 'path':
			return JSON.stringify(['path', f.path]);
		case 'uri':
			return JSON.stringify(['uri', f.uri, f.documentTopTreeUri ?? null]);
		case 'memory':
			return JSON.stringify(['memory', f.id]);
		case 'appDocuments':
			return JSON.stringify(['appDocuments']);
		default:
			// Unknown shape (written by another version): still a stable key.
			return JSON.stringify(Object.entries(f as object).sort(([a], [b]) => (a < b ? -1 : 1)));
	}
}

export const sameFile = (a: FileRef, b: FileRef) => fileKey(a) === fileKey(b);

/** Whether a stored value looks like a FileRef this version can use. */
export function isFileRef(v: unknown): v is FileRef {
	if (!v || typeof v !== 'object') return false;
	const f = v as Record<string, unknown>;
	switch (f.kind) {
		case 'path':
			return typeof f.path === 'string';
		case 'uri':
			return (
				typeof f.uri === 'string' &&
				(f.documentTopTreeUri == null || typeof f.documentTopTreeUri === 'string')
			);
		case 'memory':
			return typeof f.id === 'string';
		case 'appDocuments':
			return true;
		default:
			return false;
	}
}
