<script lang="ts">
	import type { Snippet } from 'svelte';
	import { X } from '@lucide/svelte';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { backLayer } from './backLayer.ts';

	interface Props {
		open: boolean;
		title: string;
		children: Snippet;
		actions?: Snippet;
		onclose?: () => void;
	}

	let { open = $bindable(false), title, children, actions, onclose }: Props = $props();
	let el: HTMLDialogElement | undefined = $state();

	// Native <dialog>: focus trap, Esc to close and inert background come for free.
	$effect(() => {
		if (!el) return;
		if (open && !el.open) el.showModal();
		if (!open && el.open) el.close();
	});

	// The back button (Android) closes the dialog instead of leaving the page.
	const layer = backLayer(() => (open = false));
	$effect(() => {
		if (open) layer.open();
		else layer.close();
	});
	$effect(() => () => layer.close());
</script>

<dialog
	bind:this={el}
	aria-labelledby="dialog-title"
	onclose={() => {
		open = false;
		onclose?.();
	}}
	onclick={(e) => {
		if (e.target === el) open = false;
	}}
>
	<div class="inner">
		<header>
			<h2 id="dialog-title">{title}</h2>
			<button type="button" class="x" aria-label={t().common.close} onclick={() => (open = false)}>
				<X size={18} />
			</button>
		</header>
		<div class="body">{@render children()}</div>
		{#if actions}<footer>{@render actions()}</footer>{/if}
	</div>
</dialog>

<style>
	dialog {
		width: min(480px, calc(100vw - 32px));
		padding: 0;
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--bg);
		color: var(--fg);
	}
	dialog::backdrop {
		background: var(--overlay);
	}
	dialog[open] {
		animation: pop var(--dur) var(--ease);
	}
	.inner {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-5);
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		font-size: var(--text-lg);
		font-weight: 700;
	}
	.x {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		cursor: pointer;
	}
	@media (hover: hover) {
		.x:hover {
			background: var(--surface);
		}
	}
	footer {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: scale(0.98);
		}
	}
</style>
