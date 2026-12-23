// Reader keyboard shortcuts (SPEC R10), as a pure mapping so it can be tested.

export type ReaderAction =
	| { do: 'prev' }
	| { do: 'next' }
	| { do: 'first' }
	| { do: 'last' }
	| { do: 'find' }
	| { do: 'findNext'; previous: boolean }
	| { do: 'goto' }
	| { do: 'zoom'; steps: number }
	| { do: 'zoomReset' }
	| { do: 'escape' }
	| { do: 'mark' }
	| { do: 'tab'; dir: 1 | -1 }
	| { do: 'closeTab' }
	| { do: 'present' }
	| { do: 'print' }
	| { do: 'fullscreen' };

export interface KeyInput {
	key: string;
	ctrl: boolean;
	shift: boolean;
	alt: boolean;
	/** Focus is in a text field: plain keys belong to the field. */
	typing: boolean;
	/** Presentation: Space, Enter and Backspace turn pages too. */
	presenting?: boolean;
}

export function readerAction({
	key,
	ctrl,
	shift,
	alt,
	typing,
	presenting = false
}: KeyInput): ReaderAction | null {
	if (alt) return null;
	if (ctrl) {
		switch (key) {
			case 'Tab':
				return { do: 'tab', dir: shift ? -1 : 1 };
			case 'PageDown':
				return { do: 'tab', dir: 1 };
			case 'PageUp':
				return { do: 'tab', dir: -1 };
		}
		switch (key.toLowerCase()) {
			case 'd':
				return { do: 'mark' };
			case 'w':
				return { do: 'closeTab' };
			case 'f':
				return { do: 'find' };
			case 'p':
				return { do: 'print' };
			case 'g':
				return shift ? { do: 'findNext', previous: true } : { do: 'goto' };
			case '=':
			case '+':
				return { do: 'zoom', steps: 1 };
			case '-':
				return { do: 'zoom', steps: -1 };
			case '0':
				return { do: 'zoomReset' };
		}
		return null;
	}
	if (key === 'F3') return { do: 'findNext', previous: shift };
	if (key === 'F5') return { do: 'present' };
	if (key === 'F11') return { do: 'fullscreen' };
	if (key === 'Escape') return { do: 'escape' };
	if (typing) return null;
	if (presenting) {
		if (key === ' ' || key === 'Enter') return shift ? { do: 'prev' } : { do: 'next' };
		if (key === 'Backspace') return { do: 'prev' };
	}
	switch (key) {
		case 'ArrowLeft':
		case 'PageUp':
			return { do: 'prev' };
		case 'ArrowRight':
		case 'PageDown':
			return { do: 'next' };
		case 'Home':
			return { do: 'first' };
		case 'End':
			return { do: 'last' };
	}
	return null;
}
