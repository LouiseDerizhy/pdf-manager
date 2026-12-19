<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	interface Props extends HTMLButtonAttributes {
		variant?: 'primary' | 'secondary' | 'ghost';
		size?: 'sm' | 'md';
		children: Snippet;
	}

	let { variant = 'secondary', size = 'md', type = 'button', children, ...rest }: Props = $props();
</script>

<button class="btn {variant} {size}" {type} {...rest}>
	{@render children()}
</button>

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		height: var(--control-h);
		padding: 0 var(--space-4);
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--fg);
		font-weight: 550;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background var(--dur) var(--ease),
			color var(--dur) var(--ease);
	}
	.btn.sm {
		height: 28px;
		padding: 0 var(--space-3);
		font-size: var(--text-sm);
	}
	.primary {
		background: var(--fg);
		color: var(--bg);
	}
	@media (hover: hover) {
		.primary:hover:not(:disabled) {
			background: var(--fg-soft);
			border-color: var(--fg-soft);
		}
	}
	@media (hover: hover) {
		.secondary:hover:not(:disabled) {
			background: var(--surface);
		}
	}
	.ghost {
		border-color: transparent;
	}
	@media (hover: hover) {
		.ghost:hover:not(:disabled) {
			background: var(--surface);
		}
	}
	.btn:active:not(:disabled) {
		transform: translateY(1px);
	}
	.btn:disabled {
		cursor: not-allowed;
		border-style: dashed;
		border-color: var(--border);
		background: var(--bg);
		color: var(--muted);
	}
	@media (pointer: coarse) {
		.btn {
			min-height: var(--touch-min);
		}
	}
</style>
