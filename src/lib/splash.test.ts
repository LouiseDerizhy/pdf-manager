// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideSplash } from './splash.ts';

function setup(reduced: boolean) {
	document.body.innerHTML = '<div id="splash"></div><main>app</main>';
	vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }));
	vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
}

describe('hideSplash', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('fades the launch screen out after the next frame, then removes it', () => {
		setup(false);
		hideSplash();
		const el = document.getElementById('splash')!;
		expect(el.classList.contains('out')).toBe(false);
		vi.advanceTimersByTime(16);
		expect(el.classList.contains('out')).toBe(true);
		expect(document.getElementById('splash')).not.toBeNull();
		vi.advanceTimersByTime(180);
		expect(document.getElementById('splash')).toBeNull();
		expect(document.querySelector('main')?.textContent).toBe('app');
	});

	it('removes it without a fade when motion is reduced', () => {
		setup(true);
		hideSplash();
		vi.advanceTimersByTime(16);
		expect(document.getElementById('splash')).toBeNull();
	});

	it('is safe to call twice or with no launch screen', () => {
		setup(false);
		hideSplash();
		hideSplash();
		vi.advanceTimersByTime(400);
		expect(document.getElementById('splash')).toBeNull();
		expect(() => hideSplash()).not.toThrow();
	});
});
