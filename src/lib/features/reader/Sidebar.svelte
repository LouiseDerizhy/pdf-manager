<script lang="ts">
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { PDFDocumentProxy } from 'pdfjs-dist';
	import { BookmarkCheck, ChevronRight, Trash2 } from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { FileRef } from '#lib/ipc/types.ts';
	import { thumbnail } from '#lib/pdf/loader.ts';
	import type { SidebarKind } from '#lib/prefs.svelte.ts';
	import { SegmentedControl } from '#lib/ui/index.ts';
	import type { Mark } from './marks.ts';
	import { flattenOutline, resolveOutline, type OutlineNode } from './outline.ts';

	interface Props {
		file: FileRef;
		doc: PDFDocumentProxy;
		page: number;
		kind: Exclude<SidebarKind, null>;
		/** Page width / height of page 1, used for thumbnail placeholders. */
		aspect: number;
		/** Personal bookmarks of this file, sorted by page. */
		marks: Mark[];
		onkind: (k: Exclude<SidebarKind, null>) => void;
		ongo: (page: number) => void;
		ondest: (dest: unknown) => void;
		onnote: (page: number, text: string) => void;
		onunmark: (page: number) => void;
	}

	let { file, doc, page, kind, aspect, marks, onkind, ongo, ondest, onnote, onunmark }: Props =
		$props();
	const markedPages = $derived(new Set(marks.map((m) => m.page)));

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
				{ value: 'outline', label: t().reader.tabContents },
				{ value: 'marks', label: t().reader.tabMarks }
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
						aria-label={markedPages.has(n) ? t().reader.pageMarked(n) : t().reader.pageN(n)}
						onclick={() => ongo(n)}
					>
						<span class="paper" style:aspect-ratio={aspect} use:lazy={n}>
							{#if urls[n]}<img src={urls[n]} alt="" />{/if}
						</span>
						<span class="num">{n}</span>
						{#if markedPages.has(n)}
							<span class="flag" aria-hidden="true"><BookmarkCheck size={14} /></span>
						{/if}
					</button>
				</li>
			{/each}
		</ol>
	{:else if kind === 'marks'}
		<div class="marks">
			{#if marks.length}
				<ol>
					{#each marks as m (m.page)}
						<li class:here={m.page === page}>
							<div class="mark-head">
								<button type="button" class="mark-go" onclick={() => ongo(m.page)}>
									{t().reader.pageN(m.page)}
								</button>
								<button
									type="button"
									class="mark-x"
									aria-label={t().reader.removeMark(m.page)}
									title={t().reader.removeMark(m.page)}
									onclick={() => onunmark(m.page)}
								>
									<Trash2 size={14} />
								</button>
							</div>
							<textarea
								class="note-field"
								rows="2"
								aria-label={t().reader.noteFor(m.page)}
								placeholder={t().reader.notePlaceholder}
								value={m.note}
								oninput={(e) => onnote(m.page, e.currentTarget.value)}></textarea>
						</li>
					{/each}
				</ol>
			{:else}
				<p class="note">{t().reader.noMarks}</p>
			{/if}
			<p class="note local">{t().reader.marksLocal}</p>
		</div>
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
		width: 260px;
		min-height: 0;
		border-right: var(--border-w) solid var(--border);
		background: var(--bg);
	}
	.tabs {
		padding: var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
	}
	.tabs :global(.seg) {
		display: flex;
		width: 100%;
	}
	/* Three tabs share the width; tighter padding keeps each label on one line. */
	.tabs :global(.seg button) {
		flex: 1 1 auto;
		padding-inline: var(--space-2);
		white-space: nowrap;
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
	@media (hover: hover) {
		.thumb:hover {
			border-color: var(--border);
		}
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
	.thumb {
		position: relative;
	}
	.flag {
		position: absolute;
		top: var(--space-2);
		right: var(--space-3);
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: var(--radius-sheet);
		background: var(--fg);
		color: var(--bg);
	}

	/* ---- bookmarks and notes ------------------------------------------------- */
	.marks {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}
	.marks ol {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: var(--space-3);
		list-style: none;
	}
	.marks li {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-2);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
	}
	.marks li.here {
		border: var(--border-w-strong) solid var(--border-strong);
	}
	.mark-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.mark-go {
		padding: 2px 0;
		border: 0;
		background: none;
		color: var(--fg);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		font-weight: 700;
		cursor: pointer;
	}
	@media (hover: hover) {
		.mark-go:hover {
			text-decoration: underline;
		}
	}
	.mark-x {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sheet);
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	@media (hover: hover) {
		.mark-x:hover {
			background: var(--fg);
			color: var(--bg);
		}
	}
	.note-field {
		width: 100%;
		min-height: 2.6em;
		padding: var(--space-1) var(--space-2);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-sheet);
		background: var(--surface);
		color: var(--fg);
		font: inherit;
		font-size: var(--text-sm);
		line-height: 1.4;
		resize: vertical;
	}
	.note-field::placeholder {
		color: var(--muted);
	}
	.note.local {
		margin-top: auto;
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
	@media (hover: hover) {
		.entry:hover .title {
			text-decoration: underline;
		}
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
