import { describe, expect, it } from 'vitest';
import {
	pagesOf,
	renderOrder,
	renderWindow,
	spreadCount,
	spreadLabel,
	spreadOf,
	stepTarget,
	tapStep
} from './spreads.ts';

describe('spreads, landscape with the cover alone', () => {
	it('maps pages to spreads', () => {
		expect([0, 1, 2, 3, 4, 5].map((p) => spreadOf(p, 'landscape'))).toEqual([0, 1, 1, 2, 2, 3]);
		expect(pagesOf(0, 10, 'landscape')).toEqual([0, 0]);
		expect(pagesOf(1, 10, 'landscape')).toEqual([1, 2]);
		expect(pagesOf(5, 10, 'landscape')).toEqual([9, 9]);
	});

	it('counts spreads for odd and even books', () => {
		expect(spreadCount(1, 'landscape')).toBe(1);
		expect(spreadCount(2, 'landscape')).toBe(2);
		expect(spreadCount(3, 'landscape')).toBe(2);
		expect(spreadCount(10, 'landscape')).toBe(6);
		expect(spreadCount(0, 'landscape')).toBe(0);
	});

	it('renders only ±4 spreads around the position', () => {
		expect(renderWindow(0, 300, 'landscape')).toEqual([0, 8]);
		// Page 100 is in spread 50 (pages 99–100): spreads 46–54 → pages 91–108.
		expect(renderWindow(100, 300, 'landscape')).toEqual([91, 108]);
		expect(renderWindow(299, 300, 'landscape')).toEqual([291, 299]);
		const [a, b] = renderWindow(150, 300, 'landscape');
		expect(b - a + 1).toBeLessThanOrEqual(18);
	});

	it('orders the visible spread first', () => {
		const order = renderOrder(3, 20, 'landscape');
		expect(order.slice(0, 2)).toEqual([3, 4]);
		expect(order.slice(2, 6)).toEqual([5, 6, 1, 2]);
		expect(new Set(order).size).toBe(order.length);
		const [a, b] = renderWindow(3, 20, 'landscape');
		expect(order.length).toBe(b - a + 1);
	});

	it('steps by spread and stops at the ends', () => {
		expect(stepTarget(0, 1, 10, 'landscape')).toBe(1);
		expect(stepTarget(1, 1, 10, 'landscape')).toBe(3);
		expect(stepTarget(2, 1, 10, 'landscape')).toBe(3);
		expect(stepTarget(3, -1, 10, 'landscape')).toBe(1);
		expect(stepTarget(1, -1, 10, 'landscape')).toBe(0);
		expect(stepTarget(0, -1, 10, 'landscape')).toBe(0);
		expect(stepTarget(9, 1, 10, 'landscape')).toBe(9);
	});

	it('labels spreads for people', () => {
		expect(spreadLabel(0, 10, 'landscape')).toBe('Page 1');
		expect(spreadLabel(2, 10, 'landscape')).toBe('Pages 2–3');
		expect(spreadLabel(9, 10, 'landscape')).toBe('Page 10');
	});
});

describe('spreads, portrait (one page at a time)', () => {
	it('treats every page as its own spread', () => {
		expect(spreadOf(7, 'portrait')).toBe(7);
		expect(pagesOf(7, 10, 'portrait')).toEqual([7, 7]);
		expect(spreadCount(10, 'portrait')).toBe(10);
		expect(renderWindow(5, 10, 'portrait')).toEqual([1, 9]);
		expect(renderWindow(0, 1, 'portrait')).toEqual([0, 0]);
		expect(stepTarget(5, 1, 10, 'portrait')).toBe(6);
		expect(spreadLabel(5, 10, 'portrait')).toBe('Page 6');
	});

	it('handles an empty book', () => {
		expect(renderWindow(0, 0, 'portrait')).toEqual([0, -1]);
		expect(renderOrder(0, 0, 'portrait')).toEqual([]);
	});
});

describe('tapStep (touch taps in book view)', () => {
	const at = (x: number, t: number, y = 100) => ({ x, y, t });
	it('a quick tap on the right half goes forward, on the left half back', () => {
		expect(tapStep(at(900, 0), at(900, 90), 100, 1000)).toBe(1);
		expect(tapStep(at(200, 0), at(202, 90), 100, 1000)).toBe(-1);
	});
	it('leaves long presses, drags and swipes to page-flip', () => {
		expect(tapStep(at(900, 0), at(900, 250), 100, 1000)).toBe(0);
		expect(tapStep(at(900, 0), at(870, 120), 100, 1000)).toBe(0);
		expect(tapStep(at(900, 0), at(900, 120, 130), 100, 1000)).toBe(0);
	});
});
