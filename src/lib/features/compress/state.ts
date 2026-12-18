// Compress: presets, option building and the words shown around the results.
import type {
	CompressAnalysis,
	CompressOptions,
	CompressReport,
	ImageOptions,
	Preset,
	SkippedImages,
	StripOptions
} from '#lib/ipc/types.ts';

export const PRESETS: { value: Preset; label: string; summary: string }[] = [
	{
		value: 'lossless',
		label: 'Lossless',
		summary: 'Repacks the file without touching what you see. Usually saves only a little.'
	},
	{
		value: 'balanced',
		label: 'Balanced',
		summary: 'Images above 150 DPI are reduced to 150 DPI, JPEG quality 75. Good for screens.'
	},
	{
		value: 'strong',
		label: 'Strong',
		summary: 'Images reduced to 100 DPI, JPEG quality 60. Smallest files; photos look softer.'
	},
	{
		value: 'custom',
		label: 'Custom',
		summary: 'Choose the resolution, quality and colour yourself.'
	}
];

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
		errors.targetDpi = 'Use 36 to 1200 DPI.';
	}
	if (!Number.isFinite(threshold) || threshold > 2400) {
		errors.thresholdDpi = 'Use a number up to 2400 DPI.';
	} else if (Number.isFinite(target) && threshold < target) {
		errors.thresholdDpi = 'Must be at least the target resolution.';
	}
	if (!Number.isInteger(quality) || quality < 1 || quality > 100) {
		errors.quality = 'Use a whole number from 1 to 100.';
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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const SKIP_WORDS: [keyof SkippedImages, string, string][] = [
	['cmyk', 'CMYK or spot-colour image', 'CMYK or spot-colour images'],
	['jbig2', 'JBIG2 scan', 'JBIG2 scans'],
	['jpx', 'JPEG 2000 image', 'JPEG 2000 images'],
	['fax', 'fax-encoded scan', 'fax-encoded scans'],
	['indexed', 'indexed-colour image', 'indexed-colour images'],
	['masked', 'masked image', 'masked images'],
	['tooLarge', 'very large image', 'very large images'],
	['unsupported', 'image in another format', 'images in other formats']
];

export function skippedTotal(s: SkippedImages): number {
	return SKIP_WORDS.reduce((n, [k]) => n + s[k], 0);
}

/** "2 CMYK images, 1 JBIG2 scan" */
export function skippedText(s: SkippedImages): string {
	return SKIP_WORDS.filter(([k]) => s[k] > 0)
		.map(([k, one, many]) => plural(s[k], one, many))
		.join(', ');
}

/** Images the settings would downsample (mirrors pdf-core: shown above the threshold). */
export function downsampleCount(a: CompressAnalysis, images: ImageOptions | null): number {
	if (!images) return 0;
	return a.eligibleDpi.filter((d) => d > images.thresholdDpi && d > images.targetDpi).length;
}

/** Honest expectation for one file under the chosen settings (SPEC 4). */
export function expectation(a: CompressAnalysis, options: CompressOptions): string[] {
	const out: string[] = [];
	const toDownsample = downsampleCount(a, options.images);
	const share = a.byteLen ? a.imageBytes / a.byteLen : 0;
	if (!a.imageCount) {
		out.push('No images: only lossless repacking applies, so expect a small saving.');
	} else if (share < 0.2) {
		out.push(
			`Images are only ${Math.round(share * 100)}% of this file. Text and drawings make up the rest, so expect a small saving.`
		);
	} else if (!options.images) {
		out.push(
			`Images are ${Math.round(share * 100)}% of this file. Lossless keeps them as they are; Balanced or Strong would reduce them.`
		);
	} else if (toDownsample) {
		out.push(
			`${plural(toDownsample, 'image', 'images')} will be reduced to ${options.images.targetDpi} DPI (images are ${Math.round(share * 100)}% of the file).`
		);
	} else if (a.eligible) {
		const dpi = a.maxDpi ? ` (highest ${Math.round(a.maxDpi)} DPI)` : '';
		out.push(
			`Images are already at or below ${options.images.thresholdDpi} DPI${dpi}. They are only re-encoded where that is clearly smaller.`
		);
	}
	const skipped = skippedTotal(a.skipped);
	if (skipped && options.images) {
		out.push(`Left unchanged because they cannot be re-encoded safely: ${skippedText(a.skipped)}.`);
	}
	if (a.encrypted) out.push('The result keeps the same password.');
	return out;
}

/** Notes for the results table. */
export function reportNotes(r: CompressReport): string[] {
	const notes: string[] = [];
	if (r.keptOriginal) notes.push('already optimal, no new file (original unchanged)');
	if (r.imagesDownsampled) notes.push(`${plural(r.imagesDownsampled, 'image', 'images')} reduced`);
	const reencoded = r.imagesRecompressed - r.imagesDownsampled;
	if (reencoded > 0) notes.push(`${plural(reencoded, 'image', 'images')} re-encoded`);
	if (skippedTotal(r.skipped)) notes.push(`unchanged: ${skippedText(r.skipped)}`);
	if (r.duplicatesMerged)
		notes.push(`${plural(r.duplicatesMerged, 'duplicate', 'duplicates')} merged`);
	const removed = [
		r.removed.metadata && 'metadata',
		r.removed.thumbnails && plural(r.removed.thumbnails, 'thumbnail', 'thumbnails'),
		r.removed.attachments && plural(r.removed.attachments, 'attachment', 'attachments'),
		r.removed.javascript && plural(r.removed.javascript, 'script', 'scripts')
	].filter(Boolean);
	if (removed.length) notes.push(`removed ${removed.join(', ')}`);
	if (!notes.length) notes.push('repacked without changing content');
	if (r.encrypted) notes.push('password kept');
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
