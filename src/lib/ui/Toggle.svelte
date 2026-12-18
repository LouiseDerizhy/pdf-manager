<script lang="ts">
	interface Props {
		label: string;
		checked?: boolean;
		id: string;
		hint?: string;
		disabled?: boolean;
	}

	let { label, checked = $bindable(false), id, hint, disabled = false }: Props = $props();
</script>

<div class="toggle-row">
	<button
		{id}
		type="button"
		role="switch"
		class="switch"
		aria-checked={checked}
		aria-label={label}
		aria-describedby={hint ? `${id}-hint` : undefined}
		{disabled}
		onclick={() => (checked = !checked)}
	>
		<span class="knob"></span>
	</button>
	<label for={id} class="text">
		<span class="label">{label}</span>
		{#if hint}<span class="hint" id="{id}-hint">{hint}</span>{/if}
	</label>
</div>

<style>
	.toggle-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
	}
	.switch {
		flex: none;
		position: relative;
		width: 32px;
		height: 18px;
		margin-top: 1px;
		padding: 0;
		border: var(--border-w) solid var(--border-strong);
		border-radius: 9px;
		background: var(--bg);
		cursor: pointer;
		transition: background var(--dur) var(--ease);
	}
	.knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--fg);
		transition:
			transform var(--dur) var(--ease),
			background var(--dur) var(--ease);
	}
	.switch[aria-checked='true'] {
		background: var(--fg);
	}
	.switch[aria-checked='true'] .knob {
		transform: translateX(14px);
		background: var(--bg);
	}
	.switch:disabled {
		border-style: dashed;
		border-color: var(--muted);
		cursor: not-allowed;
	}
	.text {
		display: grid;
		cursor: pointer;
	}
	.label {
		font-weight: 550;
	}
	.hint {
		font-size: var(--text-xs);
		color: var(--muted);
	}
</style>
