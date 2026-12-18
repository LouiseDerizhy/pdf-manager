import { describe, expect, it } from 'vitest';
import { LAYOUT_OPTIONS, VIEW_MODES, modeOf, openedLabel, readingPosition } from './state.ts';

describe('reader state', () => {
	it('round-trips every layout through scroll + spread', () => {
		for (const m of VIEW_MODES) expect(modeOf(m.scroll, m.spread)).toBe(m.value);
	});

	it('book view wins over the remembered scroll + spread', () => {
		for (const m of VIEW_MODES) expect(modeOf(m.scroll, m.spread, true)).toBe('book');
		expect(LAYOUT_OPTIONS.map((o) => o.value)).toEqual([
			'continuous',
			'single',
			'spread',
			'cover',
			'book'
		]);
	});

	it('describes the reading position', () => {
		expect(readingPosition(1, 1)).toBe('Page 1 of 1');
		expect(readingPosition(12, 300)).toBe('Page 12 of 300');
		expect(readingPosition(300, 300)).toBe('Finished, 300 pages');
		expect(readingPosition(999, 10)).toBe('Finished, 10 pages');
		expect(readingPosition(0, 10)).toBe('Page 1 of 10');
		expect(readingPosition(1, 0)).toBe('');
	});

	it('labels when a file was opened', () => {
		const now = new Date(2026, 5, 10, 9).getTime();
		expect(openedLabel(new Date(2026, 5, 10, 1).getTime(), now)).toBe('Today');
		expect(openedLabel(new Date(2026, 5, 9, 23).getTime(), now)).toBe('Yesterday');
		expect(openedLabel(new Date(2026, 4, 2).getTime(), now)).not.toMatch(/2026/);
		expect(openedLabel(new Date(2025, 4, 2).getTime(), now)).toMatch(/2025/);
	});
});
