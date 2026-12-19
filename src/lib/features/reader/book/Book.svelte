<script lang="ts">
	import { onMount } from 'svelte';
	import type { PDFDocumentProxy } from 'pdfjs-dist';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { createFlipEngine, type FlipEngine } from './FlipEngine.ts';
	import { createPageImages, type PageColors, type PageImages } from './pages.ts';
	import { renderOrder, spreadLabel, type BookOrientation } from './spreads.ts';

	interface Props {
		doc: PDFDocumentProxy;
		/** 1-based page to open at. */
		start: number;
		/** Width / height of the first page: the book's proportions. */
		aspect: number;
		/** Night pages, or null for the document's own colours. */
		colors: PageColors | null;
		onpage: (page: number) => void;
	}

	let { doc, start, aspect, colors, onpage }: Props = $props();

	/** Below two pages of this width the book shows one page at a time. */
	const MIN_PAGE_WIDTH = 280;

	let host = $state<HTMLDivElement | null>(null);
	let current = $state(0);
	let orientation = $state<BookOrientation>('landscape');
	let engine: FlipEngine | null = null;
	let images: PageImages | null = null;

	export function next() {
		engine?.next();
	}
	export function prev() {
		engine?.prev();
	}
	export function focus() {
		host?.focus();
	}
	/** Show page `n` (1-based). */
	export function go(n: number) {
		engine?.go(n - 1);
	}

	/** CSS size of one page as page-flip lays it out inside the host. */
	function pageSize(el: HTMLElement): [number, number] {
		const block = el.querySelector<HTMLElement>('.stf__block') ?? el;
		const bw = block.offsetWidth;
		const bh = block.offsetHeight;
		let w = orientation === 'portrait' ? bw : bw / 2;
		let h = w / aspect;
		if (h > bh) {
			h = bh;
			w = h * aspect;
		}
		return [w, h];
	}

	function refresh() {
		if (!host || !images) return;
		const [w, h] = pageSize(host);
		images.want(renderOrder(current, doc.numPages, orientation), w, h);
	}

	onMount(() => {
		const el = host!;
		const n = doc.numPages;
		const imgs: HTMLImageElement[] = [];
		const leaves: HTMLElement[] = [];
		for (let i = 0; i < n; i++) {
			const leaf = document.createElement('div');
			leaf.className = 'leaf';
			leaf.dataset.page = String(i + 1);
			const img = document.createElement('img');
			img.alt = t().reader.pageN(i + 1);
			img.decoding = 'async';
			img.draggable = false;
			const num = document.createElement('span');
			num.className = 'num';
			num.textContent = String(i + 1);
			num.setAttribute('aria-hidden', 'true');
			leaf.append(num, img);
			imgs.push(img);
			leaves.push(leaf);
		}
		current = Math.min(Math.max(0, start - 1), n - 1);
		images = createPageImages(doc, imgs, colors);
		const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const e = createFlipEngine(el, {
			pages: leaves,
			pageWidth: aspect * 1000,
			pageHeight: 1000,
			startPage: current,
			minPageWidth: MIN_PAGE_WIDTH,
			reducedMotion: reduced,
			onFlip(p) {
				current = p;
				refresh();
				onpage(p + 1);
			},
			onOrientation(o) {
				orientation = o;
				refresh();
			}
		});
		engine = e;
		orientation = e.orientation;
		current = e.page;
		refresh();

		// The Reader's sidebar changes the stage size without a window resize.
		const ro = new ResizeObserver(() => {
			e.resize();
			orientation = e.orientation;
			refresh();
		});
		ro.observe(el);
		return () => {
			ro.disconnect();
			images?.destroy();
			images = null;
			e.destroy();
			engine = null;
		};
	});

	const label = $derived(spreadLabel(current, doc.numPages, orientation));
</script>

<div class="desk">
	<div
		class="book"
		bind:this={host}
		role="document"
		aria-roledescription="book"
		aria-label={t().reader.bookRegion(label, doc.numPages)}
		tabindex="-1"
	></div>
</div>

<style>
	.desk {
		position: absolute;
		inset: 0;
		padding: var(--space-5) var(--space-4);
		overflow: hidden;
	}
	.book {
		position: relative;
		width: 100%;
		height: 100%;
		outline: none;
	}
	/* page-flip builds its own wrapper inside the host; make it fill the host so the
	   book is fitted to the available height as well as the width. */
	.book :global(.stf__wrapper) {
		height: 100%;
	}
	.book :global(.leaf) {
		overflow: hidden;
		background: var(--paper);
		box-shadow: inset 0 0 0 var(--border-w) var(--border);
	}
	.book :global(.leaf img) {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		user-select: none;
	}
	/* Shown until the page image arrives (and for pages outside the render window). */
	.book :global(.leaf .num) {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: var(--text-lg);
		font-variant-numeric: tabular-nums;
	}
	.book :global(.leaf img[src]) {
		background: var(--paper);
	}
	:global(.night) .book :global(.leaf) {
		background: var(--night-paper);
	}
	:global(.night) .book :global(.leaf img[src]) {
		background: var(--night-paper);
	}
</style>
