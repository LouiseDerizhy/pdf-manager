<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.ts';
	import { Scissors } from '@lucide/svelte';
	import type { FileRef, PageInfo } from '#lib/ipc/types.ts';
	import Thumb from '#lib/pdf/Thumb.svelte';

	interface Props {
		file: FileRef;
		pages: PageInfo[];
		/** Output index per page (null = not in any output). */
		groups: (number | null)[];
		/** Show clickable cut points between pages ("Cut after" mode). */
		cutting: boolean;
		cuts: Set<number>;
		oncut: (afterPage: number) => void;
	}

	let { file, pages, groups, cutting, cuts, oncut }: Props = $props();
	const WIDTH = 88;
</script>

<ol class="strip" aria-label={t().split.stripLabel}>
	{#each pages as p, i (p.number)}
		{@const g = groups[i] ?? null}
		{@const next = groups[i + 1] ?? null}
		<li class="page" class:out={g === null}>
			<Thumb {file} page={p.number} width={WIDTH} aspect={p.width / p.height} />
			<span class="label mono">
				<span>{p.number}</span>
				{#if g !== null}<span class="badge" title={t().split.fileN(g + 1)}>{g + 1}</span>{/if}
			</span>
		</li>
		{#if i < pages.length - 1}
			{#if cutting}
				<li class="gap">
					<button
						type="button"
						class="cut"
						class:on={cuts.has(p.number)}
						aria-pressed={cuts.has(p.number)}
						aria-label={t().split.cutAfterPage(p.number)}
						title={t().split.cutAfterPage(p.number)}
						onclick={() => oncut(p.number)}
					>
						<Scissors size={14} />
					</button>
				</li>
			{:else if g !== null && next !== null && g !== next}
				<li class="gap boundary" aria-hidden="true"></li>
			{/if}
		{/if}
	{/each}
</ol>

<style>
	.strip {
		display: flex;
		flex-wrap: wrap;
		/* Long documents scroll inside the strip, so the options below stay close. */
		max-height: min(560px, 60vh);
		overflow-y: auto;
		overscroll-behavior: contain;
		padding-right: var(--space-2);
		align-items: flex-start;
		gap: var(--space-3) var(--space-1);
		margin: 0;
		padding-left: 0;
		padding-top: 0;
		padding-bottom: 0;
		list-style: none;
	}
	.page {
		display: grid;
		gap: var(--space-1);
		justify-items: center;
		transition: opacity var(--dur) var(--ease);
	}
	.page.out {
		opacity: 0.35;
	}
	.label {
		display: flex;
		gap: var(--space-1);
		align-items: center;
		font-size: var(--text-xs);
		color: var(--muted);
	}
	.badge {
		min-width: 16px;
		padding: 0 4px;
		border-radius: 3px;
		background: var(--fg);
		color: var(--bg);
		text-align: center;
		font-weight: 700;
	}
	.gap {
		align-self: stretch;
		display: grid;
		place-items: center;
		width: 12px;
	}
	/* A thick rule between pages that end up in different files. */
	.gap.boundary::before {
		content: '';
		width: var(--border-w-strong);
		height: 70%;
		background: var(--fg);
	}
	.gap:has(.cut) {
		width: 24px;
	}
	.cut {
		display: grid;
		place-items: center;
		width: 22px;
		height: 60%;
		min-height: 44px;
		padding: 0;
		border: var(--border-w) dashed var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--muted);
		cursor: pointer;
	}
	@media (hover: hover) {
		.cut:hover {
			border-color: var(--fg);
			color: var(--fg);
		}
	}
	.cut.on {
		border: var(--border-w) solid var(--fg);
		background: var(--fg);
		color: var(--bg);
	}
</style>
