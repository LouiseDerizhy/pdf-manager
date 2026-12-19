<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	interface Props extends HTMLButtonAttributes {
		/** Accessible name; also shown as tooltip. Required because the button has no text. */
		label: string;
		pressed?: boolean;
		children: Snippet;
	}

	let { label, pressed, type = 'button', children, ...rest }: Props = $props();
</script>

<button class="icon-btn" {type} aria-label={label} title={label} aria-pressed={pressed} {...rest}>
	{@render children()}
</button>

<style>
	.icon-btn {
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
		.icon-btn:hover:not(:disabled) {
			background: var(--surface);
			border-color: var(--border);
		}
	}
	.icon-btn[aria-pressed='true'] {
		background: var(--fg);
		color: var(--bg);
	}
	.icon-btn:disabled {
		color: var(--muted);
		cursor: not-allowed;
	}
	.icon-btn :global(svg) {
		width: 18px;
		height: 18px;
	}
	@media (pointer: coarse) {
		.icon-btn {
			width: var(--touch-min);
			height: var(--touch-min);
		}
	}
</style>
