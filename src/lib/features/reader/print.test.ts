import { describe, expect, it } from 'vitest';
import { MAX_PRINT_PIXELS, printCss, printPlan, printScale } from './print.ts';

const A4 = { width: 595, height: 842 };
const A4L = { width: 842, height: 595 };

describe('print plan', () => {
	it('prints on the first page size', () => {
		expect(printPlan([A4, A4]).sheet).toEqual(A4);
		expect(printPlan([A4L]).sheet).toEqual(A4L);
	});

	it('turns pages whose orientation differs from the sheet', () => {
		expect(printPlan([A4, A4L, A4]).turn).toEqual([false, true, false]);
		expect(printPlan([A4L, A4, A4L]).turn).toEqual([false, true, false]);
	});

	it('never turns square pages or onto a square sheet', () => {
		const sq = { width: 600, height: 600 };
		expect(printPlan([A4, sq]).turn).toEqual([false, false]);
		expect(printPlan([sq, A4, A4L]).turn).toEqual([false, false, false]);
	});

	it('copes with an empty list', () => {
		expect(printPlan([]).turn).toEqual([]);
	});
});

describe('print scale', () => {
	it('renders at 150 dpi', () => {
		expect(printScale(A4)).toBeCloseTo(150 / 72);
	});

	it('stays under the pixel ceiling for huge pages', () => {
		const poster = { width: 14400, height: 14400 };
		const s = printScale(poster);
		expect(poster.width * s * poster.height * s).toBeLessThanOrEqual(MAX_PRINT_PIXELS * 1.0001);
	});
});

describe('print css', () => {
	it('sizes the paper in points and hides the app on paper only', () => {
		const css = printCss(A4);
		expect(css).toContain('@page { size: 595pt 842pt; margin: 0; }');
		expect(css).toMatch(
			/@media print[\s\S]*body > :not\(\.print-sheets\) \{ display: none !important; \}/
		);
	});
});
