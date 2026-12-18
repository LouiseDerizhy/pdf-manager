import { describe, expect, it } from 'vitest';
import { readerAction, type KeyInput } from './keys.ts';

const k = (key: string, mods: Partial<KeyInput> = {}) =>
	readerAction({ key, ctrl: false, shift: false, alt: false, typing: false, ...mods });

describe('reader shortcuts', () => {
	it('maps page navigation', () => {
		expect(k('ArrowLeft')).toEqual({ do: 'prev' });
		expect(k('PageUp')).toEqual({ do: 'prev' });
		expect(k('ArrowRight')).toEqual({ do: 'next' });
		expect(k('PageDown')).toEqual({ do: 'next' });
		expect(k('Home')).toEqual({ do: 'first' });
		expect(k('End')).toEqual({ do: 'last' });
	});

	it('leaves plain keys to text fields', () => {
		expect(k('ArrowLeft', { typing: true })).toBeNull();
		expect(k('Home', { typing: true })).toBeNull();
		// Shortcuts with Ctrl and function keys still work while typing.
		expect(k('f', { ctrl: true, typing: true })).toEqual({ do: 'find' });
		expect(k('F3', { typing: true })).toEqual({ do: 'findNext', previous: false });
		expect(k('Escape', { typing: true })).toEqual({ do: 'escape' });
	});

	it('maps find, go to page and zoom', () => {
		expect(k('F', { ctrl: true })).toEqual({ do: 'find' });
		expect(k('g', { ctrl: true })).toEqual({ do: 'goto' });
		expect(k('G', { ctrl: true, shift: true })).toEqual({ do: 'findNext', previous: true });
		expect(k('F3', { shift: true })).toEqual({ do: 'findNext', previous: true });
		expect(k('=', { ctrl: true })).toEqual({ do: 'zoom', steps: 1 });
		expect(k('+', { ctrl: true })).toEqual({ do: 'zoom', steps: 1 });
		expect(k('-', { ctrl: true })).toEqual({ do: 'zoom', steps: -1 });
		expect(k('0', { ctrl: true })).toEqual({ do: 'zoomReset' });
	});

	it('ignores Alt combinations and unknown keys', () => {
		expect(k('ArrowLeft', { alt: true })).toBeNull();
		expect(k('x')).toBeNull();
		expect(k('x', { ctrl: true })).toBeNull();
	});
});
