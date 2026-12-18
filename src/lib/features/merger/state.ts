// Pure helpers for the Merger UI. Plans come from pdf-core (preview_merge).
import type {
	MergeRequest,
	Orientation,
	PageSizeMode,
	PickedFile,
	PlannedPage,
	Scaling,
	TargetSize
} from '#lib/ipc/types.ts';

export type Rotation = 0 | 90 | 180 | 270;

export type SortKey = 'nameAsc' | 'nameDesc' | 'natural' | 'modified';

export const SORTS: { value: SortKey; label: string }[] = [
	{ value: 'nameAsc', label: 'Name A–Z' },
	{ value: 'nameDesc', label: 'Name Z–A' },
	{ value: 'natural', label: 'Numbers in order' },
	{ value: 'modified', label: 'Oldest first' }
];

const plain = new Intl.Collator(undefined, { sensitivity: 'base' });
const natural = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Sorted copy. Stable: equal keys keep their current order. */
export function sortFiles<T extends { picked: PickedFile }>(files: T[], key: SortKey): T[] {
	const by: Record<SortKey, (a: T, b: T) => number> = {
		nameAsc: (a, b) => plain.compare(a.picked.name, b.picked.name),
		nameDesc: (a, b) => plain.compare(b.picked.name, a.picked.name),
		natural: (a, b) => natural.compare(a.picked.name, b.picked.name),
		// Files without a known date go last.
		modified: (a, b) =>
			(a.picked.modified ?? Number.MAX_SAFE_INTEGER) -
			(b.picked.modified ?? Number.MAX_SAFE_INTEGER)
	};
	return [...files].sort(by[key]);
}

/** Copy of `list` with the item at `from` moved to index `to` (clamped). */
export function move<T>(list: T[], from: number, to: number): T[] {
	const target = Math.max(0, Math.min(list.length - 1, to));
	if (from === target || from < 0 || from >= list.length) return list;
	const copy = [...list];
	const [item] = copy.splice(from, 1);
	copy.splice(target, 0, item as T);
	return copy;
}

export const nextRotation = (r: Rotation): Rotation => ((r + 90) % 360) as Rotation;

export type TargetKind = TargetSize['kind'];

export const TARGETS: { value: TargetKind; label: string }[] = [
	{ value: 'a4', label: 'A4 (210 × 297 mm)' },
	{ value: 'letter', label: 'Letter (8.5 × 11 in)' },
	{ value: 'legal', label: 'Legal (8.5 × 14 in)' },
	{ value: 'a3', label: 'A3 (297 × 420 mm)' },
	{ value: 'a5', label: 'A5 (148 × 210 mm)' },
	{ value: 'firstPage', label: 'Same as the first page' },
	{ value: 'largest', label: 'Same as the largest page' },
	{ value: 'custom', label: 'Custom size' }
];

export interface SizeInputs {
	uniform: boolean;
	target: TargetKind;
	customWidthMm: number;
	customHeightMm: number;
	scaling: Scaling;
	autoRotate: boolean;
	orientation: Orientation;
	marginMm: number;
}

export const defaultSize = (): SizeInputs => ({
	uniform: false,
	target: 'a4',
	customWidthMm: 210,
	customHeightMm: 297,
	scaling: 'fit',
	autoRotate: true,
	orientation: 'majority',
	marginMm: 0
});

const num = (v: unknown) => {
	const n = Number(v);
	return Number.isFinite(n) ? n : 0;
};

export function buildSize(s: SizeInputs): PageSizeMode {
	if (!s.uniform) return { mode: 'keep' };
	const target: TargetSize =
		s.target === 'custom'
			? { kind: 'custom', widthMm: num(s.customWidthMm), heightMm: num(s.customHeightMm) }
			: { kind: s.target };
	return {
		mode: 'uniform',
		target,
		scaling: s.scaling,
		autoRotate: s.autoRotate,
		orientation: s.orientation,
		marginMm: Math.max(0, num(s.marginMm))
	};
}

export interface FileInputs {
	picked: PickedFile;
	ranges: string;
	rotate: Rotation;
}

export function buildRequest(
	files: FileInputs[],
	size: SizeInputs,
	opts: { blankAfterOdd: boolean; fileBookmarks: boolean; keepBookmarks: boolean }
): MergeRequest {
	return {
		files: files.map((f) => ({ name: f.picked.name, ranges: f.ranges, rotate: f.rotate })),
		size: buildSize(size),
		...opts
	};
}

/** "report_merged.pdf" from the first file, or "merged.pdf". */
export function defaultOutputName(first: string | undefined): string {
	const stem = first?.replace(/\.pdf$/i, '').trim();
	return stem ? `${stem}_merged.pdf` : 'merged.pdf';
}

/** Make sure the name ends in .pdf (the Rust side sanitizes the rest). */
export function withPdfExtension(name: string): string {
	const t = name.trim();
	return /\.pdf$/i.test(t) ? t : `${t || 'merged'}.pdf`;
}

/**
 * Geometry of one output page in the preview sheet, in CSS pixels.
 * `sheet` is the page; `clip` the area content is visible in; `content` the
 * unrotated source thumbnail (size, centre) and the CSS rotation to apply to it.
 */
export interface SheetGeometry {
	sheet: { width: number; height: number };
	clip: { left: number; top: number; width: number; height: number };
	content: { width: number; height: number; cx: number; cy: number; rotate: number };
}

/**
 * `sourceRotate` is the page's own /Rotate: the thumbnail already shows it, so only
 * the extra turn (file rotation, auto-rotate) is applied with CSS.
 */
export function sheetGeometry(p: PlannedPage, sourceRotate: number, height: number): SheetGeometry {
	const k = height / p.height;
	const sheet = { width: p.width * k, height };
	const pl = p.placement;
	const box = pl
		? { x: pl.x, y: pl.y, w: pl.width, h: pl.height }
		: { x: 0, y: 0, w: p.width, h: p.height };
	const clipRect = pl?.clip ?? [0, 0, p.width, p.height];
	const clip = {
		left: clipRect[0] * k,
		top: (p.height - clipRect[1] - clipRect[3]) * k,
		width: clipRect[2] * k,
		height: clipRect[3] * k
	};
	const total = pl ? pl.rotation : (sourceRotate + p.extraRotate) % 360;
	const rotate = (((total - sourceRotate) % 360) + 360) % 360;
	const turned = rotate % 180 === 90;
	const [bw, bh] = [box.w * k, box.h * k];
	return {
		sheet,
		clip,
		content: {
			width: turned ? bh : bw,
			height: turned ? bw : bh,
			// Centre relative to the clip area.
			cx: box.x * k + bw / 2 - clip.left,
			cy: (p.height - box.y - box.h) * k + bh / 2 - clip.top,
			rotate
		}
	};
}
