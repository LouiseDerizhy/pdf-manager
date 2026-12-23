import { describe, expect, it } from 'vitest';
import { contextMenu, placeMenu } from './contextMenu.svelte.ts';

const area = { width: 1000, height: 800 };
const size = { width: 200, height: 100 };

describe('context menu placement', () => {
	it('opens below and right of the pointer', () => {
		expect(placeMenu({ x: 100, y: 100 }, size, area)).toEqual({ x: 100, y: 100 });
	});

	it('flips left and up near the right and bottom edges', () => {
		expect(placeMenu({ x: 950, y: 780 }, size, area)).toEqual({ x: 750, y: 680 });
	});

	it('stays inside a window too small to flip', () => {
		expect(placeMenu({ x: 150, y: 60 }, size, { width: 300, height: 120 })).toEqual({
			x: 92,
			y: 12
		});
	});
});

describe('context menu state', () => {
	it('opens with items and stays shut without', () => {
		const item = { label: 'Copy', onselect: () => {} };
		contextMenu.open({ x: 1, y: 2 }, [item]);
		expect(contextMenu.current).toEqual({ at: { x: 1, y: 2 }, items: [item] });
		contextMenu.open({ x: 1, y: 2 }, []);
		expect(contextMenu.current).toBeNull();
		contextMenu.close();
		expect(contextMenu.current).toBeNull();
	});
});
