<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { BookOpen, CircleAlert, Columns2, FolderOpen, Plus, X } from '@lucide/svelte';
	import * as cmd from '#lib/ipc/commands.ts';
	import { errorMessage, isKind } from '#lib/ipc/errors.ts';
	import { fileKey } from '#lib/ipc/fileref.ts';
	import type {
		CompressAnalysis,
		CompressReport,
		ConflictPolicy,
		DirRef,
		PickedFile,
		Preset,
		Progress,
		WrittenFile
	} from '#lib/ipc/types.ts';
	import { dirLabel, files as gateway } from '#lib/platform/index.ts';
	import { rememberOutputDir, rememberedOutputDir, session } from '#lib/session.svelte.ts';
	import {
		Button,
		Dropzone,
		IconButton,
		PageHeader,
		ProgressBar,
		SegmentedControl,
		Select,
		TextField,
		Toggle,
		toasts
	} from '#lib/ui/index.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { formatBytes } from '../splitter/state.ts';
	import Compare from '../reader/Compare.svelte';
	import {
		PRESETS,
		buildOptions,
		customErrors,
		defaultCustom,
		defaultStrip,
		downsampleCount,
		expectation,
		outputName,
		reportNotes,
		savedPercent,
		totals
	} from './state.ts';

	const gw = gateway();
	const FEATURE = 'compress';
	const ANDROID_LARGE = 200 * 1024 * 1024;
	const LOSSLESS = { images: null, strip: defaultStrip() };

	interface Entry {
		id: number;
		picked: PickedFile;
		analysis: CompressAnalysis | null;
		needsPassword: boolean;
		password: string;
		passwordError: string | null;
		loadError: string | null;
		/** Result of the last run. */
		report: CompressReport | null;
		written: WrittenFile | null;
		failed: string | null;
	}

	let nextId = 0;
	let entries = $state<Entry[]>([]);
	/** Original and result shown side by side, over this page. */
	let comparing = $state<{
		original: PickedFile;
		result: PickedFile;
		password: string | null;
	} | null>(null);
	let dragging = $state(false);

	let preset = $state<Preset>('balanced');
	let custom = $state(defaultCustom());
	let strip = $state(defaultStrip());

	let outputDir = $state<DirRef | null>(null);
	let remembered = $state(false);
	let suffix = $state('_compressed');
	let conflict = $state<ConflictPolicy>('rename');

	let running = $state(false);
	let jobId = $state<number | null>(null);
	let progress = $state<Progress | null>(null);
	let ran = $state(false);

	const errors = $derived(preset === 'custom' ? customErrors(custom) : {});
	const options = $derived(buildOptions(preset, custom, strip));
	const ready = $derived(entries.filter((e) => e.analysis));
	const canRun = $derived(!!options && ready.length > 0 && !!outputDir && !running);
	const found = $derived({
		metadata: ready.filter((e) => e.analysis!.hasMetadata).length,
		thumbnails: ready.filter((e) => e.analysis!.hasThumbnails).length,
		attachments: ready.filter((e) => e.analysis!.hasAttachments).length,
		javascript: ready.filter((e) => e.analysis!.hasJavascript).length
	});
	const finished = $derived(entries.filter((e) => e.report));
	const sum = $derived(totals(finished.map((e) => e.report!)));
	const presetInfo = $derived(t().compress.presets[preset]);

	onMount(() => {
		let off: (() => void) | undefined;
		gw.onDrop(
			(f) => !running && add(f),
			(over) => (dragging = over)
		).then((u) => (off = u));
		// Reader "Compress this PDF".
		if (session.compressFiles.length) {
			const handed = session.compressFiles;
			session.compressFiles = [];
			void add(handed);
		}
		return () => off?.();
	});

	async function pick() {
		try {
			await add(await gw.pickPdfs(true));
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function add(picked: PickedFile[]) {
		const known = new Set(entries.map((e) => fileKey(e.picked.file)));
		const fresh: Entry[] = picked
			.filter((p) => !known.has(fileKey(p.file)))
			.map((p) => ({
				id: nextId++,
				picked: p,
				analysis: null,
				needsPassword: false,
				password: '',
				passwordError: null,
				loadError: null,
				report: null,
				written: null,
				failed: null
			}));
		if (!fresh.length) return;
		const first = entries.length === 0;
		entries = [...entries, ...fresh];
		clearResults();
		if (first) {
			const saved = rememberedOutputDir(FEATURE);
			remembered = !!saved;
			outputDir = saved ?? (await gw.defaultOutputDir(fresh[0]!.picked.file));
		}
		if (gw.kind === 'android' && fresh.some((f) => f.picked.size > ANDROID_LARGE)) {
			toasts.push('info', t().compress.largeFile);
		}
		// One at a time: each analysis reads a whole file in Rust.
		for (const f of fresh) await analyze(f.id);
	}

	const find = (id: number) => entries.find((e) => e.id === id);

	async function analyze(id: number) {
		const e = find(id);
		if (!e) return;
		try {
			const a = await cmd.analyzeCompress(
				e.picked.file,
				e.needsPassword ? e.password : null,
				LOSSLESS
			);
			const cur = find(id);
			if (cur) {
				cur.analysis = a;
				cur.passwordError = null;
				cur.loadError = null;
			}
		} catch (err) {
			const cur = find(id);
			if (!cur) return;
			if (isKind(err, 'passwordRequired')) cur.needsPassword = true;
			else if (isKind(err, 'wrongPassword')) cur.passwordError = errorMessage(err);
			else cur.loadError = errorMessage(err);
		}
	}

	function remove(id: number) {
		entries = entries.filter((e) => e.id !== id);
	}

	function clearResults() {
		ran = false;
		progress = null;
		for (const e of entries) {
			e.report = null;
			e.written = null;
			e.failed = null;
		}
	}

	async function chooseDir() {
		try {
			const d = await gw.pickOutputDir();
			if (d) {
				outputDir = d;
				remembered = true;
				rememberOutputDir(FEATURE, d);
			}
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function useSourceFolder() {
		const first = entries[0];
		if (!first) return;
		rememberOutputDir(FEATURE, null);
		remembered = false;
		outputDir = await gw.defaultOutputDir(first.picked.file);
	}

	async function run() {
		if (!canRun || !options || !outputDir) return;
		const batch = entries.filter((e) => e.analysis);
		clearResults();
		running = true;
		ran = true;
		try {
			await cmd.compressFiles(
				{
					inputs: batch.map((e) => e.picked.file),
					names: batch.map((e) => e.picked.name),
					passwords: batch.map((e) => (e.needsPassword ? e.password : null)),
					fileNames: batch.map((e) => outputName(e.picked.name, suffix.trim() || '_compressed')),
					options,
					outputDir,
					conflict
				},
				(ev) => {
					if (ev.event === 'started') jobId = ev.jobId;
					else if (ev.event === 'progress') progress = ev;
					else if (ev.event === 'done') {
						const e = batch[ev.index];
						if (e) {
							e.report = ev.report;
							e.written = ev.written;
						}
					} else if (ev.event === 'failed') {
						const e = batch[ev.index];
						if (e) e.failed = errorMessage(ev.error);
					}
				}
			);
			const done = batch.filter((e) => e.report).length;
			const failed = batch.filter((e) => e.failed).length;
			toasts.push(failed ? 'error' : 'success', t().compress.result(done, batch.length, failed));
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
		const f = entries.find((e) => e.written?.file)?.written?.file;
		if (f) await gw.reveal(f).catch((e) => toasts.push('error', errorMessage(e)));
	}

	function compare(e: Entry) {
		const w = e.written;
		if (!w?.file || w.skipped) return;
		comparing = {
			original: e.picked,
			result: { file: w.file, name: w.name, size: w.bytes },
			password: e.needsPassword && e.password ? e.password : null
		};
	}

	function openInReader(w: WrittenFile) {
		if (!w.file) return;
		session.readerFiles = [{ file: w.file, name: w.name, size: w.bytes }];
		goto(resolve('/read'));
	}

	function onkeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
			e.preventDefault();
			run();
		}
	}

	const imageShare = (a: CompressAnalysis) => (a.byteLen ? a.imageBytes / a.byteLen : 0);
	const runningFile = $derived(
		running && progress?.output != null ? ready[progress.output]?.picked.name : null
	);
	const progressDetail = $derived.by(() => {
		if (!progress) return '';
		const n = (progress.output ?? 0) + 1;
		const m = t().compress;
		const stage =
			progress.stage === 'images'
				? m.stageImage(progress.done + 1, progress.total)
				: progress.stage === 'write'
					? m.stageWrite
					: m.stageRepack;
		return m.progress(n, ready.length, stage);
	});
</script>

<svelte:window {onkeydown} />

<section class="page">
	<PageHeader title={t().compress.title} lede={t().compress.lede} />

	{#if entries.length === 0}
		<Dropzone
			title={gw.kind === 'android' ? t().compress.dropTitleAndroid : t().compress.dropTitle}
			hint={t().compress.dropHint}
			action={t().common.choosePdfs}
			multiple
			active={dragging}
			onpick={pick}
			ondropfiles={(f) => add(gw.adoptDroppedFiles(f))}
		/>
	{:else}
		<section class="block" aria-labelledby="files">
			<div class="head">
				<h2 id="files">{t().compress.files}</h2>
				<span class="meta mono">
					{t().common.files(entries.length)}, {formatBytes(
						entries.reduce((s, e) => s + e.picked.size, 0)
					)}
				</span>
			</div>
			<ul class="files">
				{#each entries as e (e.id)}
					{@const a = e.analysis}
					<li class="row" class:bad={!!e.loadError}>
						<div class="about">
							<p class="name">{e.picked.name}</p>
							<p class="meta mono">
								{a ? `${t().common.pages(a.pageCount)}, ` : ''}{formatBytes(e.picked.size)}
							</p>
						</div>
						{#if a}
							<!-- What the file is made of: the image share is what lossy settings can shrink. -->
							<div class="makeup">
								<div
									class="bar"
									role="img"
									aria-label={t().compress.imageShareLabel(Math.round(imageShare(a) * 100))}
								>
									<span class="img" style:width="{imageShare(a) * 100}%"></span>
								</div>
								<p class="meta">
									{a.imageCount
										? t().compress.imageLine(a.imageCount, Math.round(imageShare(a) * 100))
										: t().compress.noImages}{options?.images && downsampleCount(a, options.images)
										? t().compress.toReduce(downsampleCount(a, options.images))
										: ''}
								</p>
							</div>
						{:else if e.needsPassword}
							<form
								class="pw"
								onsubmit={(ev) => {
									ev.preventDefault();
									void analyze(e.id);
								}}
							>
								<TextField
									id="pw-{e.id}"
									label={t().common.password}
									type="password"
									bind:value={e.password}
									error={e.passwordError}
									autocomplete="off"
								/>
								<Button type="submit" size="sm">{t().common.unlock}</Button>
							</form>
						{:else if e.loadError}
							<p class="error" role="alert">
								<CircleAlert size={14} aria-hidden="true" />{e.loadError}
							</p>
						{:else}
							<p class="meta">{t().common.reading}</p>
						{/if}
						<IconButton
							label={t().compress.remove(e.picked.name)}
							onclick={() => remove(e.id)}
							disabled={running}
						>
							<X />
						</IconButton>
						{#if a && options}
							<ul class="expect">
								{#each expectation(a, options) as line (line)}<li>{line}</li>{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
			<div class="add">
				<Button onclick={pick} disabled={running}><Plus size={14} /> {t().compress.add}</Button>
			</div>
		</section>

		<section class="block" aria-labelledby="how">
			<h2 id="how">{t().compress.how}</h2>
			<SegmentedControl
				label={t().compress.presetLabel}
				bind:value={preset}
				options={PRESETS.map((p) => ({ value: p, label: t().compress.presets[p].label }))}
			/>
			<p class="summary">{presetInfo.summary}</p>
			{#if preset === 'custom'}
				<div class="grid">
					<TextField
						id="c-target"
						label={t().compress.targetDpi}
						mono
						inputmode="numeric"
						bind:value={custom.targetDpi}
						error={errors.targetDpi}
					/>
					<TextField
						id="c-threshold"
						label={t().compress.thresholdDpi}
						mono
						inputmode="numeric"
						bind:value={custom.thresholdDpi}
						error={errors.thresholdDpi}
					/>
					<TextField
						id="c-quality"
						label={t().compress.quality}
						mono
						inputmode="numeric"
						bind:value={custom.quality}
						error={errors.quality}
					/>
				</div>
				<Toggle id="c-gray" label={t().compress.grayscale} bind:checked={custom.grayscale} />
			{/if}
			<p class="note">
				{t().compress.untouched}
			</p>
		</section>

		<section class="block" aria-labelledby="extras">
			<h2 id="extras">{t().compress.alsoRemove}</h2>
			<div class="options">
				<Toggle
					id="s-meta"
					label={t().compress.metadata}
					hint={found.metadata
						? t().compress.foundIn(found.metadata, ready.length)
						: t().compress.noneFound}
					bind:checked={strip.metadata}
				/>
				<Toggle
					id="s-thumb"
					label={t().compress.thumbnails}
					hint={found.thumbnails
						? t().compress.foundIn(found.thumbnails, ready.length)
						: t().compress.noneFound}
					bind:checked={strip.thumbnails}
				/>
				<Toggle
					id="s-attach"
					label={t().compress.attachments}
					hint={found.attachments
						? t().compress.attachmentsFound(found.attachments, ready.length)
						: t().compress.noneFound}
					bind:checked={strip.attachments}
				/>
				<Toggle
					id="s-js"
					label={t().compress.javascript}
					hint={found.javascript
						? t().compress.javascriptFound(found.javascript, ready.length)
						: t().compress.noneFound}
					bind:checked={strip.javascript}
				/>
			</div>
		</section>

		<section class="block" aria-labelledby="save">
			<h2 id="save">{t().common.save}</h2>
			<div class="save-grid">
				<TextField
					id="c-suffix"
					label={t().compress.suffix}
					mono
					bind:value={suffix}
					hint={entries[0]
						? outputName(entries[0].picked.name, suffix.trim() || '_compressed')
						: ''}
				/>
				<div class="row-folder">
					<div class="folder-text">
						<p class="label">{t().common.folder}</p>
						<p class="meta mono">{dirLabel(outputDir)}</p>
					</div>
					<div class="folder-actions">
						{#if remembered}
							<Button variant="ghost" size="sm" onclick={useSourceFolder}>
								{gw.hasDefaultOutputDir ? t().compress.useFirstFolder : t().common.useAppDocuments}
							</Button>
						{/if}
						<Button size="sm" onclick={chooseDir} disabled={running}>
							{t().common.changeFolder}
						</Button>
					</div>
				</div>
				{#if gw.kind !== 'android'}
					<Select
						id="c-conflict"
						label={t().common.conflictLabel}
						bind:value={conflict}
						options={[
							{ value: 'rename', label: t().common.conflictRename },
							{ value: 'overwrite', label: t().common.conflictOverwrite },
							{ value: 'skip', label: t().common.conflictSkip }
						]}
					/>
				{/if}
			</div>
		</section>

		<div class="run">
			<Button variant="primary" onclick={run} disabled={!canRun}>
				{t().compress.run(ready.length)}
			</Button>
			{#if running}<Button onclick={cancel}>{t().common.cancel}</Button>{/if}
			{#if !outputDir}<span class="hint">{t().common.chooseFolderFirst}</span>{/if}
			{#if !options}<span class="hint">{t().compress.fixCustom}</span>{/if}
			{#if canRun}<span class="hint kbd">{t().common.ctrlEnter}</span>{/if}
		</div>

		{#if running}
			<ProgressBar
				label={runningFile ? t().compress.runningFile(runningFile) : t().compress.running}
				value={progress
					? ((progress.output ?? 0) +
							(progress.stage === 'images' && progress.total
								? (progress.done / progress.total) * 0.8
								: progress.stage === 'write'
									? 0.9
									: 0.8)) /
						Math.max(1, ready.length)
					: null}
				detail={progressDetail}
			/>
		{/if}

		{#if ran && finished.length + entries.filter((e) => e.failed).length > 0}
			<section class="block" aria-labelledby="results">
				<div class="head">
					<h2 id="results">{t().compress.results}</h2>
					{#if sum.before}
						<span class="total mono">
							{t().compress.total(
								formatBytes(sum.before),
								formatBytes(sum.after),
								savedPercent(sum.before, sum.after)
							)}
						</span>
					{/if}
				</div>
				<div class="scroll">
					<table>
						<caption class="sr">{t().compress.tableCaption}</caption>
						<thead>
							<tr>
								<th scope="col">{t().compress.colName}</th>
								<th scope="col" class="num">{t().compress.colBefore}</th>
								<th scope="col" class="num">{t().compress.colAfter}</th>
								<th scope="col" class="num">{t().compress.colSaved}</th>
								<th scope="col">{t().compress.colNotes}</th>
							</tr>
						</thead>
						<tbody>
							{#each entries.filter((x) => x.report || x.failed) as e (e.id)}
								{@const r = e.report}
								<tr class:kept={r?.keptOriginal} class:failed={!!e.failed}>
									<th scope="row" class="name">
										{e.written && !e.written.skipped ? e.written.name : e.picked.name}
									</th>
									<td class="num mono">{formatBytes(r?.before ?? e.picked.size)}</td>
									<td class="num mono">{r ? formatBytes(r.after) : '—'}</td>
									<td class="num mono saved">
										{r ? `${savedPercent(r.before, r.after)}%` : '—'}
										{#if r && !r.keptOriginal}
											<span
												class="gauge"
												aria-hidden="true"
												style:--s={savedPercent(r.before, r.after) / 100}
											></span>
										{/if}
									</td>
									<td class="notes">
										{#if e.failed}
											<span class="error">
												<CircleAlert size={14} aria-hidden="true" />{e.failed}
											</span>
										{:else if r}
											{reportNotes(r).join('; ')}{e.written?.skipped ? t().compress.notSaved : ''}
											{#if e.written && !e.written.skipped && e.written.file}
												<Button
													variant="ghost"
													size="sm"
													aria-label={t().compress.compareWith(e.written.name)}
													onclick={() => compare(e)}
												>
													<Columns2 size={14} />
													{t().compress.compare}
												</Button>
												<Button variant="ghost" size="sm" onclick={() => openInReader(e.written!)}>
													<BookOpen size={14} />
													{t().compress.open}
												</Button>
											{/if}
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if gw.canReveal && entries.some((e) => e.written?.file)}
					<div>
						<Button size="sm" onclick={reveal}>
							<FolderOpen size={14} />
							{t().common.openFolder}
						</Button>
					</div>
				{/if}
			</section>
		{/if}
	{/if}
</section>

{#if comparing}
	<Compare
		original={comparing.original}
		result={comparing.result}
		password={comparing.password}
		onclose={() => (comparing = null)}
	/>
{/if}

<style>
	.page {
		display: grid;
		gap: var(--space-6);
		max-width: 1200px;
	}
	.block {
		display: grid;
		gap: var(--space-4);
		padding-top: var(--space-5);
		border-top: var(--border-w) solid var(--border);
	}
	.block:first-of-type {
		border-top: 0;
		padding-top: 0;
	}
	h2 {
		font-size: var(--text-lg);
		font-weight: 700;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.hint,
	.meta {
		color: var(--muted);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.kbd {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	.label {
		font-weight: 600;
	}
	.summary {
		max-width: 70ch;
	}
	.note {
		max-width: 70ch;
		color: var(--muted);
		font-size: var(--text-sm);
	}

	/* ---- file list ---- */
	.files {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
	}
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
	}
	.row:last-child {
		border-bottom: 0;
	}
	.row.bad {
		box-shadow: inset var(--border-w-strong) 0 0 var(--fg);
	}
	.about {
		min-width: 0;
	}
	.name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.makeup {
		display: grid;
		gap: var(--space-1);
	}
	/* The file as one strip: the dark part is image data, the part lossy settings can shrink. */
	.bar {
		height: 10px;
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-sheet);
		background: var(--bg);
		overflow: hidden;
	}
	.bar .img {
		display: block;
		height: 100%;
		background: repeating-linear-gradient(135deg, var(--fg) 0 3px, var(--fg-soft) 3px 5px);
	}
	.expect {
		grid-column: 1 / -1;
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--fg-soft);
		font-size: var(--text-sm);
	}
	.pw {
		display: flex;
		align-items: flex-end;
		gap: var(--space-2);
	}
	.add {
		display: flex;
	}
	.error {
		display: flex;
		align-items: flex-start;
		gap: var(--space-1);
		font-weight: 700;
		font-size: var(--text-sm);
	}
	.error :global(svg) {
		flex: none;
		margin-top: 2px;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--space-4);
		max-width: 720px;
	}
	.options {
		display: grid;
		gap: var(--space-3);
		max-width: 720px;
	}

	.save-grid {
		display: grid;
		gap: var(--space-4);
		max-width: 720px;
	}
	.row-folder {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.folder-text {
		min-width: 0;
	}
	.folder-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.run {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	/* ---- results ---- */
	.total {
		font-weight: 700;
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--text-sm);
	}
	th,
	td {
		padding: var(--space-2) var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
		text-align: left;
		vertical-align: top;
	}
	thead th {
		border-bottom: var(--border-w-strong) solid var(--border-strong);
		font-weight: 700;
	}
	tbody th {
		min-width: 16ch;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.num {
		text-align: right;
		white-space: nowrap;
	}
	.saved {
		position: relative;
		font-weight: 700;
	}
	/* Saved share as a rule under the number. */
	.gauge {
		display: block;
		height: var(--border-w-strong);
		margin-top: 2px;
		margin-left: auto;
		width: calc(var(--s) * 100%);
		background: var(--fg);
	}
	tr.kept td,
	tr.kept th {
		color: var(--muted);
	}
	tr.failed th {
		box-shadow: inset var(--border-w-strong) 0 0 var(--fg);
	}
	.notes {
		color: var(--fg-soft);
		min-width: 24ch;
	}
	.notes :global(.btn) {
		margin-left: var(--space-2);
		vertical-align: middle;
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	@media (max-width: 720px) {
		.row {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.makeup,
		.pw,
		.row > .error,
		.row > .meta {
			grid-column: 1 / -1;
			grid-row: 2;
		}
	}
</style>
