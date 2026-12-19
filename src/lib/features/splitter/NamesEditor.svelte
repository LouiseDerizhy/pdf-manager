<script lang="ts">
	import { CircleAlert, ClipboardCopy, Eraser, WandSparkles } from '@lucide/svelte';
	import type { PlannedOutput } from '#lib/ipc/types.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { Button, Table, Textarea } from '#lib/ui/index.ts';
	import { pagesLabel, setOutputName } from './state.ts';

	interface Props {
		text: string;
		outputs: PlannedOutput[];
		/** Line numbers that are not used (more names than files). */
		unusedLines: number[];
		listMode: boolean;
		pattern: string;
		onfill: () => void;
		oncopy: () => void;
	}

	let {
		text = $bindable(),
		outputs,
		unusedLines,
		listMode,
		pattern = $bindable(),
		onfill,
		oncopy
	}: Props = $props();

	function rename(k: number, value: string) {
		const v = value.trim();
		if (!v) return;
		text = setOutputName(text, outputs, k, v);
	}

	function status(o: PlannedOutput): string {
		if (o.deduplicated) return t().split.numberAdded;
		if (o.sanitized) return t().split.charsReplaced;
		if (o.line === null) return t().split.defaultName;
		return '';
	}

	const columns = $derived([
		{ key: 'n', label: '#', mono: true, width: '40px' },
		{ key: 'pages', label: t().split.colPages, mono: true },
		{ key: 'count', label: t().split.colCount, align: 'end' as const, mono: true, width: '64px' },
		{ key: 'name', label: t().split.colName },
		{ key: 'status', label: t().split.colStatus }
	]);
</script>

<div class="names">
	<div class="editor">
		<Textarea
			id="split-names"
			label={listMode ? t().split.listLabel : t().split.namesLabel}
			bind:value={text}
			rows={10}
			mono
			placeholder={listMode ? t().split.listPlaceholder : t().split.namesPlaceholder}
			hint={listMode ? t().split.listTabHint : t().split.namesHint}
		/>
		{#if unusedLines.length}
			<p class="warn">
				<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />
				{t().split.unusedLines(unusedLines)}
			</p>
		{/if}
		<div class="pattern">
			<label for="split-pattern">{t().split.pattern}</label>
			<input id="split-pattern" class="mono" bind:value={pattern} spellcheck="false" />
		</div>
		<div class="tools">
			<Button size="sm" onclick={onfill} disabled={listMode || !outputs.length}>
				<WandSparkles size={14} />
				{t().split.fill}
			</Button>
			<Button size="sm" onclick={() => (text = '')} disabled={!text}>
				<Eraser size={14} />
				{t().split.clear}
			</Button>
			<Button size="sm" onclick={oncopy} disabled={!outputs.length}>
				<ClipboardCopy size={14} />
				{t().split.copyList}
			</Button>
		</div>
	</div>

	<div class="preview">
		{#if outputs.length}
			<Table
				caption={t().split.tableCaption}
				{columns}
				rows={outputs}
				rowKey={(_, i) => i}
				flagged={(o) => o.deduplicated || o.sanitized}
			>
				{#snippet cell(o, key, i)}
					{#if key === 'n'}{i + 1}
					{:else if key === 'pages'}{pagesLabel(o.pages)}
					{:else if key === 'count'}{o.pageCount}
					{:else if key === 'name'}
						<input
							class="name-input"
							value={o.fileName}
							aria-label={t().split.nameOf(i + 1)}
							spellcheck="false"
							onchange={(e) => rename(i, e.currentTarget.value)}
							onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
						/>
					{:else if key === 'status'}<span class="status">{status(o)}</span>
					{/if}
				{/snippet}
			</Table>
		{/if}
	</div>
</div>

<style>
	.names {
		display: grid;
		grid-template-columns: minmax(260px, 2fr) 3fr;
		gap: var(--space-5);
		align-items: start;
	}
	.editor {
		display: grid;
		gap: var(--space-3);
	}
	.pattern {
		display: grid;
		gap: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.pattern input {
		height: var(--control-h);
		padding: 0 var(--space-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		font-weight: 400;
	}
	.pattern input:focus-visible {
		outline: none;
		border-color: var(--border-strong);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.warn {
		display: flex;
		gap: var(--space-1);
		align-items: center;
		font-size: var(--text-xs);
		font-weight: 700;
	}
	.preview {
		max-height: 480px;
		overflow: auto;
	}
	.name-input {
		width: 100%;
		min-width: 160px;
		padding: 2px var(--space-1);
		border: var(--border-w) solid transparent;
		border-radius: 4px;
		background: transparent;
	}
	@media (hover: hover) {
		.name-input:hover {
			border-color: var(--border);
		}
	}
	.name-input:focus-visible {
		outline: none;
		border-color: var(--border-strong);
		background: var(--bg);
	}
	.status {
		color: var(--muted);
		font-size: var(--text-xs);
		white-space: nowrap;
	}
	@media (max-width: 900px) {
		.names {
			grid-template-columns: 1fr;
		}
	}
</style>
