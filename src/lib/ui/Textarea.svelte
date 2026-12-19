<script lang="ts">
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import Field from './Field.svelte';

	interface Props extends Omit<HTMLTextareaAttributes, 'value'> {
		label: string;
		id: string;
		value?: string;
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
		rows = 8,
		...rest
	}: Props = $props();
</script>

<Field {label} {id} {hint} {error}>
	<textarea
		{id}
		class="textarea"
		class:mono
		class:invalid={!!error}
		aria-invalid={!!error}
		aria-describedby={error || hint ? `${id}-msg` : undefined}
		spellcheck="false"
		{rows}
		bind:value
		{...rest}></textarea>
</Field>

<style>
	.textarea {
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		line-height: 1.6;
		resize: vertical;
		tab-size: 4;
	}
	@media (hover: hover) {
		.textarea:hover {
			border-color: var(--muted);
		}
	}
	.textarea:focus-visible {
		outline: none;
		border-color: var(--border-strong);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
	.textarea.invalid {
		border: var(--border-w-strong) dashed var(--border-strong);
	}
</style>
