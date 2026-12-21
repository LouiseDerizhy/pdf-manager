import { describe, expect, it } from 'vitest';
import { MAX_STACK_LINES, describeError, reportText } from './report.ts';

describe('describeError', () => {
	it('keeps name, message and a short stack of an Error', () => {
		const e = new TypeError('x is undefined');
		e.stack = [
			'TypeError: x is undefined',
			...Array.from({ length: 30 }, (_, i) => `at f${i}`)
		].join('\n');
		const r = describeError(e);
		expect(r.detail).toBe('TypeError: x is undefined');
		expect(r.stack?.split('\n')).toHaveLength(MAX_STACK_LINES);
		expect(r.stack?.startsWith('at f0')).toBe(true);
	});

	it('the production Svelte error keeps its link', () => {
		const r = describeError(new Error('https://svelte.dev/e/each_key_duplicate'));
		expect(r.detail).toBe('Error: https://svelte.dev/e/each_key_duplicate');
	});

	it('reads strings, objects with a message and anything else', () => {
		expect(describeError('boom').detail).toBe('boom');
		expect(describeError({ message: 'from Rust', kind: 'io' }).detail).toBe('from Rust');
		expect(describeError({ code: 3 }).detail).toBe('{"code":3}');
		expect(describeError(undefined).detail).toBe('undefined');
		const cyclic: Record<string, unknown> = {};
		cyclic.self = cyclic;
		expect(describeError(cyclic).detail).toBe('[object Object]');
	});
});

describe('reportText', () => {
	it('puts version, status, path and the error on separate lines', () => {
		const text = reportText({
			status: 500,
			path: '/read',
			version: '0.1.1',
			detail: 'Error: boom',
			stack: 'at f'
		});
		expect(text.split('\n').slice(0, 4)).toEqual([
			'PDF Manager 0.1.1',
			'500 at /read',
			'Error: boom',
			'at f'
		]);
	});
});
