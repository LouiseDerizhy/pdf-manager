<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		lede: string;
		actions?: Snippet;
	}

	let { title, lede, actions }: Props = $props();
</script>

<header class="ph">
	<div>
		<h1>{title}</h1>
		<p class="lede">{lede}</p>
	</div>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</header>

<style>
	.ph {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--space-4);
		padding-bottom: var(--space-5);
		border-bottom: var(--border-w-strong) solid var(--border-strong);
	}
	/* The one loud element: a wide, heavy grotesk set tight, like a press-sheet slug. */
	h1 {
		font-size: var(--text-3xl);
		font-weight: 800;
		font-stretch: 125%;
		line-height: 0.95;
		letter-spacing: -0.02em;
	}
	.lede {
		margin-top: var(--space-2);
		max-width: 60ch;
		color: var(--muted);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
	}
	@media (max-width: 720px) {
		h1 {
			font-size: var(--text-2xl);
		}
	}
</style>
