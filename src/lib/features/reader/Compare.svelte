<script lang="ts">
	// Original and compressed file side by side (SPEC 4, "Bandingkan"). Compressing
	// never changes page sizes, so both sides have the same layout: scrolling and zoom
	// are mirrored pixel for pixel. Shown over the Compress page so its results stay.
	import { onMount, tick } from 'svelte';
	import type { PDFDocumentProxy } from 'pdfjs-dist';
	import { ChevronLeft, ChevronRight, CircleAlert, X } from '@lucide/svelte';
	import { t } from '#lib/i18n/index.svelte.ts';
	import type { PickedFile } from '#lib/ipc/types.ts';
	import { closePdf, fileKey, openPdf, pinPdf } from '#lib/pdf/loader.ts';
	import { backLayer, IconButton } from '#lib/ui/index.ts';
	import { savedPercent } from '../compress/state.ts';
	import { formatBytes } from '../splitter/state.ts';
	import { ZOOM_PRESETS, zoomLabel, zoomPresetLabel } from './state.ts';
	import { createViewer, type Viewer } from './viewer.ts';

	interface Props {
		original: PickedFile;
		result: PickedFile;
		/** The original's password; the compressed copy keeps the same one. */
		password: string | null;
		onclose: () => void;
	}

	let { original, result, password, onclose }: Props = $props();

	type Side = { file: PickedFile; label: string };
	const sides = $derived<[Side, Side]>([
		{ file: original, label: t().reader.compare.original },
		{ file: result, label: t().reader.compare.compressed }
	]);

	let docs = $state.raw<[PDFDocumentProxy, PDFDocumentProxy] | null>(null);
	let failed = $state(false);
	let page = $state(1);
	let scale = $state(1);
	let scaleValue = $state('auto');
	const pageCount = $derived(docs?.[0].numPages ?? 0);

	const scrollers: (HTMLDivElement | null)[] = $state([null, null]);
	const inners: (HTMLDivElement | null)[] = $state([null, null]);
	let viewers: Viewer[] = [];
	let closeBtn = $state<HTMLElement | null>(null);

	onMount(() => {
		const back = document.activeElement as HTMLElement | null;
		// The back button (Android) closes Compare instead of leaving Compress.
		const layer = backLayer(() => onclose());
		layer.open();
		const files = [original.file, result.file];
		for (const f of files) pinPdf(f, true);
		Promise.all(files.map((f) => openPdf(f, password))).then(
			(d) => (docs = d as [PDFDocumentProxy, PDFDocumentProxy]),
			() => (failed = true)
		);
		void tick().then(() => closeBtn?.querySelector('button')?.focus());
		return () => {
			for (const v of viewers) v.destroy();
			viewers = [];
			for (const f of files) {
				pinPdf(f, false);
				closePdf(fileKey(f));
			}
			layer.close();
			back?.focus();
		};
	});

	// Two PDF.js viewers; the left one drives page number and zoom, scrolling is mirrored.
	$effect(() => {
		const d = docs;
		const [sa, sb] = scrollers;
		const [ia, ib] = inners;
		if (!d || !sa || !sb || !ia || !ib) return;
		const made: Viewer[] = [];
		let ready = 0;
		const each = (i: 0 | 1, container: HTMLDivElement, viewer: HTMLDivElement) =>
			createViewer({
				container,
				viewer,
				doc: d[i],
				pageColors: null,
				events: {
					onReady() {
						if (++ready === 2) for (const v of made) v.setZoom('auto');
					},
					onPage(n) {
						if (i === 0) page = n;
					},
					onScale(value, s) {
						if (i !== 0) return;
						scale = s;
						scaleValue = value;
					},
					onFind() {}
				}
			});
		made.push(each(0, sa, ia), each(1, sb, ib));
		viewers = made;

		let mirroring: HTMLElement | null = null;
		const mirror = (from: HTMLDivElement, to: HTMLDivElement) => () => {
			if (mirroring === to) return;
			mirroring = from;
			to.scrollTop = from.scrollTop;
			to.scrollLeft = from.scrollLeft;
			requestAnimationFrame(() => (mirroring = null));
		};
		const ab = mirror(sa, sb);
		const ba = mirror(sb, sa);
		sa.addEventListener('scroll', ab, { passive: true });
		sb.addEventListener('scroll', ba, { passive: true });
		return () => {
			sa.removeEventListener('scroll', ab);
			sb.removeEventListener('scroll', ba);
			for (const v of made) v.destroy();
			viewers = [];
		};
	});

	function setZoom(value: string) {
		for (const v of viewers) v.setZoom(value);
	}
	function step(dir: 1 | -1) {
		viewers[0]?.goTo(page + dir);
	}

	const zoomOptions = $derived.by(() => {
		const list: { value: string; label: string }[] = ZOOM_PRESETS.map((z) => ({
			value: z,
			label: zoomPresetLabel(z)
		}));
		if (!list.some((z) => z.value === scaleValue))
			list.push({ value: scaleValue, label: zoomLabel(scale) });
		return list;
	});

	function onkeydown(e: KeyboardEvent) {
		const typing = (e.target as HTMLElement | null)?.tagName === 'SELECT';
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onclose();
		} else if (!typing && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
			e.preventDefault();
			step(1);
		} else if (!typing && (e.key === 'ArrowLeft' || e.key === 'PageUp')) {
			e.preventDefault();
			step(-1);
		}
	}

	const saved = $derived(savedPercent(original.size, result.size));
</script>

<svelte:window {onkeydown} />

<div
	class="compare"
	role="dialog"
	aria-modal="true"
	aria-label={t().reader.compare.region(result.name)}
>
	<header class="bar">
		<div class="group">
			<p class="title">{t().reader.compare.title}</p>
			<p class="hint">{t().reader.compare.synced}</p>
		</div>
		<div class="group pager">
			<IconButton label={t().reader.prevPage} disabled={page <= 1} onclick={() => step(-1)}>
				<ChevronLeft />
			</IconButton>
			<span class="count">{page} / {pageCount || '…'}</span>
			<IconButton
				label={t().reader.nextPage}
				disabled={!pageCount || page >= pageCount}
				onclick={() => step(1)}
			>
				<ChevronRight />
			</IconButton>
		</div>
		<div class="group tools">
			<select
				class="pick"
				aria-label={t().reader.zoom}
				value={scaleValue}
				onchange={(e) => setZoom(e.currentTarget.value)}
			>
				{#each zoomOptions as z (z.value)}
					<option value={z.value}>{z.label}</option>
				{/each}
			</select>
			<span bind:this={closeBtn}>
				<IconButton label={t().reader.compare.close} onclick={onclose}><X /></IconButton>
			</span>
		</div>
	</header>

	{#if failed}
		<p class="failed" role="alert">
			<CircleAlert size={18} aria-hidden="true" />{t().reader.compare.failed}
		</p>
	{:else}
		<div class="panes">
			{#each sides as side, i (i)}
				<section class="pane" aria-label={side.label}>
					<div class="caption">
						<span class="label">{side.label}</span>
						<span class="meta">
							{formatBytes(side.file.size)}{#if i === 1 && saved > 0}, −{saved}%{/if}
						</span>
					</div>
					<div class="stage">
						{#if !docs}<p class="opening">{t().reader.compare.opening}</p>{/if}
						<div
							class="scroller pdfjs-host"
							bind:this={scrollers[i]}
							tabindex="-1"
							role="document"
							aria-label={side.file.name}
						>
							<div class="pdfViewer" bind:this={inners[i]}></div>
						</div>
					</div>
				</section>
			{/each}
		</div>
	{/if}
</div>

<style>
	.compare {
		position: fixed;
		inset: 0;
		z-index: 40;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		background: var(--desk);
	}
	.bar {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3);
		padding-top: max(var(--space-2), env(safe-area-inset-top));
		border-bottom: var(--border-w) solid var(--border);
		background: var(--bg);
	}
	.group {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}
	.tools {
		justify-content: flex-end;
	}
	.title {
		font-weight: 700;
	}
	.hint {
		overflow: hidden;
		color: var(--muted);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.count {
		min-width: 7ch;
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	.pick {
		height: var(--control-h);
		padding: 0 var(--space-2);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--fg);
		font: inherit;
		font-size: var(--text-sm);
	}

	/* The divider is the gap, so both panes are exactly the same size and fitted
	   zooms come out identical. */
	.panes {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--border-w-strong);
		min-height: 0;
		background: var(--border-strong);
	}
	.pane {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		min-width: 0;
		min-height: 0;
		background: var(--desk);
	}
	.caption {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
		background: var(--bg);
	}
	.label {
		font-weight: 650;
	}
	.meta {
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.stage {
		position: relative;
		min-height: 0;
	}
	.opening {
		padding: var(--space-4);
		color: var(--muted);
	}
	.scroller {
		position: absolute;
		inset: 0;
		overflow: auto;
		outline: none;
		color-scheme: inherit;
	}
	.compare :global(.pdfViewer) {
		--page-margin: var(--space-4) auto;
		--page-border: none;
		padding-bottom: var(--space-4);
	}
	.compare :global(.pdfViewer .page) {
		background: var(--paper);
		outline: var(--border-w) solid var(--border);
	}
	.failed {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-5);
		font-weight: 700;
	}

	/* Phones: one above the other. */
	@media (max-width: 720px) {
		.bar {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.hint,
		.pager {
			display: none;
		}
		.panes {
			grid-template-columns: 1fr;
			grid-template-rows: 1fr 1fr;
		}
	}
</style>
