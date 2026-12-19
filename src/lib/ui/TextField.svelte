<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Field from './Field.svelte';

	interface Props extends Omit<HTMLInputAttributes, 'value'> {
		label: string;
		id: string;
		value?: string | number | null;
		hint?: string;
		error?: string | null;
		mono?: boolean;
	}

	let {
		label,
		id,
		value = $bindable(''),
		hint,
		error = null,
		mono = false,
		...rest
	}: Props = $props();
</script>

<Field {label} {id} {hint} {error}>
	<input
		{id}
		class="input"
		class:mono
		class:invalid={!!error}
		aria-invalid={!!error}
		aria-describedby={error || hint ? `${id}-msg` : undefined}
		bind:value
		{...rest}
	/>
</Field>

<style>
	.input {
		height: var(--control-h);
		width: 100%;
		padding: 0 var(--space-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		transition: border-color var(--dur) var(--ease);
	}
	@media (hover: hover) {
		.input:hover {
			border-color: var(--muted);
		}
	}
	.input:focus-visible {
		outline: none;
		border-color: var(--border-strong);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
	.input.invalid {
		border: var(--border-w-strong) solid var(--border-strong);
		border-style: dashed;
	}
	.input::placeholder {
		color: var(--muted);
	}
	@media (pointer: coarse) {
		.input {
			min-height: var(--touch-min);
		}
	}
</style>
