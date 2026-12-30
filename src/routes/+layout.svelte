<script lang="ts">
	import '@fontsource-variable/archivo/wdth.css';
	import '@fontsource-variable/jetbrains-mono/wght.css';
	import '../app.css';

	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Moon, Sun } from '@lucide/svelte';
	import { onMount, type Snippet } from 'svelte';
	import { i18n, t } from '#lib/i18n/index.svelte.ts';
	import { NAV, SETTINGS_NAV } from '#lib/nav.ts';
	import { detectPlatform, files } from '#lib/platform/index.ts';
	import { prefs } from '#lib/prefs.svelte.ts';
	import { session } from '#lib/session.svelte.ts';
	import { hideSplash } from '#lib/splash.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { contextMenu, ContextMenu, IconButton, Toast, toasts } from '#lib/ui/index.ts';

	let { children }: { children: Snippet } = $props();

	const all = [...NAV, SETTINGS_NAV];
	const isActive = (href: string) => page.url.pathname.startsWith(href);
	let resolved = $state<'light' | 'dark'>('light');

	onMount(() => {
		void prefs.load();
		theme.apply();
		i18n.apply();
		hideSplash();
		resolved = theme.resolved();
		const mq = matchMedia('(prefers-color-scheme: dark)');
		const onChange = () => (resolved = theme.resolved());
		mq.addEventListener('change', onChange);
		// "Open with" / double click on a PDF: open it in the Reader, from any feature.
		let offOpen: (() => void) | undefined;
		void files()
			.onOpenFiles((list) => {
				session.readerFiles = list;
				if (!isActive(resolve('/read'))) goto(resolve('/read'));
			})
			.then((off) => (offOpen = off));
		return () => {
			mq.removeEventListener('change', onChange);
			offOpen?.();
		};
	});

	function toggleTheme() {
		theme.toggle();
		resolved = theme.resolved();
	}

	/**
	 * The webview's own right-click menu (Back, Reload, Save as, Print…) acts on the app's
	 * page, not on a PDF: printing from it prints the app's screen. The app opens its own
	 * menu instead: Copy for selected text, plus what the screen adds (the Reader: Print).
	 * With nothing to offer no menu opens. Text fields keep the webview's menu, for cut,
	 * copy, paste and spelling; that menu has no Print. Android is left alone: there a
	 * long press opens the text selection bar, and its WebView cannot print.
	 */
	const ownContextMenu = detectPlatform() !== 'android';
	function oncontextmenu(e: MouseEvent) {
		if (!ownContextMenu) return;
		const el = e.target as HTMLElement | null;
		if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
		e.preventDefault();
		const text = window.getSelection()?.toString() ?? '';
		const extra = contextMenu.extra?.() ?? [];
		const items = [
			...(text.trim() || extra.length
				? [
						{
							label: t().common.copyText,
							shortcut: 'Ctrl+C',
							disabled: !text.trim(),
							onselect: () => void copyText(text)
						}
					]
				: []),
			...extra.map((item, i) => (i === 0 ? { ...item, divider: true } : item))
		];
		// The menu key and Shift+F10 come without a pointer: open at the focused element.
		let at = { x: e.clientX, y: e.clientY };
		if (!at.x && !at.y && el) {
			const r = el.getBoundingClientRect();
			at = { x: r.left + Math.min(r.width, 24), y: r.top + Math.min(r.height, 24) };
		}
		contextMenu.open(at, items);
	}

	async function copyText(text: string) {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			// The selection is still there: the webview's own copy is the fallback.
			if (!document.execCommand('copy')) toasts.push('error', t().common.copyFailed);
		}
	}

	// Ctrl/Cmd + 1..4 switches feature, Ctrl/Cmd + , opens settings.
	function onkeydown(e: KeyboardEvent) {
		if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
		// Ctrl+P (and Ctrl+Shift+P, Chromium's system dialog print) would print the app's
		// own screen. Only the Reader prints, and it prints the open PDF (its own handler).
		if (e.key.toLowerCase() === 'p') {
			e.preventDefault();
			return;
		}
		if (e.shiftKey) return;
		const item = all.find((n) => n.shortcut === e.key);
		if (item) {
			e.preventDefault();
			goto(resolve(item.href));
		}
	}
</script>

<svelte:window {onkeydown} {oncontextmenu} />

<div class="shell" class:immersive={session.immersive}>
	<nav class="sidebar" aria-label={t().common.mainNav}>
		<a class="brand" href={resolve('/split')} aria-label={t().common.home}>
			<span class="mark" aria-hidden="true"></span>
			<span>{t().common.appName}</span>
		</a>
		<ul>
			{#each NAV as item (item.href)}
				<li>
					<a href={resolve(item.href)} aria-current={isActive(item.href) ? 'page' : undefined}>
						<item.icon size={18} aria-hidden="true" />
						<span>{t().common.nav[item.key]}</span>
						<kbd class="mono" aria-hidden="true">Ctrl {item.shortcut}</kbd>
					</a>
				</li>
			{/each}
		</ul>
		<div class="foot">
			<a
				href={resolve(SETTINGS_NAV.href)}
				aria-current={isActive(SETTINGS_NAV.href) ? 'page' : undefined}
			>
				<SETTINGS_NAV.icon size={18} aria-hidden="true" />
				<span>{t().common.nav.settings}</span>
			</a>
			<IconButton
				label={resolved === 'dark' ? t().common.toLight : t().common.toDark}
				onclick={toggleTheme}
			>
				{#if resolved === 'dark'}<Sun />{:else}<Moon />{/if}
			</IconButton>
		</div>
	</nav>

	<main class="content">
		{@render children()}
	</main>

	<nav class="bottom" aria-label={t().common.mainNav}>
		{#each all as item (item.href)}
			<a href={resolve(item.href)} aria-current={isActive(item.href) ? 'page' : undefined}>
				<item.icon size={20} aria-hidden="true" />
				<span>{t().common.nav[item.key]}</span>
			</a>
		{/each}
	</nav>
</div>

<Toast />
<ContextMenu />

<style>
	.shell {
		display: grid;
		grid-template-columns: var(--sidebar-w) 1fr;
		/* One row of exactly the window height: .content scrolls, not the document. */
		grid-template-rows: minmax(0, 1fr);
		height: 100vh;
		height: 100dvh;
	}

	.sidebar {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		padding: var(--space-4) var(--space-3);
		border-right: var(--border-w) solid var(--border);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 0 var(--space-2);
		color: var(--fg);
		font-weight: 800;
		font-stretch: 112%;
		text-decoration: none;
	}
	/* Folded-corner sheet mark */
	.mark {
		width: 14px;
		height: 20px;
		background: var(--fg);
		clip-path: polygon(0 0, 65% 0, 100% 25%, 100% 100%, 0 100%);
	}
	ul {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.sidebar a:not(.brand) {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: 36px;
		padding: 0 var(--space-2);
		border-radius: var(--radius);
		color: var(--fg-soft);
		text-decoration: none;
		font-weight: 500;
		transition:
			background var(--dur) var(--ease),
			color var(--dur) var(--ease);
	}
	@media (hover: hover) {
		.sidebar a:not(.brand):hover {
			background: var(--surface);
			color: var(--fg);
		}
	}
	.sidebar a[aria-current='page'] {
		background: var(--fg);
		color: var(--bg);
		font-weight: 650;
	}
	@media (hover: hover) {
		.sidebar a[aria-current='page']:hover {
			background: var(--fg);
			color: var(--bg);
		}
	}
	kbd {
		margin-left: auto;
		font-size: 10px;
		color: var(--muted);
		opacity: 0;
		transition: opacity var(--dur) var(--ease);
	}
	.sidebar a:focus-visible kbd {
		opacity: 1;
	}
	@media (hover: hover) {
		.sidebar a:hover kbd {
			opacity: 1;
		}
	}
	.sidebar a[aria-current='page'] kbd {
		color: var(--bg);
	}
	.foot {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		margin-top: auto;
		padding-top: var(--space-3);
		border-top: var(--border-w) solid var(--border);
	}
	.foot a {
		flex: 1;
	}

	.content {
		/* Containing block for absolutely positioned descendants (hidden inputs), so they
		   scroll with the content instead of stretching the document. */
		position: relative;
		min-height: 0;
		overflow: auto;
		padding: var(--space-6) var(--space-7);
		/* Edge-to-edge on Android: keep content clear of the status bar. */
		padding-top: max(var(--space-6), env(safe-area-inset-top));
	}

	.bottom {
		display: none;
	}
	/* Reader full screen and presentation: the page gets the whole window. */
	.shell.immersive {
		grid-template-columns: 1fr;
		grid-template-rows: minmax(0, 1fr);
	}
	.shell.immersive .sidebar,
	.shell.immersive .bottom {
		display: none;
	}

	/* Narrow screens (and Android later): bottom navigation with ≥44px targets. */
	@media (max-width: 720px) {
		.shell {
			grid-template-columns: 1fr;
			grid-template-rows: minmax(0, 1fr) calc(var(--bottomnav-h) + env(safe-area-inset-bottom));
		}
		.sidebar {
			display: none;
		}
		.content {
			padding: var(--space-5) var(--space-4);
			padding-top: max(var(--space-5), env(safe-area-inset-top));
		}
		.bottom {
			display: grid;
			grid-template-columns: repeat(5, 1fr);
			border-top: var(--border-w) solid var(--border);
			background: var(--bg);
			/* Keep tabs above the gesture bar. */
			padding-bottom: env(safe-area-inset-bottom);
		}
		.bottom a {
			display: grid;
			place-items: center;
			align-content: center;
			gap: 2px;
			min-height: var(--touch-min);
			color: var(--muted);
			font-size: var(--text-xs);
			text-decoration: none;
		}
		.bottom a[aria-current='page'] {
			color: var(--fg);
			font-weight: 700;
			box-shadow: inset 0 var(--border-w-strong) 0 var(--fg);
		}
	}
</style>
