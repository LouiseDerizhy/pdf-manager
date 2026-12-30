<script lang="ts">
	import { CircleAlert } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { reportText } from '#lib/errors/report.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { hideSplash } from '#lib/splash.ts';
	import { Button, toasts } from '#lib/ui/index.ts';
	import { onMount } from 'svelte';

	// The layout may not have mounted (it is what failed): never leave the error covered.
	onMount(() => hideSplash());

	const m = $derived(t().common.errorPage);
	const missing = $derived(page.status === 404);
	const detail = $derived(page.error?.detail);
	const stack = $derived(page.error?.stack);

	async function copy() {
		const text = reportText({
			status: page.status,
			path: page.url.pathname,
			version: __APP_VERSION__,
			detail: detail ?? page.error?.message,
			stack
		});
		try {
			await navigator.clipboard.writeText(text);
			toasts.push('success', m.copied);
		} catch {
			toasts.push('error', t().common.copyFailed);
		}
	}
</script>

<section class="error" aria-labelledby="error-h">
	<p class="status mono">{m.status(page.status)}</p>
	<h1 id="error-h">
		{#if !missing}<CircleAlert size={28} aria-hidden="true" />{/if}
		{missing ? m.notFound : m.failed}
	</h1>
	<p class="text">{missing ? m.notFoundText : m.failedText}</p>

	{#if !missing && detail}
		<p class="detail mono" data-testid="error-detail">{detail}</p>
		{#if stack}
			<details>
				<summary>{m.details}</summary>
				<pre class="mono">{stack}</pre>
			</details>
		{/if}
	{/if}

	<div class="actions">
		{#if !missing}
			<Button variant="primary" onclick={() => location.reload()}>{m.reload}</Button>
		{/if}
		<Button onclick={() => goto(resolve('/split'))}>{m.goHome}</Button>
		{#if !missing}
			<Button variant="ghost" onclick={copy}>{m.copy}</Button>
		{/if}
	</div>
</section>

<style>
	.error {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		max-width: 720px;
		padding: var(--space-6) 0;
	}
	.status {
		color: var(--muted);
		font-size: var(--text-sm);
	}
	h1 {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-xl);
		font-weight: 750;
	}
	.text {
		max-width: 60ch;
		color: var(--muted);
	}
	.detail {
		width: 100%;
		padding: var(--space-3);
		border: var(--border-w-strong) solid var(--border-strong);
		border-radius: var(--radius);
		font-size: var(--text-sm);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	details {
		width: 100%;
	}
	summary {
		cursor: pointer;
		font-size: var(--text-sm);
		font-weight: 600;
	}
	pre {
		margin: var(--space-2) 0 0;
		padding: var(--space-3);
		max-height: 40vh;
		overflow: auto;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		font-size: var(--text-xs);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}
</style>
