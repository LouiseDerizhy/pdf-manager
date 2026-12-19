<script lang="ts" module>
	export interface MenuItem {
		label: string;
		onselect: () => void;
		disabled?: boolean;
		/** Draw a divider above this item. */
		divider?: boolean;
	}
</script>

<script lang="ts">
	// Button that opens a short list of actions (WAI-ARIA menu button pattern):
	// Enter, Space or ↓ opens it on the first item, ↑/↓/Home/End move, Esc or Tab
	// closes it, and a click outside closes it too.
	import { tick, type Snippet } from 'svelte';

	interface Props {
		label: string;
		items: MenuItem[];
		/** Which edge of the button the list lines up with. */
		align?: 'start' | 'end';
		children: Snippet;
	}

	let { label, items, align = 'end', children }: Props = $props();

	let open = $state(false);
	let root = $state<HTMLElement | null>(null);
	let button = $state<HTMLButtonElement | null>(null);
	let list = $state<HTMLElement | null>(null);
	const id = `menu-${Math.random().toString(36).slice(2, 8)}`;

	const entries = () => [
		...(list?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
	];

	async function show(focus: 'first' | 'last' = 'first') {
		open = true;
		await tick();
		const all = entries();
		(focus === 'first' ? all[0] : all.at(-1))?.focus();
	}

	function hide(refocus = true) {
		open = false;
		if (refocus) button?.focus();
	}

	function choose(item: MenuItem) {
		hide();
		item.onselect();
	}

	function onButtonKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			void show(e.key === 'ArrowDown' ? 'first' : 'last');
		}
	}

	function onListKey(e: KeyboardEvent) {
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
				e.preventDefault();
				e.stopPropagation();
				hide();
				return;
			case 'Tab':
				hide(false);
				return;
			default:
				return;
		}
		e.preventDefault();
		next?.focus();
	}

	$effect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => {
			if (root && !root.contains(e.target as Node)) hide(false);
		};
		document.addEventListener('pointerdown', away, true);
		return () => document.removeEventListener('pointerdown', away, true);
	});
</script>

<div class="menu" bind:this={root}>
	<button
		bind:this={button}
		type="button"
		class="trigger"
		aria-label={label}
		title={label}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={open ? id : undefined}
		onclick={() => (open ? hide() : show())}
		onkeydown={onButtonKey}
	>
		{@render children()}
	</button>
	{#if open}
		<div
			bind:this={list}
			{id}
			class="list"
			class:start={align === 'start'}
			role="menu"
			tabindex="-1"
			aria-label={label}
			onkeydown={onListKey}
		>
			{#each items as item (item.label)}
				{#if item.divider}<div class="divider" role="separator"></div>{/if}
				<button
					type="button"
					role="menuitem"
					tabindex="-1"
					disabled={item.disabled}
					onclick={() => choose(item)}
				>
					{item.label}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.menu {
		position: relative;
		display: inline-block;
	}
	.trigger {
		display: inline-grid;
		place-items: center;
		width: var(--control-h);
		height: var(--control-h);
		padding: 0;
		border: var(--border-w) solid transparent;
		border-radius: var(--radius);
		background: transparent;
		color: var(--fg);
		cursor: pointer;
		transition: background var(--dur) var(--ease);
	}
	@media (hover: hover) {
		.trigger:hover {
			background: var(--surface);
			border-color: var(--border);
		}
	}
	.trigger[aria-expanded='true'] {
		background: var(--fg);
		color: var(--bg);
	}
	.list {
		position: absolute;
		top: calc(100% + var(--space-1));
		right: 0;
		z-index: 20;
		display: grid;
		min-width: 220px;
		padding: var(--space-1);
		border: var(--border-w-strong) solid var(--border-strong);
		border-radius: var(--radius);
		background: var(--bg);
	}
	.list.start {
		right: auto;
		left: 0;
	}
	[role='menuitem'] {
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
	[role='menuitem']:focus-visible {
		outline: none;
		background: var(--fg);
		color: var(--bg);
	}
	@media (hover: hover) {
		[role='menuitem']:hover:not(:disabled) {
			outline: none;
			background: var(--fg);
			color: var(--bg);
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
