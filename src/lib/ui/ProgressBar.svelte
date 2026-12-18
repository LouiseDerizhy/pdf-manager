<script lang="ts">
	interface Props {
		/** 0..1, or null for indeterminate. */
		value: number | null;
		label: string;
		detail?: string;
	}

	let { value, label, detail }: Props = $props();
	const pct = $derived(value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100));
</script>

<div class="progress">
	<div class="meta">
		<span class="label">{label}</span>
		<span class="mono pct">{pct === null ? '' : `${pct}%`}</span>
	</div>
	<div
		class="track"
		role="progressbar"
		aria-label={label}
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuenow={pct ?? undefined}
		aria-valuetext={detail}
	>
		<div
			class="fill"
			class:indeterminate={pct === null}
			style:width={pct === null ? '30%' : `${pct}%`}
		></div>
	</div>
	{#if detail}<p class="detail">{detail}</p>{/if}
</div>

<style>
	.progress {
		display: grid;
		gap: var(--space-1);
	}
	.meta {
		display: flex;
		justify-content: space-between;
		font-size: var(--text-sm);
	}
	.label {
		font-weight: 600;
	}
	.pct,
	.detail {
		color: var(--muted);
		font-size: var(--text-xs);
	}
	.track {
		height: 6px;
		border: var(--border-w) solid var(--border-strong);
		border-radius: 3px;
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--fg);
		transition: width var(--dur) var(--ease);
	}
	.indeterminate {
		animation: slide 1.2s var(--ease) infinite;
	}
	@keyframes slide {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(340%);
		}
	}
</style>
