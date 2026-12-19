import { describe, expect, it } from 'vitest';
import type { PickedFile } from '#lib/ipc/types.ts';
import { MAX_TABS, closeTab, cycleTab, openTab, type Tabs } from './tabs.ts';

const f = (n: string): PickedFile => ({ file: { kind: 'path', path: n }, name: n, size: 1 });
const names = (t: Tabs) => t.list.map((x) => x.file.name);
const empty: Tabs = { list: [], active: -1 };

describe('reader tabs', () => {
	it('opens new tabs after the shown one and reuses open files', () => {
		let t = openTab(empty, f('a'));
		t = openTab(t, f('b'));
		expect(names(t)).toEqual(['a', 'b']);
		t = { ...t, active: 0 };
		t = openTab(t, f('c'));
		expect(names(t)).toEqual(['a', 'c', 'b']);
		expect(t.active).toBe(1);
		t = openTab(t, f('b'));
		expect(names(t)).toEqual(['a', 'c', 'b']);
		expect(t.active).toBe(2);
	});

	it('closing shows the right neighbour, else the left, else nothing', () => {
		let t: Tabs = {
			list: openTab(openTab(openTab(empty, f('a')), f('b')), f('c')).list,
			active: 1
		};
		t = closeTab(t, 1);
		expect(names(t)).toEqual(['a', 'c']);
		expect(t.active).toBe(1);
		t = closeTab(t, 1);
		expect(t.active).toBe(0);
		t = closeTab(t, 0);
		expect(t).toEqual(empty);
	});

	it('closing a tab before the shown one keeps showing the same file', () => {
		let t = openTab(openTab(openTab(empty, f('a')), f('b')), f('c'));
		t = closeTab(t, 0);
		expect(t.list[t.active]!.file.name).toBe('c');
	});

	it('caps the number of tabs without closing the new one', () => {
		let t = empty;
		for (let i = 0; i < MAX_TABS + 3; i++) t = openTab(t, f(String(i)));
		expect(t.list).toHaveLength(MAX_TABS);
		expect(t.list[t.active]!.file.name).toBe(String(MAX_TABS + 2));
	});

	it('cycles with wrap-around', () => {
		const t = openTab(openTab(openTab(empty, f('a')), f('b')), f('c'));
		expect(cycleTab(t, 1)).toBe(0);
		expect(cycleTab({ ...t, active: 0 }, -1)).toBe(2);
		expect(cycleTab(empty, 1)).toBe(-1);
	});
});
