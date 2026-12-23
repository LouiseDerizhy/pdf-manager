<script lang="ts">
	// The app's right-click menu (one per app, in the layout). WAI-ARIA menu: it opens
	// with the first item focused; ↑/↓/Home/End move, Enter chooses, Esc or Tab closes,
	// and a click elsewhere, scrolling, resizing or leaving the window closes it too.
	// Focus goes back to where it was, so keyboard users keep their place.
	import { tick } from 'svelte';
	import { contextMenu, placeMenu, type ContextItem } from './contextMenu.svelte.ts';

	let list = $state<HTMLElement | null>(null);
	let pos = $state<{ x: number; y: number } | null>(null);
	let back: HTMLElement | null = null;

	const menu = $derived(contextMenu.current);

	const entries = () => [
		...(list?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
	];

	$effect(() => {
		if (!menu) return;
		back = document.activeElement as HTMLElement | null;
		pos = null;
		void (async () => {
			await tick();
			if (!list || contextMenu.current !== menu) return;
			pos = placeMenu(
				menu.at,
				{ width: list.offsetWidth, height: list.offsetHeight },
				{ width: window.innerWidth, height: window.innerHeight }
			);
			// Hidden while measured, and a hidden element takes no focus: wait until shown.
			await tick();
			if (contextMenu.current === menu) (entries()[0] ?? list).focus();
		})();
		const away = (e: Event) => {
			if (!list?.contains(e.target as Node)) hide(false);
		};
		const gone = () => hide(false);
		document.addEventListener('pointerdown', away, true);
		document.addEventListener('scroll', gone, true);
		window.addEventListener('resize', gone);
		window.addEventListener('blur', gone);
		return () => {
			document.removeEventListener('pointerdown', away, true);
			document.removeEventListener('scroll', gone, true);
			window.removeEventListener('resize', gone);
			window.removeEventListener('blur', gone);
		};
	});

	function hide(refocus = true) {
		contextMenu.close();
		if (refocus) back?.focus({ preventScroll: true });
		back = null;
	}

	function choose(item: ContextItem) {
		hide();
		item.onselect();
	}

	function onkeydown(e: KeyboardEvent) {
		const all = entries();
		const i = all.indexOf(document.activeElement as HTMLButtonElement);
		let next: HTMLButtonElement | undefined;
		switch (e.key) {
			case 'ArrowDown':
				next = all[(i + 1) % all.length];
				break;
			case 'ArrowUp':
				next = all[(i - 1 + all.length) % all.length];
				break;
			case 'Home':
				next = all[0];
				break;
			case 'End':
				next = all.at(-1);
				break;
			case 'Escape':
				hide();
				break;
			case 'Tab':
				hide();
				break;
			default:
				return;
		}
		// The menu owns these keys: the screen below must not act on them too.
		e.preventDefault();
		e.stopPropagation();
		next?.focus();
	}
</script>

{#if menu}
	<div
		bind:this={list}
		class="ctx"
		class:placed={!!pos}
		role="menu"
		tabindex="-1"
		style:left="{pos?.x ?? 0}px"
		style:top="{pos?.y ?? 0}px"
		{onkeydown}
		oncontextmenu={(e) => e.preventDefault()}
	>
		{#each menu.items as item (item.label)}
			{#if item.divider}<div class="divider" role="separator"></div>{/if}
			<button
				type="button"
				role="menuitem"
				tabindex="-1"
				disabled={item.disabled}
				aria-keyshortcuts={item.shortcut?.replace('Ctrl', 'Control')}
				onclick={() => choose(item)}
			>
				<span>{item.label}</span>
				{#if item.shortcut}<kbd>{item.shortcut}</kbd>{/if}
			</button>
		{/each}
	</div>
{/if}

<style>
	.ctx {
		position: fixed;
		z-index: 100;
		display: grid;
		min-width: 200px;
		padding: var(--space-1);
		border: var(--border-w-strong) solid var(--border-strong);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--fg);
		/* Measured before it is shown, so it never flashes at the wrong place. */
		visibility: hidden;
	}
	.ctx.placed {
		visibility: visible;
	}
	.ctx:focus {
		outline: none;
	}
	[role='menuitem'] {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-5);
		padding: var(--space-2) var(--space-3);
		border: 0;
		border-radius: calc(var(--radius) - 2px);
		background: none;
		color: var(--fg);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		white-space: nowrap;
		cursor: pointer;
	}
	kbd {
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	[role='menuitem']:focus-visible,
	[role='menuitem']:focus {
		outline: none;
		background: var(--fg);
		color: var(--bg);
	}
	[role='menuitem']:focus kbd {
		color: inherit;
	}
	@media (hover: hover) {
		[role='menuitem']:hover:not(:disabled) {
			background: var(--fg);
			color: var(--bg);
		}
		[role='menuitem']:hover:not(:disabled) kbd {
			color: inherit;
		}
	}
	[role='menuitem']:disabled {
		color: var(--muted);
		cursor: default;
	}
	.divider {
		height: var(--border-w);
		margin: var(--space-1) 0;
		background: var(--border);
	}
</style>
