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
	| { do: 'escape' };

export interface KeyInput {
	key: string;
	ctrl: boolean;
	shift: boolean;
	alt: boolean;
	/** Focus is in a text field: plain keys belong to the field. */
	typing: boolean;
}

export function readerAction({ key, ctrl, shift, alt, typing }: KeyInput): ReaderAction | null {
	if (alt) return null;
	if (ctrl) {
		switch (key.toLowerCase()) {
			case 'f':
				return { do: 'find' };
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
	if (key === 'Escape') return { do: 'escape' };
	if (typing) return null;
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
