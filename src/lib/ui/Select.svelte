<script lang="ts" generics="T extends string">
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import { ChevronDown } from '@lucide/svelte';
	import Field from './Field.svelte';

	interface Props extends Omit<HTMLSelectAttributes, 'value'> {
		label: string;
		id: string;
		value: T;
		options: { value: T; label: string }[];
		hint?: string;
	}

	let { label, id, value = $bindable(), options, hint, ...rest }: Props = $props();
</script>

<Field {label} {id} {hint}>
	<div class="wrap">
		<select {id} class="select" bind:value {...rest}>
			{#each options as opt (opt.value)}
				<option value={opt.value}>{opt.label}</option>
			{/each}
		</select>
		<ChevronDown size={16} aria-hidden="true" />
	</div>
</Field>

<style>
	.wrap {
		position: relative;
		display: flex;
		align-items: center;
	}
	.wrap :global(svg) {
		position: absolute;
		right: var(--space-2);
		pointer-events: none;
	}
	.select {
		appearance: none;
		width: 100%;
		height: var(--control-h);
		padding: 0 var(--space-6) 0 var(--space-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		cursor: pointer;
	}
	@media (hover: hover) {
		.select:hover {
			border-color: var(--muted);
		}
	}
	.select:focus-visible {
		outline: none;
		border-color: var(--border-strong);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
	@media (pointer: coarse) {
		.select {
			min-height: var(--touch-min);
		}
	}
</style>
