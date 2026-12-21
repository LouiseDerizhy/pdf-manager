import { describe, expect, it } from 'vitest';
import { FIT_PADDING, MAX_SCALE, MIN_SCALE, fitScale, isFitKind } from './fit.ts';

// A4 at scale 1 in CSS px (595 x 842 pt, 96 / 72).
const A4 = { width: 793.7, height: 1122.5 };
const wide = { width: 2184, height: 900 };

describe('fitScale', () => {
	it('fills a wide reading area: no 125 % ceiling', () => {
		const s = fitScale('auto', { area: wide, widest: A4.width, first: A4, across: 1 })!;
		expect(s).toBeGreaterThan(2.5);
		expect(A4.width * s + FIT_PADDING).toBeCloseTo(wide.width, 3);
	});

	it('auto and page-width agree for portrait pages', () => {
		const input = { area: wide, widest: A4.width, first: A4, across: 1 as const };
		expect(fitScale('auto', input)).toBe(fitScale('page-width', input));
	});

	it('fits the widest page, so no page is wider than the area', () => {
		const landscape = { width: A4.height, height: A4.width };
		const s = fitScale('page-width', {
			area: { width: 784, height: 700 },
			widest: landscape.width,
			first: A4,
			across: 1
		})!;
		expect(landscape.width * s + FIT_PADDING).toBeLessThanOrEqual(784 + 1e-9);
		// Not the scale of the (narrower) first page, which would overflow.
		expect(s).toBeLessThan((784 - FIT_PADDING) / A4.width);
	});

	it('does not depend on which page is current', () => {
		const a = fitScale('page-width', { area: wide, widest: 1000, first: A4, across: 1 });
		const b = fitScale('page-width', { area: wide, widest: 1000, first: A4, across: 1 });
		expect(a).toBe(b);
	});

	it('halves the width for two pages side by side', () => {
		const one = fitScale('page-width', { area: wide, widest: A4.width, first: A4, across: 1 })!;
		const two = fitScale('page-width', { area: wide, widest: A4.width, first: A4, across: 2 })!;
		expect(two).toBeCloseTo(one / 2, 6);
	});

	it('auto shows a landscape first page whole, page-width does not', () => {
		const slide = { width: 1280, height: 720 };
		const input = {
			area: { width: 1500, height: 600 },
			widest: slide.width,
			first: slide,
			across: 1 as const
		};
		const auto = fitScale('auto', input)!;
		const width = fitScale('page-width', input)!;
		expect(slide.height * auto + 5).toBeCloseTo(600, 6);
		expect(auto).toBeLessThan(width);
	});

	it('gives nothing while the area or the pages have no size', () => {
		const ok = { area: wide, widest: A4.width, first: A4, across: 1 as const };
		expect(fitScale('auto', { ...ok, area: { width: 0, height: 0 } })).toBeNull();
		expect(fitScale('auto', { ...ok, area: { width: FIT_PADDING, height: 500 } })).toBeNull();
		expect(fitScale('auto', { ...ok, widest: 0 })).toBeNull();
	});

	it('stays within the PDF.js zoom limits', () => {
		const tiny = {
			area: { width: 5000, height: 900 },
			widest: 10,
			first: { width: 10, height: 10 }
		};
		expect(fitScale('page-width', { ...tiny, across: 1 })).toBe(MAX_SCALE);
		expect(
			fitScale('page-width', {
				area: { width: 60, height: 900 },
				widest: 5000,
				first: A4,
				across: 1
			})
		).toBe(MIN_SCALE);
	});
});

describe('isFitKind', () => {
	it('is true for the two fitted zooms only', () => {
		expect(isFitKind('auto')).toBe(true);
		expect(isFitKind('page-width')).toBe(true);
		expect(isFitKind('page-fit')).toBe(false);
		expect(isFitKind('1.5')).toBe(false);
	});
});
