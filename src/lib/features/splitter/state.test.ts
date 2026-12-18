import { describe, expect, it } from 'vitest';
import {
	buildMode,
	defaultInputs,
	pageGroups,
	pagesLabel,
	setOutputName,
	toggleCut
} from './state.ts';

const outs = (...names: string[]) => names.map((fileName) => ({ fileName }));

describe('buildMode', () => {
	it('maps inputs to the request shape pdf-core expects', () => {
		const i = { ...defaultInputs(), ranges: '1-3', everyN: 4 };
		expect(buildMode('ranges', i)).toEqual({ mode: 'ranges', ranges: '1-3' });
		expect(buildMode('everyN', i)).toEqual({ mode: 'everyN', n: 4 });
		expect(buildMode('perPage', i)).toEqual({ mode: 'perPage' });
	});
	it('turns empty or invalid numbers into 0 so the core reports a clear error', () => {
		const i = { ...defaultInputs(), everyN: NaN, equalParts: -2 };
		expect(buildMode('everyN', i)).toEqual({ mode: 'everyN', n: 0 });
		expect(buildMode('equalParts', i)).toEqual({ mode: 'equalParts', parts: 0 });
		expect(buildMode('bookmarks', { ...i, level: 0 })).toEqual({ mode: 'bookmarks', level: 1 });
	});
});

describe('setOutputName', () => {
	it('replaces the name on the matching non-empty line', () => {
		expect(setOutputName('A\n\nB\nC', outs('A.pdf', 'B.pdf', 'C.pdf'), 1, 'Bee')).toBe(
			'A\n\nBee\nC'
		);
	});
	it('keeps the range part of a list line', () => {
		expect(setOutputName('A | 1-3\nB\t4-9', outs('A.pdf', 'B.pdf'), 1, 'Body')).toBe(
			'A | 1-3\nBody\t4-9'
		);
		expect(setOutputName('A | 1-3', outs('A.pdf'), 0, 'Intro')).toBe('Intro | 1-3');
	});
	it('fills missing lines with the current names', () => {
		expect(
			setOutputName('', outs('doc_part01.pdf', 'doc_part02.pdf', 'doc_part03.pdf'), 2, 'End')
		).toBe('doc_part01\ndoc_part02\nEnd');
		expect(setOutputName('First\n', outs('First.pdf', 'doc_part02.pdf'), 1, 'Second')).toBe(
			'First\nSecond'
		);
	});
});

describe('pagesLabel', () => {
	it('shows contiguous ranges compactly', () => {
		expect(pagesLabel([3])).toBe('3');
		expect(pagesLabel([1, 2, 3])).toBe('1–3');
		expect(pagesLabel([1, 3, 5])).toBe('1, 3, 5');
		expect(pagesLabel([1, 3, 5, 7, 9, 11, 13])).toBe('1, 3, 5, 7, 9, 11 …');
		expect(pagesLabel([5, 4])).toBe('5, 4');
	});
});

describe('toggleCut', () => {
	it('adds and removes cut points, sorted, ignoring the last page', () => {
		expect(toggleCut('', 3, 10)).toBe('3');
		expect(toggleCut('7, 3', 5, 10)).toBe('3, 5, 7');
		expect(toggleCut('3, 5, 7', 5, 10)).toBe('3, 7');
		expect(toggleCut('x, 10, 2', 4, 10)).toBe('2, 4');
	});
});

describe('pageGroups', () => {
	it('assigns each page to its first output', () => {
		expect(pageGroups([{ pages: [1, 2] }, { pages: [4] }], 5)).toEqual([0, 0, null, 1, null]);
	});
});
