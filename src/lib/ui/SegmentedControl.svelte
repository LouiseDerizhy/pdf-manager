<script lang="ts" generics="T extends string">
	interface Props {
		label: string;
		value: T;
		options: { value: T; label: string }[];
		onchange?: (value: T) => void;
	}

	let { label, value = $bindable(), options, onchange }: Props = $props();

	let buttons: HTMLButtonElement[] = $state([]);

	function select(v: T) {
		value = v;
		onchange?.(v);
	}

	// Roving tabindex with arrow keys, as in the WAI-ARIA radio group pattern.
	function onkeydown(e: KeyboardEvent, i: number) {
		const dir =
			e.key === 'ArrowRight' || e.key === 'ArrowDown'
				? 1
				: e.key === 'ArrowLeft' || e.key === 'ArrowUp'
					? -1
					: 0;
		if (!dir) return;
		e.preventDefault();
		const next = (i + dir + options.length) % options.length;
		const opt = options[next];
		if (!opt) return;
		select(opt.value);
		buttons[next]?.focus();
	}
</script>

<div class="seg" role="radiogroup" aria-label={label}>
	{#each options as opt, i (opt.value)}
		<button
			bind:this={buttons[i]}
			type="button"
			role="radio"
			aria-checked={value === opt.value}
			tabindex={value === opt.value ? 0 : -1}
			class:active={value === opt.value}
			onclick={() => select(opt.value)}
			onkeydown={(e) => onkeydown(e, i)}
		>
			{opt.label}
		</button>
	{/each}
</div>

<style>
	.seg {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 2px;
		padding: 2px;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
		background: var(--surface);
	}
	button {
		height: 28px;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: calc(var(--radius-lg) - 2px);
		background: transparent;
		color: var(--fg-soft);
		font-size: var(--text-sm);
		font-weight: 500;
		cursor: pointer;
		transition:
			background var(--dur) var(--ease),
			color var(--dur) var(--ease);
	}
	@media (hover: hover) {
		button:hover:not(.active) {
			color: var(--fg);
			background: var(--surface-2);
		}
	}
	button.active {
		background: var(--fg);
		color: var(--bg);
		font-weight: 650;
	}
	@media (pointer: coarse) {
		button {
			min-height: 40px;
		}
	}
</style>
