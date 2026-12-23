// The app's own right-click menu. The webview's menu (Back, Reload, Save as, Print…)
// acts on the app's page, so the layout turns it off and opens this one instead: Copy
// for selected text, plus what the current screen adds (the Reader adds Print).

export interface ContextItem {
	label: string;
	/** Shown on the right, as in system menus (e.g. "Ctrl+P"). */
	shortcut?: string;
	disabled?: boolean;
	/** Draw a divider above this item. */
	divider?: boolean;
	onselect: () => void;
}

export interface Point {
	x: number;
	y: number;
}

/**
 * Top-left corner for a menu of `size` opened at `at`, kept inside `area` with `gap`
 * to spare: it opens below and to the right of the pointer, and flips up or left
 * where there is no room, as system menus do.
 */
export function placeMenu(
	at: Point,
	size: { width: number; height: number },
	area: { width: number; height: number },
	gap = 8
): Point {
	const fit = (pos: number, len: number, room: number) => {
		if (pos + len <= room - gap) return pos;
		if (pos - len >= gap) return pos - len;
		return Math.max(gap, room - gap - len);
	};
	return { x: fit(at.x, size.width, area.width), y: fit(at.y, size.height, area.height) };
}

class ContextMenu {
	/** The open menu, or null. */
	current = $state<{ at: Point; items: ContextItem[] } | null>(null);
	/** Items the shown screen adds below Copy (set while the screen is mounted). */
	extra: (() => ContextItem[]) | null = null;

	open(at: Point, items: ContextItem[]) {
		this.current = items.length ? { at, items } : null;
	}

	close() {
		this.current = null;
	}
}

export const contextMenu = new ContextMenu();
