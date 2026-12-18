import { describe, expect, it } from 'vitest';
import type { PickedFile, PlannedPage } from '#lib/ipc/types.ts';
import {
	buildRequest,
	buildSize,
	defaultOutputName,
	defaultSize,
	move,
	nextRotation,
	sheetGeometry,
	sortFiles,
	withPdfExtension
} from './state.ts';

const file = (name: string, modified?: number) => ({
	picked: { file: { kind: 'path', path: name }, name, size: 1, modified } as PickedFile
});
const names = (l: { picked: PickedFile }[]) => l.map((f) => f.picked.name);

describe('sortFiles', () => {
	const files = [file('file10.pdf', 3), file('File2.pdf', 1), file('a.pdf'), file('file1.pdf', 2)];
	it('sorts by name, both ways, ignoring case', () => {
		expect(names(sortFiles(files, 'nameAsc'))).toEqual([
			'a.pdf',
			'file1.pdf',
			'file10.pdf',
			'File2.pdf'
		]);
		expect(names(sortFiles(files, 'nameDesc'))).toEqual([
			'File2.pdf',
			'file10.pdf',
			'file1.pdf',
			'a.pdf'
		]);
	});
	it('natural sort puts file2 before file10', () => {
		expect(names(sortFiles(files, 'natural'))).toEqual([
			'a.pdf',
			'file1.pdf',
			'File2.pdf',
			'file10.pdf'
		]);
	});
	it('date sort is oldest first, unknown dates last', () => {
		expect(names(sortFiles(files, 'modified'))).toEqual([
			'File2.pdf',
			'file1.pdf',
			'file10.pdf',
			'a.pdf'
		]);
	});
	it('does not change the input', () => {
		sortFiles(files, 'nameAsc');
		expect(names(files)[0]).toBe('file10.pdf');
	});
});

describe('move', () => {
	it('moves up, down and clamps', () => {
		expect(move([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
		expect(move([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3]);
		expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
		expect(move([1, 2, 3], 2, 9)).toEqual([1, 2, 3]);
		expect(move([1, 2, 3], 1, 9)).toEqual([1, 3, 2]);
	});
});

describe('request', () => {
	it('keep mode by default; uniform with custom size', () => {
		expect(buildSize(defaultSize())).toEqual({ mode: 'keep' });
		expect(
			buildSize({
				...defaultSize(),
				uniform: true,
				target: 'custom',
				customWidthMm: 100,
				customHeightMm: 150,
				marginMm: -3
			})
		).toEqual({
			mode: 'uniform',
			target: { kind: 'custom', widthMm: 100, heightMm: 150 },
			scaling: 'fit',
			autoRotate: true,
			orientation: 'majority',
			marginMm: 0
		});
	});
	it('carries per-file ranges and rotation', () => {
		const r = buildRequest([{ ...file('a.pdf'), ranges: '1-2', rotate: 90 }], defaultSize(), {
			blankAfterOdd: true,
			fileBookmarks: true,
			keepBookmarks: false
		});
		expect(r.files).toEqual([{ name: 'a.pdf', ranges: '1-2', rotate: 90 }]);
		expect(r.blankAfterOdd).toBe(true);
	});
	it('rotation cycles', () => {
		expect([nextRotation(0), nextRotation(90), nextRotation(270)]).toEqual([90, 180, 0]);
	});
	it('output names', () => {
		expect(defaultOutputName('Report.PDF')).toBe('Report_merged.pdf');
		expect(defaultOutputName(undefined)).toBe('merged.pdf');
		expect(withPdfExtension(' notes ')).toBe('notes.pdf');
		expect(withPdfExtension('x.pdf')).toBe('x.pdf');
		expect(withPdfExtension('')).toBe('merged.pdf');
	});
});

describe('sheetGeometry', () => {
	const base: PlannedPage = {
		file: 0,
		page: 1,
		width: 600,
		height: 800,
		placement: null,
		autoRotated: false,
		extraRotate: 0
	};
	it('keep mode fills the sheet, extra rotation only', () => {
		const g = sheetGeometry({ ...base, extraRotate: 90 }, 90, 100);
		expect(g.sheet).toEqual({ width: 75, height: 100 });
		expect(g.content).toEqual({ width: 100, height: 75, cx: 37.5, cy: 50, rotate: 90 });
	});
	it('placement box, y flipped, auto-rotation relative to the source /Rotate', () => {
		const g = sheetGeometry(
			{
				...base,
				placement: { x: 0, y: 200, width: 600, height: 400, rotation: 270, clip: null },
				autoRotated: true
			},
			0,
			80
		);
		// Box 600x400 at y=200..600 → top 20px, 60x40 px; content is turned 270°.
		expect(g.content).toEqual({ width: 40, height: 60, cx: 30, cy: 40, rotate: 270 });
	});
	it('fill clips to the margin box', () => {
		const g = sheetGeometry(
			{
				...base,
				placement: {
					x: -100,
					y: 10,
					width: 800,
					height: 780,
					rotation: 0,
					clip: [10, 10, 580, 780]
				}
			},
			0,
			800
		);
		expect(g.clip).toEqual({ left: 10, top: 10, width: 580, height: 780 });
		expect(g.content.cx).toBe(-100 + 400 - 10);
	});
});
