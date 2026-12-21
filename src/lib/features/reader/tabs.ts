// Reader tabs (SPEC R11): several documents open, one shown. Only the shown document
// is loaded in the viewer; the others are just their file and, once unlocked, password.
import { fileKey } from '#lib/ipc/fileref.ts';
import type { PickedFile } from '#lib/ipc/types.ts';

export interface Tab {
	file: PickedFile;
	/** Password that opened it, kept in memory only for this session. */
	password: string | null;
}

export interface Tabs {
	list: Tab[];
	/** Index of the shown tab, -1 when none is open. */
	active: number;
}

/** More tabs than this and the oldest unshown one is closed. */
export const MAX_TABS = 12;

const key = (f: PickedFile) => fileKey(f.file);

/** Show a file: its tab if it is open already, else a new tab after the shown one. Pure. */
export function openTab(tabs: Tabs, file: PickedFile): Tabs {
	const at = tabs.list.findIndex((t) => key(t.file) === key(file));
	if (at >= 0) return { list: tabs.list, active: at };
	const list = [...tabs.list];
	const insert = tabs.active >= 0 ? tabs.active + 1 : list.length;
	list.splice(insert, 0, { file, password: null });
	let active = insert;
	while (list.length > MAX_TABS) {
		// Drop the tab furthest from the new one.
		const drop = active > list.length / 2 ? 0 : list.length - 1;
		list.splice(drop, 1);
		if (drop < active) active--;
	}
	return { list, active };
}

/** Close a tab; the neighbour to the right (else left) becomes the shown one. Pure. */
export function closeTab(tabs: Tabs, index: number): Tabs {
	if (index < 0 || index >= tabs.list.length) return tabs;
	const list = tabs.list.filter((_, i) => i !== index);
	let active = tabs.active;
	if (index < active) active--;
	else if (index === active) active = Math.min(index, list.length - 1);
	return { list, active: list.length ? active : -1 };
}

/** Next or previous tab, wrapping around. */
export function cycleTab(tabs: Tabs, dir: 1 | -1): number {
	const n = tabs.list.length;
	if (!n) return -1;
	return (((tabs.active + dir) % n) + n) % n;
}
