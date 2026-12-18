<script lang="ts">
	// Phase 2 proof of concept: pick a PDF, split it into single pages in Rust, save.
	// Replaced by the full Splitter in Phase 3.
	import { onMount } from 'svelte';
	import * as cmd from '#lib/ipc/commands.ts';
	import { errorMessage, isKind } from '#lib/ipc/errors.ts';
	import type { DirRef, PdfInfo, PickedFile, Progress, WrittenFile } from '#lib/ipc/types.ts';
	import { dirLabel, files } from '#lib/platform/index.ts';
	import { Button, Dropzone, PageHeader, ProgressBar, TextField, toasts } from '#lib/ui/index.ts';

	const gw = files();

	let source = $state<PickedFile | null>(null);
	let info = $state<PdfInfo | null>(null);
	let needsPassword = $state(false);
	let password = $state('');
	let passwordError = $state<string | null>(null);
	let outputDir = $state<DirRef | null>(null);
	let dragging = $state(false);

	let jobId = $state<number | null>(null);
	let progress = $state<Progress | null>(null);
	let written = $state<WrittenFile[]>([]);
	let running = $state(false);

	onMount(() => {
		let off: (() => void) | undefined;
		gw.onDrop(
			(f) => f[0] && open(f[0]),
			(over) => (dragging = over)
		).then((u) => (off = u));
		return () => off?.();
	});

	async function pick() {
		try {
			const picked = await gw.pickPdfs(false);
			if (picked[0]) await open(picked[0]);
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function open(file: PickedFile) {
		source = file;
		info = null;
		written = [];
		needsPassword = false;
		password = '';
		passwordError = null;
		outputDir = gw.hasDefaultOutputDir ? await gw.defaultOutputDir(file.file) : null;
		await load();
	}

	async function load() {
		if (!source) return;
		try {
			info = await cmd.inspectFile(source.file, needsPassword ? password : null);
			passwordError = null;
		} catch (e) {
			if (isKind(e, 'passwordRequired')) needsPassword = true;
			else if (isKind(e, 'wrongPassword')) passwordError = errorMessage(e);
			else {
				toasts.push('error', errorMessage(e));
				source = null;
			}
		}
	}

	async function chooseDir() {
		try {
			const d = await gw.pickOutputDir();
			if (d) outputDir = d;
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	const stem = (name: string) => name.replace(/\.pdf$/i, '');
	const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD

	async function run() {
		if (!source || !info || !outputDir) return;
		running = true;
		written = [];
		progress = null;
		try {
			const groups = info.pages.map((p) => [p.number]);
			const naming = await cmd.previewNames(
				'',
				groups.map((g) => ({ start: g[0]!, end: g[0]!, pages: 1 })),
				{ original: stem(source.name), date: today(), defaultPattern: '{original}_page{n:03}' }
			);
			const result = await cmd.splitGroups(
				{
					input: source.file,
					password: needsPassword ? password : null,
					groups,
					names: naming.names.map((n) => n.fileName),
					outputDir,
					subDir: gw.kind === 'desktop' ? `${stem(source.name)}_split` : null
				},
				(e) => {
					if (e.event === 'started') jobId = e.jobId;
					else if (e.event === 'progress') progress = e;
					else if (e.event === 'written') written = [...written, e];
				}
			);
			toasts.push('success', `Split into ${result.written.length} files.`);
		} catch (e) {
			toasts.push(isKind(e, 'cancelled') ? 'info' : 'error', errorMessage(e));
		} finally {
			running = false;
			jobId = null;
		}
	}

	async function cancel() {
		if (jobId !== null) await cmd.cancelJob(jobId);
	}

	async function reveal() {
		const f = written[0]?.file;
		if (f) await gw.reveal(f).catch((e) => toasts.push('error', errorMessage(e)));
	}
</script>

<section class="page">
	<PageHeader
		title="Split"
		lede="Cut one PDF into several files: by page ranges, every few pages, or one file per page."
	/>

	{#if !source}
		<Dropzone
			title={gw.kind === 'android' ? 'Choose a PDF to split' : 'Drop a PDF to split'}
			hint={gw.kind === 'android'
				? 'The original file is never changed. You choose where the new files go.'
				: 'The original file is never changed. New files are saved next to it.'}
			action="Choose PDF"
			active={dragging}
			onpick={pick}
			ondropfiles={(f) => {
				const [first] = gw.adoptDroppedFiles(f);
				if (first) open(first);
			}}
		/>
	{:else}
		<div class="file">
			<div>
				<p class="name">{source.name}</p>
				<p class="meta mono">
					{#if info}{info.pageCount} pages{:else}Reading…{/if}
				</p>
			</div>
			<Button variant="ghost" onclick={() => (source = null)} disabled={running}>
				Choose another
			</Button>
		</div>

		{#if needsPassword && !info}
			<form
				class="pw"
				onsubmit={(e) => {
					e.preventDefault();
					load();
				}}
			>
				<TextField
					id="pdf-password"
					label="Password"
					type="password"
					bind:value={password}
					error={passwordError}
					hint="This PDF is password-protected. The split files are saved without a password."
					autocomplete="off"
				/>
				<Button type="submit" variant="primary">Unlock</Button>
			</form>
		{/if}

		{#if info}
			<div class="row">
				<div>
					<p class="label">Save to</p>
					<p class="meta mono">{dirLabel(outputDir)}</p>
				</div>
				<Button onclick={chooseDir} disabled={running}>Change folder</Button>
			</div>

			<div class="actions">
				<Button variant="primary" onclick={run} disabled={running || !outputDir}>
					Split into {info.pageCount} single pages
				</Button>
				{#if running}<Button onclick={cancel}>Cancel</Button>{/if}
				{#if written.length && !running && gw.canReveal}
					<Button onclick={reveal}>Open folder</Button>
				{/if}
			</div>

			{#if running || progress}
				<ProgressBar
					label={running ? 'Splitting' : 'Done'}
					value={progress && progress.total ? progress.done / progress.total : null}
					detail={`${written.length} of ${info.pageCount} files written`}
				/>
			{/if}
		{/if}
	{/if}
</section>

<style>
	.page {
		display: grid;
		gap: var(--space-5);
		max-width: 1080px;
	}
	.file,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-4) 0;
		border-bottom: var(--border-w) solid var(--border);
	}
	.name {
		font-size: var(--text-lg);
		font-weight: 650;
		word-break: break-all;
	}
	.label {
		font-weight: 600;
	}
	.meta {
		color: var(--muted);
		font-size: var(--text-sm);
		word-break: break-all;
	}
	.pw {
		display: flex;
		align-items: flex-end;
		gap: var(--space-2);
		max-width: 480px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
</style>
