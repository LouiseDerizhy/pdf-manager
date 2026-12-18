// Pure helpers for the Splitter UI. No PDF logic: plans come from pdf-core (preview_split).
import type { PlannedOutput, SplitMode, SplitModeName } from '#lib/ipc/types.ts';

export interface ModeDef {
	value: SplitModeName;
	label: string;
	hint: string;
}

export const MODES: ModeDef[] = [
	{ value: 'ranges', label: 'Ranges', hint: 'One file per range.' },
	{ value: 'extract', label: 'Extract', hint: 'All chosen pages in one file.' },
	{ value: 'everyN', label: 'Every N pages', hint: 'Files of the same length.' },
	{ value: 'equalParts', label: 'Equal parts', hint: 'A set number of files.' },
	{ value: 'cutAfter', label: 'Cut after', hint: 'Cut after the pages you list.' },
	{ value: 'perPage', label: 'Each page', hint: 'One file per page.' },
	{ value: 'bookmarks', label: 'Bookmarks', hint: 'One file per chapter.' },
	{ value: 'list', label: 'Name list', hint: 'Each line: name | pages.' }
];

/** Everything the user can type for any mode; kept when switching modes. */
export interface ModeInputs {
	ranges: string;
	extract: string;
	everyN: number;
	equalParts: number;
	cutAfter: string;
	level: number;
}

export const defaultInputs = (): ModeInputs => ({
	ranges: '',
	extract: '',
	everyN: 1,
	equalParts: 2,
	cutAfter: '',
	level: 1
});

export function buildMode(name: SplitModeName, i: ModeInputs): SplitMode {
	switch (name) {
		case 'ranges':
			return { mode: 'ranges', ranges: i.ranges };
		case 'extract':
			return { mode: 'extract', ranges: i.extract };
		case 'everyN':
			return { mode: 'everyN', n: clampInt(i.everyN) };
		case 'equalParts':
			return { mode: 'equalParts', parts: clampInt(i.equalParts) };
		case 'cutAfter':
			return { mode: 'cutAfter', pages: i.cutAfter };
		case 'perPage':
			return { mode: 'perPage' };
		case 'bookmarks':
			return { mode: 'bookmarks', level: clampInt(i.level) || 1 };
		case 'list':
			return { mode: 'list' };
	}
}

function clampInt(v: unknown): number {
	const n = Math.floor(Number(v));
	return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : 0;
}

const SEP = /[|\t]/;

const stem = (fileName: string) => fileName.replace(/\.pdf$/i, '');

/**
 * Change the name of output `k` and return the updated textarea text.
 * Lines map to outputs in order (empty lines are skipped). A `| range` part is kept.
 * When there are fewer lines than `k + 1`, the missing lines are filled with the
 * names the outputs currently have, so the other outputs keep their names.
 */
export function setOutputName(
	text: string,
	outputs: Pick<PlannedOutput, 'fileName'>[],
	k: number,
	name: string
): string {
	const lines = text.split(/\r?\n/);
	const nonEmpty = lines.flatMap((l, i) => (l.trim() ? [i] : []));
	if (k < nonEmpty.length) {
		const i = nonEmpty[k]!;
		const line = lines[i]!;
		const m = SEP.exec(line);
		// Keep the separator itself (| or TAB) so the range stays a range.
		lines[i] = !m
			? name
			: m[0] === '\t'
				? name + line.slice(m.index)
				: `${name} ${line.slice(m.index)}`;
		return lines.join('\n');
	}
	const kept = text.replace(/\s+$/, '');
	const extra: string[] = [];
	for (let j = nonEmpty.length; j <= k; j++) {
		extra.push(j === k ? name : stem(outputs[j]?.fileName ?? ''));
	}
	return (kept ? kept + '\n' : '') + extra.join('\n');
}

/** Lines for "Copy list": one final file name per line. */
export const copyList = (outputs: Pick<PlannedOutput, 'fileName'>[]) =>
	outputs.map((o) => o.fileName).join('\n');

/** "1–3", "5", "1, 3, 5 …" for the table. */
export function pagesLabel(pages: number[]): string {
	if (pages.length === 0) return '';
	const contiguous = pages.every((p, i) => i === 0 || p === pages[i - 1]! + 1);
	if (contiguous) return pages.length === 1 ? `${pages[0]}` : `${pages[0]}–${pages.at(-1)}`;
	const shown = pages.slice(0, 6).join(', ');
	return pages.length > 6 ? `${shown} …` : shown;
}

/** Toggle a "cut after page p" marker in the cut list text (visual scissors). */
export function toggleCut(text: string, page: number, total: number): string {
	const set = new Set(
		text
			.split(/[,\n]/)
			.map((t) => Number(t.trim()))
			.filter((n) => Number.isInteger(n) && n > 0 && n < total)
	);
	if (set.has(page)) set.delete(page);
	else set.add(page);
	return [...set].sort((a, b) => a - b).join(', ');
}

/** Index of the output each page belongs to (first one wins), for the thumbnail strip. */
export function pageGroups(
	outputs: Pick<PlannedOutput, 'pages'>[],
	total: number
): (number | null)[] {
	const g: (number | null)[] = Array.from({ length: total }, () => null);
	outputs.forEach((o, i) => {
		for (const p of o.pages) if (g[p - 1] === null) g[p - 1] = i;
	});
	return g;
}
