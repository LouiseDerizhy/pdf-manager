<script lang="ts">
	import type { Snippet } from 'svelte';
	import { CircleAlert } from '@lucide/svelte';

	interface Props {
		label: string;
		id: string;
		hint?: string;
		error?: string | null;
		children: Snippet;
	}

	let { label, id, hint, error = null, children }: Props = $props();
</script>

<div class="field" class:has-error={!!error}>
	<label class="label" for={id}>{label}</label>
	{@render children()}
	{#if error}
		<p class="error" id="{id}-msg" role="alert">
			<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />
			<span>{error}</span>
		</p>
	{:else if hint}
		<p class="hint" id="{id}-msg">{hint}</p>
	{/if}
</div>

<style>
	.field {
		display: grid;
		gap: var(--space-1);
		min-width: 0;
	}
	.label {
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.hint {
		font-size: var(--text-xs);
		color: var(--muted);
	}
	.error {
		display: flex;
		align-items: flex-start;
		gap: var(--space-1);
		font-size: var(--text-xs);
		font-weight: 700;
	}
	.error :global(svg) {
		flex: none;
		margin-top: 2px;
	}
</style>
