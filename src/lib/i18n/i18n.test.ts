import { afterEach, describe, expect, it } from 'vitest';
import { errorMessage } from '#lib/ipc/errors.ts';
import { formatBytes } from '#lib/features/splitter/state.ts';
import { readingPosition } from '#lib/features/reader/state.ts';
import { reportNotes } from '#lib/features/compress/state.ts';
import type { CompressReport } from '#lib/ipc/types.ts';
import { en } from './en.ts';
import { id } from './id.ts';
import { i18n, systemLocale, t } from './index.svelte.ts';

/** Every key path with the kind of value (and parameter count for functions). */
function shape(o: unknown, prefix = ''): string[] {
	if (typeof o === 'function') return [`${prefix}()${o.length}`];
	if (o && typeof o === 'object')
		return Object.keys(o)
			.sort()
			.flatMap((k) => shape((o as Record<string, unknown>)[k], `${prefix}.${k}`));
	return [`${prefix}:${typeof o}`];
}

describe('i18n', () => {
	afterEach(() => i18n.set('en'));

	it('has every English text in Indonesian, with the same parameters', () => {
		expect(shape(id)).toEqual(shape(en));
	});

	it('has no empty texts', () => {
		const empty = (o: unknown, path: string): string[] =>
			typeof o === 'string'
				? o.trim()
					? []
					: [path]
				: o && typeof o === 'object'
					? Object.entries(o).flatMap(([k, v]) => empty(v, `${path}.${k}`))
					: [];
		expect(empty(id, 'id')).toEqual([]);
		expect(empty(en, 'en')).toEqual([]);
	});

	it('picks Indonesian for id and the legacy in code, English otherwise', () => {
		expect(systemLocale(['id-ID', 'en-US'])).toBe('id');
		expect(systemLocale(['in'])).toBe('id');
		expect(systemLocale(['en-GB', 'id'])).toBe('en');
		expect(systemLocale(['de-DE', 'id-ID'])).toBe('id');
		expect(systemLocale(['fr-FR'])).toBe('en');
		expect(systemLocale([])).toBe('en');
	});

	it('switches every helper to the chosen language', () => {
		i18n.set('id');
		expect(i18n.locale).toBe('id');
		expect(t().common.nav.split).toBe('Pisah');
		expect(errorMessage({ kind: 'wrongPassword' })).toBe('Kata sandi salah.');
		expect(errorMessage({ kind: 'invalidPlan', issue: { code: 'partsTooMany', total: 3 } })).toBe(
			'PDF ini punya 3 halaman, jadi paling banyak bisa dipisah menjadi 3 file.'
		);
		expect(readingPosition(2, 10)).toBe('Halaman 2 dari 10');
		// Indonesian decimal comma.
		expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
		const r = { encrypted: true, keptOriginal: true } as unknown as CompressReport;
		expect(
			reportNotes({
				...r,
				before: 1,
				after: 1,
				imagesFound: 0,
				imagesDownsampled: 0,
				imagesRecompressed: 0,
				duplicatesMerged: 0,
				unusedRemoved: 0,
				skipped: {
					cmyk: 0,
					jbig2: 0,
					jpx: 0,
					fax: 0,
					indexed: 0,
					masked: 0,
					tooLarge: 0,
					unsupported: 0
				},
				removed: { metadata: false, thumbnails: 0, attachments: 0, javascript: 0 }
			})
		).toEqual([
			'Sudah optimal, tidak ada file baru (file asli tidak berubah)',
			'kata sandi dipertahankan'
		]);
		i18n.set('en');
		expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
		expect(errorMessage({ kind: 'wrongPassword' })).toBe('The password is incorrect.');
	});

	it('words file-system errors from their code and reason', () => {
		expect(
			errorMessage({
				code: 'write',
				reason: 'permissionDenied',
				path: 'C:\\out\\a.pdf',
				message: 'Could not write …'
			})
		).toBe(
			'Could not save “C:\\out\\a.pdf”: permission was denied. Choose another folder or check its permissions.'
		);
		expect(
			errorMessage({ code: 'read', reason: 'other', detail: 'device busy', message: 'x' })
		).toBe('Could not read: device busy');
		expect(errorMessage({ code: 'notOpen', reason: 'other', message: 'x' })).toBe(
			'This file is no longer open. Open it again.'
		);
	});
});
