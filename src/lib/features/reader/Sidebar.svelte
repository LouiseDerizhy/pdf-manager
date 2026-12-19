<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { PDFDocumentProxy } from 'pdfjs-dist';
	import { ChevronRight } from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { FileRef } from '#lib/ipc/types.ts';
	import { thumbnail } from '#lib/pdf/loader.ts';
	import type { SidebarKind } from '#lib/prefs.svelte.ts';
	import { SegmentedControl } from '#lib/ui/index.ts';
	import { flattenOutline, resolveOutline, type OutlineNode } from './outline.ts';

	interface Props {
		file: FileRef;
		doc: PDFDocumentProxy;
		page: number;
		kind: Exclude<SidebarKind, null>;
		/** Page width / height of page 1, used for thumbnail placeholders. */
		aspect: number;
		onkind: (k: Exclude<SidebarKind, null>) => void;
		ongo: (page: number) => void;
		ondest: (dest: unknown) => void;
	}

	let { file, doc, page, kind, aspect, onkind, ongo, ondest }: Props = $props();

	const THUMB_W = 120;
	const pages = $derived(Array.from({ length: doc.numPages }, (_, i) => i + 1));

	// ---- thumbnails: rendered only when scrolled into view ---------------------
	let urls = $state<Record<number, string>>({});
	let list = $state<HTMLElement | null>(null);

	function lazy(node: HTMLElement, n: number) {
		const io = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				io.disconnect();
				thumbnail(file, n, THUMB_W).then(
					(u) => (urls[n] = u),
					() => {}
				);
			},
			{ root: list, rootMargin: '400px 0px' }
		);
		io.observe(node);
		return { destroy: () => io.disconnect() };
	}

	// Keep the current page's thumbnail in view while reading.
	$effect(() => {
		if (kind !== 'thumbs' || !list) return;
		const el = list.querySelector<HTMLElement>(`[data-page="${page}"]`);
		el?.scrollIntoView({ block: 'nearest' });
	});

	// ---- outline ---------------------------------------------------------------
	let outline = $state<OutlineNode[] | null>(null);
	const open = new SvelteSet<string>();
	$effect(() => {
		const d = doc;
		outline = null;
		resolveOutline(d).then(
			(o) => {
				if (doc !== d) return;
				outline = o;
				// Top level starts expanded when it is short; long tables of contents stay folded.
				open.clear();
				if (o.length <= 12) for (const n of o) if (n.children.length) open.add(n.id);
			},
			() => (outline = [])
		);
	});
	const rows = $derived(outline ? flattenOutline(outline, open) : []);
	/** The outline entry the reader is in: the last one starting at or before this page. */
	const here = $derived.by(() => {
		let best: string | null = null;
		let bestPage = 0;
		for (const r of rows) {
			if (r.node.page !== null && r.node.page <= page && r.node.page >= bestPage) {
				best = r.node.id;
				bestPage = r.node.page;
			}
		}
		return best;
	});

	function toggle(id: string) {
		if (open.has(id)) open.delete(id);
		else open.add(id);
	}

	function treeKey(e: KeyboardEvent, node: OutlineNode) {
		if (e.key === 'ArrowRight' && node.children.length && !open.has(node.id)) {
			e.preventDefault();
			toggle(node.id);
		} else if (e.key === 'ArrowLeft' && open.has(node.id)) {
			e.preventDefault();
			toggle(node.id);
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const items = [
				...(e.currentTarget as HTMLElement).closest('ul')!.querySelectorAll('button.entry')
			];
			const i = items.indexOf(e.currentTarget as Element);
			(items[i + (e.key === 'ArrowDown' ? 1 : -1)] as HTMLElement | undefined)?.focus();
		}
	}
</script>

<aside class="side" aria-label={t().reader.sidebarRegion}>
	<div class="tabs">
		<SegmentedControl
			label={t().reader.sidebar}
			value={kind}
			options={[
				{ value: 'thumbs', label: t().reader.tabPages },
				{ value: 'outline', label: t().reader.tabContents }
			]}
			onchange={onkind}
		/>
	</div>

	{#if kind === 'thumbs'}
		<ol class="thumbs" bind:this={list} aria-label={t().reader.tabPages}>
			{#each pages as n (n)}
				<li data-page={n}>
					<button
						type="button"
						class="thumb"
						aria-current={n === page ? 'page' : undefined}
						aria-label={t().reader.pageN(n)}
						onclick={() => ongo(n)}
					>
						<span class="paper" style:aspect-ratio={aspect} use:lazy={n}>
							{#if urls[n]}<img src={urls[n]} alt="" />{/if}
						</span>
						<span class="num">{n}</span>
					</button>
				</li>
			{/each}
		</ol>
	{:else if outline === null}
		<p class="note">{t().reader.readingToc}</p>
	{:else if !outline.length}
		<p class="note">{t().reader.noToc}</p>
	{:else}
		<ul class="tree" role="tree" aria-label={t().reader.tabContents}>
			{#each rows as { node, depth } (node.id)}
				<li
					role="treeitem"
					aria-level={depth + 1}
					aria-expanded={node.children.length ? open.has(node.id) : undefined}
					aria-selected={node.id === here}
					style:--depth={depth}
				>
					{#if node.children.length}
						<button
							type="button"
							class="twist"
							class:open={open.has(node.id)}
							tabindex="-1"
							aria-label={open.has(node.id) ? t().reader.collapse : t().reader.expand}
							onclick={() => toggle(node.id)}
						>
							<ChevronRight size={14} />
						</button>
					{:else}
						<span class="twist" aria-hidden="true"></span>
					{/if}
					<button
						type="button"
						class="entry"
						class:here={node.id === here}
						disabled={node.dest === null}
						onclick={() => ondest(node.dest)}
						onkeydown={(e) => treeKey(e, node)}
					>
						<span class="title">{node.title}</span>
						{#if node.page !== null}<span class="pg">{node.page}</span>{/if}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</aside>

<style>
	.side {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		width: 220px;
		min-height: 0;
		border-right: var(--border-w) solid var(--border);
		background: var(--bg);
	}
	.tabs {
		padding: var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
	}
	.tabs :global(.seg) {
		width: 100%;
	}
	.note {
		padding: var(--space-4);
		color: var(--muted);
		font-size: var(--text-sm);
	}

	.thumbs {
		display: grid;
		align-content: start;
		gap: var(--space-4);
		margin: 0;
		padding: var(--space-4) var(--space-3);
		overflow-y: auto;
		list-style: none;
	}
	.thumb {
		display: grid;
		justify-items: center;
		gap: var(--space-1);
		width: 100%;
		padding: var(--space-1);
		border: var(--border-w) solid transparent;
		border-radius: var(--radius);
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.thumb:hover {
		border-color: var(--border);
	}
	.paper {
		display: block;
		width: 120px;
		max-height: 200px;
		overflow: hidden;
		background: var(--paper);
		outline: var(--border-w) solid var(--border);
		border-radius: var(--radius-sheet);
	}
	.paper img {
		display: block;
		width: 100%;
	}
	.num {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	.thumb[aria-current='page'] {
		color: var(--fg);
	}
	.thumb[aria-current='page'] .paper {
		outline: var(--border-w-strong) solid var(--border-strong);
		outline-offset: 2px;
	}
	.thumb[aria-current='page'] .num {
		padding: 0 var(--space-1);
		border-radius: var(--radius-sheet);
		background: var(--fg);
		color: var(--bg);
		font-weight: 700;
	}

	.tree {
		margin: 0;
		padding: var(--space-2) 0;
		overflow-y: auto;
		list-style: none;
	}
	.tree li {
		display: flex;
		align-items: flex-start;
		padding-left: calc(var(--space-2) + var(--depth) * var(--space-3));
	}
	.twist {
		display: grid;
		flex: none;
		place-items: center;
		width: 20px;
		height: 28px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.twist :global(svg) {
		transition: transform var(--dur) var(--ease);
	}
	.twist.open :global(svg) {
		transform: rotate(90deg);
	}
	.entry {
		display: flex;
		flex: 1;
		gap: var(--space-2);
		min-width: 0;
		padding: 5px var(--space-2) 5px 0;
		border: 0;
		background: none;
		color: var(--fg-soft);
		font-size: var(--text-sm);
		line-height: 1.35;
		text-align: left;
		cursor: pointer;
	}
	.entry:hover .title {
		text-decoration: underline;
	}
	.entry:disabled {
		color: var(--muted);
		cursor: default;
	}
	.entry.here {
		color: var(--fg);
		font-weight: 700;
	}
	.title {
		flex: 1;
		overflow-wrap: anywhere;
	}
	.pg {
		flex: none;
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.6;
	}
</style>
