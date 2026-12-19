import { BookOpen, Combine, FileDown, Scissors, Settings } from '@lucide/svelte';

// Labels come from i18n `common.nav[key]`.
export const NAV = [
	{ href: '/split', key: 'split', icon: Scissors, shortcut: '1' },
	{ href: '/merge', key: 'merge', icon: Combine, shortcut: '2' },
	{ href: '/compress', key: 'compress', icon: FileDown, shortcut: '3' },
	{ href: '/read', key: 'read', icon: BookOpen, shortcut: '4' }
] as const;

export const SETTINGS_NAV = {
	href: '/settings',
	key: 'settings',
	icon: Settings,
	shortcut: ','
} as const;
