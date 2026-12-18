import { describe, expect, it } from 'vitest';
import type { CompressAnalysis, CompressReport, SkippedImages } from '#lib/ipc/types.ts';
import {
	buildOptions,
	downsampleCount,
	customErrors,
	defaultCustom,
	defaultStrip,
	expectation,
	outputName,
	presetImages,
	reportNotes,
	savedPercent,
	skippedText,
	totals
} from './state.ts';

const noSkips = (): SkippedImages => ({
	cmyk: 0,
	jbig2: 0,
	jpx: 0,
	fax: 0,
	indexed: 0,
	masked: 0,
	tooLarge: 0,
	unsupported: 0
});

const analysis = (over: Partial<CompressAnalysis> = {}): CompressAnalysis => ({
	byteLen: 1000,
	pageCount: 1,
	imageCount: 2,
	imageBytes: 900,
	toDownsample: 2,
	eligible: 2,
	eligibleDpi: [300, 300],
	skipped: noSkips(),
	maxDpi: 300,
	hasMetadata: false,
	hasThumbnails: false,
	hasAttachments: false,
	hasJavascript: false,
	encrypted: false,
	...over
});

const report = (over: Partial<CompressReport> = {}): CompressReport => ({
	before: 1000,
	after: 400,
	keptOriginal: false,
	imagesFound: 0,
	imagesDownsampled: 0,
	imagesRecompressed: 0,
	skipped: noSkips(),
	duplicatesMerged: 0,
	unusedRemoved: 0,
	removed: { metadata: false, thumbnails: 0, attachments: 0, javascript: 0 },
	encrypted: false,
	...over
});

describe('compress options', () => {
	it('builds preset and custom options', () => {
		expect(buildOptions('lossless', defaultCustom(), defaultStrip())).toEqual({
			images: null,
			strip: defaultStrip()
		});
		expect(buildOptions('strong', defaultCustom(), defaultStrip())?.images).toEqual(
			presetImages('strong')
		);
		const c = { ...defaultCustom(), targetDpi: '200', thresholdDpi: '300', grayscale: true };
		expect(buildOptions('custom', c, defaultStrip())?.images).toEqual({
			targetDpi: 200,
			thresholdDpi: 300,
			quality: 75,
			grayscale: true
		});
	});

	it('rejects bad custom values', () => {
		expect(customErrors(defaultCustom())).toEqual({});
		const e = customErrors({
			targetDpi: '20',
			thresholdDpi: '10',
			quality: '7.5',
			grayscale: false
		});
		expect(Object.keys(e).sort()).toEqual(['quality', 'targetDpi', 'thresholdDpi']);
		expect(customErrors({ ...defaultCustom(), thresholdDpi: '100' }).thresholdDpi).toMatch(
			/at least/
		);
		expect(customErrors({ ...defaultCustom(), quality: '' }).quality).toBeTruthy();
		expect(buildOptions('custom', { ...defaultCustom(), quality: '0' }, defaultStrip())).toBeNull();
	});

	it('names outputs and percentages', () => {
		expect(outputName('Report.PDF')).toBe('Report_compressed.pdf');
		expect(outputName('scan')).toBe('scan_compressed.pdf');
		expect(savedPercent(1000, 400)).toBe(60);
		expect(savedPercent(1000, 1)).toBe(99);
		expect(savedPercent(1000, 1000)).toBe(0);
		expect(savedPercent(0, 0)).toBe(0);
	});
});

describe('compress wording', () => {
	const balanced = buildOptions('balanced', defaultCustom(), defaultStrip())!;
	const lossless = buildOptions('lossless', defaultCustom(), defaultStrip())!;

	it('sets honest expectations', () => {
		expect(expectation(analysis({ imageCount: 0, imageBytes: 0 }), balanced)[0]).toMatch(
			/No images/
		);
		expect(expectation(analysis({ imageBytes: 100 }), balanced)[0]).toMatch(/only 10%/);
		expect(expectation(analysis(), lossless)[0]).toMatch(/Lossless keeps them/);
		expect(expectation(analysis(), balanced)[0]).toMatch(/2 images will be reduced to 150 DPI/);
		expect(expectation(analysis({ eligibleDpi: [120, 90], maxDpi: 120 }), balanced)[0]).toMatch(
			/already at or below 150 DPI \(highest 120 DPI\)/
		);
		const skipped = { ...noSkips(), cmyk: 2, jbig2: 1 };
		expect(expectation(analysis({ skipped }), balanced)).toContain(
			'Left unchanged because they cannot be re-encoded safely: 2 CMYK or spot-colour images, 1 JBIG2 scan.'
		);
		expect(expectation(analysis({ encrypted: true }), balanced)).toContain(
			'The result keeps the same password.'
		);
	});

	it('recounts downsampling for other settings', () => {
		const a = analysis({ eligibleDpi: [100, 160, 240, 400] });
		expect(downsampleCount(a, presetImages('balanced'))).toBe(3);
		expect(downsampleCount(a, presetImages('strong'))).toBe(3);
		expect(downsampleCount(a, presetImages('custom'))).toBe(2);
		expect(downsampleCount(a, null)).toBe(0);
	});

	it('describes results', () => {
		expect(reportNotes(report({ keptOriginal: true, after: 1000, encrypted: true }))).toEqual([
			'Already optimal, no new file (original unchanged)',
			'password kept'
		]);
		expect(reportNotes(report())).toEqual(['Repacked without changing content']);
		expect(
			reportNotes(
				report({
					imagesDownsampled: 2,
					imagesRecompressed: 3,
					duplicatesMerged: 1,
					removed: { metadata: true, thumbnails: 0, attachments: 2, javascript: 1 },
					encrypted: true
				})
			)
		).toEqual([
			'2 images reduced',
			'1 image re-encoded',
			'1 duplicate merged',
			'removed metadata, 2 attachments, 1 script',
			'password kept'
		]);
		expect(skippedText({ ...noSkips(), masked: 1 })).toBe('1 masked image');
		expect(totals([report(), report({ before: 500, after: 500, keptOriginal: true })])).toEqual({
			before: 1500,
			after: 900
		});
	});
});
