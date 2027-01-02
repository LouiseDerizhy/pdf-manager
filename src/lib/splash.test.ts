// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideSplash, revealApp } from './splash.ts';

const showMainWindow = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ipc/commands.ts', () => ({ showMainWindow }));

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

describe('revealApp', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		showMainWindow.mockClear();
		delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
		delete (window as unknown as Record<string, unknown>).AndroidLaunch;
	});

	it('on Android 12+ removes the web splash at once, then lets the system splash go', () => {
		setup(false);
		const ready = vi.fn(() => expect(document.getElementById('splash')).toBeNull());
		(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
		(window as unknown as Record<string, unknown>).AndroidLaunch = { ready };
		revealApp();
		expect(ready).toHaveBeenCalledOnce();
		expect(showMainWindow).not.toHaveBeenCalled();
	});

	it('on desktop shows the hidden window, then fades the splash', () => {
		setup(false);
		(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
		revealApp();
		expect(showMainWindow).toHaveBeenCalledOnce();
		vi.advanceTimersByTime(16 + 180);
		expect(document.getElementById('splash')).toBeNull();
	});

	it('in the browser only fades the splash', () => {
		setup(false);
		revealApp();
		expect(showMainWindow).not.toHaveBeenCalled();
		vi.advanceTimersByTime(16 + 180);
		expect(document.getElementById('splash')).toBeNull();
	});

	it('a failed show does not stop the splash from going', async () => {
		setup(false);
		(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
		showMainWindow.mockImplementationOnce(() => Promise.reject(new Error('no window')));
		revealApp();
		await Promise.resolve();
		vi.advanceTimersByTime(16 + 180);
		expect(document.getElementById('splash')).toBeNull();
	});
});
