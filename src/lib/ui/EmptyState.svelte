<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		body?: string;
		children?: Snippet;
	}

	let { title, body, children }: Props = $props();
</script>

<div class="empty">
	<p class="title">{title}</p>
	{#if body}<p class="body">{body}</p>{/if}
	{#if children}<div class="actions">{@render children()}</div>{/if}
</div>

<style>
	.empty {
		display: grid;
		justify-items: start;
		gap: var(--space-2);
		padding: var(--space-6) 0;
		border-top: var(--border-w) solid var(--border);
	}
	.title {
		font-weight: 650;
	}
	.body {
		max-width: 60ch;
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
</style>
