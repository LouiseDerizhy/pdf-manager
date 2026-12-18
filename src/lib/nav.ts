import { BookOpen, Combine, FileDown, Scissors, Settings } from '@lucide/svelte';

export const NAV = [
	{ href: '/split', label: 'Split', icon: Scissors, shortcut: '1' },
	{ href: '/merge', label: 'Merge', icon: Combine, shortcut: '2' },
	{ href: '/compress', label: 'Compress', icon: FileDown, shortcut: '3' },
	{ href: '/read', label: 'Read', icon: BookOpen, shortcut: '4' }
] as const;

export const SETTINGS_NAV = {
	href: '/settings',
	label: 'Settings',
	icon: Settings,
	shortcut: ','
} as const;
