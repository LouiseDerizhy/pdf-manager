import { describe, expect, it } from 'vitest';
import { NAV, SETTINGS_NAV } from './nav.ts';

describe('navigation', () => {
	it('has the four features in spec order, plus settings', () => {
		expect(NAV.map((n) => n.label)).toEqual(['Split', 'Merge', 'Compress', 'Read']);
		expect(SETTINGS_NAV.href).toBe('/settings');
	});

	it('uses unique keyboard shortcuts', () => {
		const keys = [...NAV, SETTINGS_NAV].map((n) => n.shortcut);
		expect(new Set(keys).size).toBe(keys.length);
	});
});
