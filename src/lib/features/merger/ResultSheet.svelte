<script lang="ts">
	// Contact sheet of the merged document: every output page at its real
	// proportions, with the source page placed, scaled and turned as the plan says.
	import type { FileRef, MergePlan, PdfInfo } from '#lib/ipc/types.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import Thumb from '#lib/pdf/Thumb.svelte';
	import { sheetGeometry } from './state.ts';

	interface Props {
		plan: MergePlan;
		/** Per input file (plan file index): where to read it and its page info. */
		sources: { file: FileRef; info: PdfInfo }[];
		/** Sheet height in CSS px. */
		height?: number;
	}

	let { plan, sources, height = 112 }: Props = $props();

	const pages = $derived(
		plan.pages.map((p, i) => {
			const src = p.file !== null ? sources[p.file] : undefined;
			const info = src?.info.pages[p.page - 1];
			return { p, i, src, g: sheetGeometry(p, info?.rotate ?? 0, height) };
		})
	);
</script>

<ol class="sheets" aria-label={t().merge.sheetLabel}>
	{#each pages as { p, i, src, g } (i)}
		<li class="item">
			<div
				class="sheet"
				class:blank={!src}
				style:width="{g.sheet.width}px"
				style:height="{g.sheet.height}px"
				title={src
					? t().merge.sheetPage(i + 1, p.page, plan.files[p.file ?? 0]?.name ?? '', !!p.autoRotated)
					: t().merge.sheetBlank(i + 1)}
			>
				{#if src}
					<div
						class="clip"
						style:left="{g.clip.left}px"
						style:top="{g.clip.top}px"
						style:width="{g.clip.width}px"
						style:height="{g.clip.height}px"
					>
						<div
							class="content"
							class:placed={!!p.placement}
							style:width="{g.content.width}px"
							style:height="{g.content.height}px"
							style:left="{g.content.cx - g.content.width / 2}px"
							style:top="{g.content.cy - g.content.height / 2}px"
							style:transform="rotate({g.content.rotate}deg)"
						>
							<Thumb
								file={src.file}
								page={p.page}
								width={Math.max(8, Math.round(g.content.width))}
								aspect={g.content.width / g.content.height}
							/>
						</div>
					</div>
				{/if}
			</div>
			<span class="num mono">{i + 1}</span>
		</li>
	{/each}
</ol>

<style>
	.sheets {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--space-4) var(--space-3);
		max-height: min(520px, 60vh);
		margin: 0;
		padding: var(--space-1) var(--space-2) var(--space-1) 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		list-style: none;
	}
	.item {
		display: grid;
		gap: var(--space-1);
		justify-items: center;
	}
	.sheet {
		position: relative;
		overflow: hidden;
		background: var(--paper);
		border: var(--border-w) solid var(--border-strong);
		border-radius: 2px;
	}
	.sheet.blank {
		background: var(--paper);
		border-style: dashed;
	}
	.clip {
		position: absolute;
		overflow: hidden;
	}
	.content {
		position: absolute;
		transform-origin: center;
	}
	/* On a resized page, outline where the source lands so the margins read. */
	.content.placed {
		outline: var(--border-w) solid var(--border);
	}
	.content :global(.thumb) {
		width: 100% !important;
		height: 100%;
		border: 0;
	}
	.num {
		color: var(--muted);
		font-size: var(--text-xs);
	}
</style>
