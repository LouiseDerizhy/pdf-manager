import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ pushState: () => {} }));

import { createBackStack } from './backLayer.ts';

/** Fake history: `back()` pops asynchronously, like the real `popstate`. */
function fakeHistory() {
	let depth = 0;
	let handler = () => {};
	const pending: (() => void)[] = [];
	return {
		port: {
			push: () => void depth++,
			back: () => {
				depth--;
				pending.push(handler);
			},
			onPop: (h: () => void) => void (handler = h)
		},
		/** The user presses Back. */
		pressBack() {
			depth--;
			pending.push(handler);
		},
		flush() {
			while (pending.length) pending.shift()!();
		},
		get depth() {
			return depth;
		}
	};
}

describe('back layers', () => {
	it('Back closes the open layer and leaves no history entry', () => {
		const h = fakeHistory();
		const stack = createBackStack(h.port);
		const onBack = vi.fn();
		stack.layer(onBack).open();
		expect(h.depth).toBe(1);
		h.pressBack();
		h.flush();
		expect(onBack).toHaveBeenCalledOnce();
		expect(h.depth).toBe(0);
		expect(stack.depth).toBe(0);
	});

	it('closing another way drops the entry without calling onBack', () => {
		const h = fakeHistory();
		const stack = createBackStack(h.port);
		const onBack = vi.fn();
		const l = stack.layer(onBack);
		l.open();
		l.close();
		h.flush();
		expect(onBack).not.toHaveBeenCalled();
		expect(h.depth).toBe(0);
		l.close();
		expect(h.depth).toBe(0);
	});

	it('nested layers close one per Back, top first', () => {
		const h = fakeHistory();
		const stack = createBackStack(h.port);
		const calls: string[] = [];
		stack.layer(() => calls.push('outer')).open();
		stack.layer(() => calls.push('inner')).open();
		h.pressBack();
		h.flush();
		expect(calls).toEqual(['inner']);
		h.pressBack();
		h.flush();
		expect(calls).toEqual(['inner', 'outer']);
	});

	it('closing the inner layer by hand does not close the outer one', () => {
		const h = fakeHistory();
		const stack = createBackStack(h.port);
		const outer = vi.fn();
		stack.layer(outer).open();
		const inner = stack.layer(() => {});
		inner.open();
		inner.close();
		h.flush();
		expect(outer).not.toHaveBeenCalled();
		expect(stack.depth).toBe(1);
		expect(h.depth).toBe(1);
	});

	it('opening twice pushes once', () => {
		const h = fakeHistory();
		const stack = createBackStack(h.port);
		const l = stack.layer(() => {});
		l.open();
		l.open();
		expect(h.depth).toBe(1);
	});
});
