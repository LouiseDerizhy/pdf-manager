<script lang="ts">
	import { onMount } from 'svelte';
	import type { FileRef } from '#lib/ipc/types.ts';
	import { thumbnail } from './loader.ts';

	interface Props {
		file: FileRef;
		page: number;
		/** CSS width in px; height follows the page's aspect ratio. */
		width: number;
		/** width / height of the displayed page, for a correctly sized placeholder. */
		aspect: number;
	}

	let { file, page, width, aspect }: Props = $props();
	let el: HTMLDivElement | undefined = $state();
	let src = $state<string | null>(null);
	let failed = $state(false);

	// Render only when the thumbnail comes near the viewport.
	onMount(() => {
		if (!el) return;
		const io = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				io.disconnect();
				thumbnail(file, page, width)
					.then((u) => (src = u))
					.catch(() => (failed = true));
			},
			{ rootMargin: '400px' }
		);
		io.observe(el);
		return () => io.disconnect();
	});
</script>

<div
	bind:this={el}
	class="thumb"
	style:width="{width}px"
	style:aspect-ratio={aspect}
	aria-hidden="true"
>
	{#if src}
		<img {src} alt="" draggable="false" />
	{:else if failed}
		<span class="mono">{page}</span>
	{/if}
</div>

<style>
	.thumb {
		display: grid;
		place-items: center;
		overflow: hidden;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-sheet);
		background: var(--surface);
	}
	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: var(--paper);
	}
	span {
		color: var(--muted);
		font-size: var(--text-xs);
	}
</style>
