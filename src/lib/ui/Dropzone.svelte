<script lang="ts">
	import { FileUp } from '@lucide/svelte';

	interface Props {
		title: string;
		hint: string;
		/** Label for the pick button, e.g. "Choose PDF". */
		action: string;
		multiple?: boolean;
		/** Externally driven drag state (e.g. from Tauri's native drag-drop events). */
		active?: boolean;
		onpick: () => void;
		/** Files dropped through HTML5 drag & drop (browser / dev server). */
		ondropfiles?: (files: File[]) => void;
	}

	let {
		title,
		hint,
		action,
		multiple = false,
		active = false,
		onpick,
		ondropfiles
	}: Props = $props();

	let over = $state(false);
	const highlighted = $derived(over || active);

	function ondragover(e: DragEvent) {
		e.preventDefault();
		over = true;
	}
	function ondrop(e: DragEvent) {
		e.preventDefault();
		over = false;
		const files = Array.from(e.dataTransfer?.files ?? []).filter(
			(f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
		);
		if (files.length) ondropfiles?.(multiple ? files : files.slice(0, 1));
	}
</script>

<div
	class="zone"
	class:over={highlighted}
	role="region"
	aria-label={title}
	{ondragover}
	ondragleave={() => (over = false)}
	{ondrop}
>
	<div class="stack" aria-hidden="true">
		<span class="sheet s3"></span>
		<span class="sheet s2"></span>
		<span class="sheet s1"><FileUp size={28} strokeWidth={1.5} /></span>
	</div>
	<div class="copy">
		<p class="title">{title}</p>
		<p class="hint">{hint}</p>
	</div>
	<button type="button" class="pick" onclick={onpick}>{action}</button>
</div>

<style>
	.zone {
		display: grid;
		justify-items: center;
		gap: var(--space-5);
		padding: var(--space-7) var(--space-5);
		border: var(--border-w) dashed var(--border);
		border-radius: var(--radius-lg);
		text-align: center;
		transition:
			border-color var(--dur) var(--ease),
			background var(--dur) var(--ease);
	}
	.zone.over {
		border: var(--border-w-strong) solid var(--border-strong);
		background: var(--surface);
	}

	/* A small stack of A4 sheets (1 : 1.414). Fanning out on drag-over shows the drop is welcome. */
	.stack {
		position: relative;
		width: 84px;
		height: 119px;
	}
	.sheet {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-sheet);
		background: var(--sheet);
		transition: transform calc(var(--dur) * 1.5) var(--ease);
	}
	.s3 {
		transform: translate(10px, -10px);
		border-color: var(--border);
	}
	.s2 {
		transform: translate(5px, -5px);
		border-color: var(--muted);
	}
	.over .s3 {
		transform: translate(22px, -14px) rotate(8deg);
	}
	.over .s2 {
		transform: translate(11px, -7px) rotate(4deg);
	}
	.over .s1 {
		transform: translateY(4px);
		background: var(--fg);
		color: var(--bg);
	}

	.copy {
		display: grid;
		gap: var(--space-1);
		max-width: 36ch;
	}
	.title {
		font-size: var(--text-lg);
		font-weight: 650;
	}
	.hint {
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.pick {
		height: var(--control-h);
		padding: 0 var(--space-5);
		border: var(--border-w) solid var(--fg);
		border-radius: var(--radius);
		background: var(--fg);
		color: var(--bg);
		font-weight: 600;
		cursor: pointer;
	}
	@media (hover: hover) {
		.pick:hover {
			background: var(--fg-soft);
		}
	}
	@media (pointer: coarse) {
		.pick {
			min-height: var(--touch-min);
		}
	}
</style>
