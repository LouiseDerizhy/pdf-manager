// Compress: presets, option building and the words shown around the results.
import { t } from '#lib/i18n/index.svelte.ts';
import type {
	CompressAnalysis,
	CompressOptions,
	CompressReport,
	ImageOptions,
	Preset,
	SkippedImages,
	StripOptions
} from '#lib/ipc/types.ts';

/** Presets in the order the UI offers them (labels and summaries: i18n `compress.presets`). */
export const PRESETS: Preset[] = ['lossless', 'balanced', 'strong', 'custom'];

/** Image settings of each preset (mirrors pdf-core `Preset::images`). */
export function presetImages(p: Preset): ImageOptions | null {
	switch (p) {
		case 'lossless':
			return null;
		case 'balanced':
			return { targetDpi: 150, thresholdDpi: 150, quality: 75, grayscale: false };
		case 'strong':
			return { targetDpi: 100, thresholdDpi: 100, quality: 60, grayscale: false };
		case 'custom':
			return { targetDpi: 150, thresholdDpi: 225, quality: 75, grayscale: false };
	}
}

export interface CustomInputs {
	targetDpi: string;
	thresholdDpi: string;
	quality: string;
	grayscale: boolean;
}

export const defaultCustom = (): CustomInputs => ({
	targetDpi: '150',
	thresholdDpi: '225',
	quality: '75',
	grayscale: false
});

export const defaultStrip = (): StripOptions => ({
	metadata: false,
	thumbnails: false,
	attachments: false,
	javascript: false
});

/** Validate the custom fields; returns a message per bad field. */
export function customErrors(c: CustomInputs): Partial<Record<keyof CustomInputs, string>> {
	const errors: Partial<Record<keyof CustomInputs, string>> = {};
	const n = (s: string) => (s.trim() === '' ? NaN : Number(s));
	const target = n(c.targetDpi);
	const threshold = n(c.thresholdDpi);
	const quality = n(c.quality);
	if (!Number.isFinite(target) || target < 36 || target > 1200) {
		errors.targetDpi = t().compress.errTarget;
	}
	if (!Number.isFinite(threshold) || threshold > 2400) {
		errors.thresholdDpi = t().compress.errThreshold;
	} else if (Number.isFinite(target) && threshold < target) {
		errors.thresholdDpi = t().compress.errThresholdLow;
	}
	if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
		errors.quality = t().compress.errQuality;
	}
	return errors;
}

export function buildOptions(
	preset: Preset,
	custom: CustomInputs,
	strip: StripOptions
): CompressOptions | null {
	if (preset !== 'custom') return { images: presetImages(preset), strip };
	if (Object.keys(customErrors(custom)).length) return null;
	return {
		images: {
			targetDpi: Number(custom.targetDpi),
			thresholdDpi: Number(custom.thresholdDpi),
			quality: Number(custom.quality),
			grayscale: custom.grayscale
		},
		strip
	};
}

/** `report.pdf` → `report_compressed.pdf`. */
export function outputName(name: string, suffix = '_compressed'): string {
	const stem = name.replace(/\.pdf$/i, '');
	return `${stem}${suffix}.pdf`;
}

/** Saved share, rounded down to a whole percent (never shows "100%" for a non-empty file). */
export function savedPercent(before: number, after: number): number {
	if (before <= 0 || after >= before) return 0;
	return Math.min(99, Math.floor(((before - after) / before) * 100));
}

const SKIP_KEYS: (keyof SkippedImages)[] = [
	'cmyk',
	'jbig2',
	'jpx',
	'fax',
	'indexed',
	'masked',
	'tooLarge',
	'unsupported'
];

export function skippedTotal(s: SkippedImages): number {
	return SKIP_KEYS.reduce((n, k) => n + s[k], 0);
}

/** "2 CMYK images, 1 JBIG2 scan" */
export function skippedText(s: SkippedImages): string {
	const words = t().compress.skipped;
	return SKIP_KEYS.filter((k) => s[k] > 0)
		.map((k) => words[k](s[k]))
		.join(', ');
}

/** Images the settings would downsample (mirrors pdf-core: shown above the threshold). */
export function downsampleCount(a: CompressAnalysis, images: ImageOptions | null): number {
	if (!images) return 0;
	return a.eligibleDpi.filter((d) => d > images.thresholdDpi && d > images.targetDpi).length;
}

/** Honest expectation for one file under the chosen settings (SPEC 4). */
export function expectation(a: CompressAnalysis, options: CompressOptions): string[] {
	const m = t().compress.expect;
	const out: string[] = [];
	const toDownsample = downsampleCount(a, options.images);
	const share = a.byteLen ? a.imageBytes / a.byteLen : 0;
	const pct = Math.round(share * 100);
	if (!a.imageCount) {
		out.push(m.noImages);
	} else if (share < 0.2) {
		out.push(m.smallShare(pct));
	} else if (!options.images) {
		out.push(m.lossless(pct));
	} else if (toDownsample) {
		out.push(m.reduce(toDownsample, options.images.targetDpi, pct));
	} else if (a.eligible) {
		out.push(m.alreadyLow(options.images.thresholdDpi, a.maxDpi ? Math.round(a.maxDpi) : null));
	}
	if (skippedTotal(a.skipped) && options.images) out.push(m.skipped(skippedText(a.skipped)));
	if (a.encrypted) out.push(m.password);
	return out;
}

/** Notes for the results table. */
export function reportNotes(r: CompressReport): string[] {
	const m = t().compress.notes;
	const notes: string[] = [];
	if (r.keptOriginal) notes.push(m.kept);
	if (r.imagesDownsampled) notes.push(m.reduced(r.imagesDownsampled));
	const reencoded = r.imagesRecompressed - r.imagesDownsampled;
	if (reencoded > 0) notes.push(m.reencoded(reencoded));
	if (skippedTotal(r.skipped)) notes.push(m.unchanged(skippedText(r.skipped)));
	if (r.duplicatesMerged) notes.push(m.duplicates(r.duplicatesMerged));
	const removed = [
		r.removed.metadata && m.metadata,
		r.removed.thumbnails && m.thumbnails(r.removed.thumbnails),
		r.removed.attachments && m.attachments(r.removed.attachments),
		r.removed.javascript && m.scripts(r.removed.javascript)
	].filter(Boolean);
	if (removed.length) notes.push(m.removed(removed.join(', ')));
	if (!notes.length) notes.push(m.repacked);
	if (r.encrypted) notes.push(m.password);
	const [first, ...rest] = notes;
	// Sentence case for the first note only; the rest continue the sentence.
	return first ? [first[0]!.toUpperCase() + first.slice(1), ...rest] : [];
}

/** Totals over finished files: kept originals count with their own size. */
export function totals(reports: CompressReport[]): { before: number; after: number } {
	return reports.reduce((t, r) => ({ before: t.before + r.before, after: t.after + r.after }), {
		before: 0,
		after: 0
	});
}
