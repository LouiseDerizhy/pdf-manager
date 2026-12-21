<script lang="ts">
	import { X } from '@lucide/svelte';
	import { fileKey } from '#lib/ipc/fileref.ts';
	import type { FileRef } from '#lib/ipc/types.ts';
	import type { RecentFile } from '#lib/prefs.svelte.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { IconButton } from '#lib/ui/index.ts';
	import { openedLabel, readingPosition } from './state.ts';

	interface Props {
		items: RecentFile[];
		onopen: (r: RecentFile) => void;
		onforget: (f: FileRef) => void;
	}

	let { items, onopen, onforget }: Props = $props();

	const where = (r: RecentFile) =>
		r.file.kind === 'path' ? r.file.path.replace(/[\\/][^\\/]*$/, '') : '';
</script>

{#if items.length}
	<section class="recent" aria-labelledby="recent-h">
		<h2 id="recent-h">{t().reader.recent}</h2>
		<ul>
			{#each items as r (fileKey(r.file))}
				<li>
					<button type="button" class="open" onclick={() => onopen(r)} title={where(r) || r.name}>
						<span class="name">{r.name}</span>
						<span class="meta">
							<span>{readingPosition(r.page, r.pageCount)}</span>
							<span class="when">{openedLabel(r.openedAt)}</span>
						</span>
						<span
							class="rule"
							aria-hidden="true"
							style:--p={r.pageCount > 1 ? (r.page - 1) / (r.pageCount - 1) : 1}
						></span>
					</button>
					<IconButton label={t().reader.removeRecent(r.name)} onclick={() => onforget(r.file)}>
						<X />
					</IconButton>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.recent {
		display: grid;
		gap: var(--space-3);
		max-width: 720px;
	}
	h2 {
		font-size: var(--text-lg);
		font-weight: 700;
	}
	ul {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: var(--border-w) solid var(--border);
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		border-bottom: var(--border-w) solid var(--border);
	}
	.open {
		position: relative;
		display: grid;
		flex: 1;
		gap: 2px;
		min-width: 0;
		padding: var(--space-3) var(--space-2);
		border: 0;
		background: none;
		color: var(--fg);
		text-align: left;
		cursor: pointer;
	}
	@media (hover: hover) {
		.open:hover {
			background: var(--surface);
		}
	}
	.name {
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		display: flex;
		gap: var(--space-3);
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.when {
		margin-left: auto;
	}
	/* How far in: the same rule as the Reader toolbar. */
	.rule {
		position: absolute;
		bottom: calc(-1 * var(--border-w));
		left: 0;
		width: calc(var(--p) * 100%);
		height: var(--border-w-strong);
		background: var(--fg);
	}
</style>
