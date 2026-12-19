<script lang="ts">
	import { CircleAlert, CircleCheck, Info, X } from '@lucide/svelte';
	import { t as tr } from '#lib/i18n/index.svelte.ts';
	import { toasts } from './toasts.svelte.ts';
</script>

<div class="region" aria-live="polite" aria-relevant="additions">
	{#each toasts.items as t (t.id)}
		<div class="toast {t.kind}" role={t.kind === 'error' ? 'alert' : 'status'}>
			{#if t.kind === 'error'}
				<CircleAlert size={18} strokeWidth={2.5} aria-hidden="true" />
			{:else if t.kind === 'success'}
				<CircleCheck size={18} aria-hidden="true" />
			{:else}
				<Info size={18} aria-hidden="true" />
			{/if}
			<p class="msg">{t.message}</p>
			{#if t.action}
				<button
					class="act"
					type="button"
					onclick={() => {
						t.action?.run();
						toasts.dismiss(t.id);
					}}
				>
					{t.action.label}
				</button>
			{/if}
			<button
				class="close"
				type="button"
				aria-label={tr().common.dismiss}
				onclick={() => toasts.dismiss(t.id)}
			>
				<X size={16} />
			</button>
		</div>
	{/each}
</div>

<style>
	.region {
		position: fixed;
		right: var(--space-4);
		bottom: var(--space-4);
		z-index: 100;
		display: grid;
		gap: var(--space-2);
		width: min(400px, calc(100vw - 2 * var(--space-4)));
	}
	.toast {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-3);
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--fg);
		color: var(--bg);
		animation: in var(--dur) var(--ease);
	}
	.toast.error {
		background: var(--bg);
		color: var(--fg);
		border-width: var(--border-w-strong);
	}
	.toast.error .msg {
		font-weight: 700;
	}
	.toast :global(svg) {
		flex: none;
		margin-top: 1px;
	}
	.msg {
		flex: 1;
		font-size: var(--text-sm);
	}
	.act,
	.close {
		flex: none;
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
		font-size: var(--text-sm);
		font-weight: 650;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.close {
		display: grid;
		place-items: center;
		text-decoration: none;
	}
	@media (max-width: 720px) {
		.region {
			bottom: calc(var(--bottomnav-h) + var(--space-3));
		}
	}
	@keyframes in {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}
</style>
