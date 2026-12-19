<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { CircleAlert, FileText, FolderOpen, BookOpen } from '@lucide/svelte';
	import * as cmd from '#lib/ipc/commands.ts';
	import { errorMessage, isKind, planWarningMessage, rangeMessage } from '#lib/ipc/errors.ts';
	import type {
		AppError,
		ConflictPolicy,
		DirRef,
		PdfInfo,
		PickedFile,
		Progress,
		SizeGroups,
		SplitPlan,
		WrittenFile
	} from '#lib/ipc/types.ts';
	import { closePdf, fileKey } from '#lib/pdf/loader.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { dirLabel, files } from '#lib/platform/index.ts';
	import { rememberOutputDir, rememberedOutputDir, session } from '#lib/session.svelte.ts';
	import {
		Button,
		Dropzone,
		PageHeader,
		ProgressBar,
		SegmentedControl,
		Select,
		TextField,
		Toggle,
		toasts
	} from '#lib/ui/index.ts';
	import NamesEditor from './NamesEditor.svelte';
	import ThumbStrip from './ThumbStrip.svelte';
	import {
		MODES,
		buildMode,
		copyList,
		defaultInputs,
		formatBytes,
		megabytes,
		pageGroups,
		toggleCut,
		type UiMode
	} from './state.ts';

	const gw = files();
	const FEATURE = 'split';
	const DEFAULT_PATTERN = '{original}_part{n:02}';
	const ANDROID_LARGE = 200 * 1024 * 1024;

	// ---- source -------------------------------------------------------------
	let source = $state<PickedFile | null>(null);
	let info = $state<PdfInfo | null>(null);
	let needsPassword = $state(false);
	let password = $state('');
	let passwordError = $state<string | null>(null);
	let dragging = $state(false);

	// ---- plan inputs --------------------------------------------------------
	let modeName = $state<UiMode>('ranges');
	let inputs = $state(defaultInputs());
	let names = $state('');
	let pattern = $state(DEFAULT_PATTERN);

	// ---- output -------------------------------------------------------------
	let outputDir = $state<DirRef | null>(null);
	let remembered = $state(false);
	let subfolder = $state(true);
	let conflict = $state<ConflictPolicy>('rename');
	let keepMetadata = $state(true);
	let keepBookmarks = $state(true);

	// ---- plan / job ---------------------------------------------------------
	let sized = $state<{ key: string; result: SizeGroups } | null>(null);
	const maxBytes = $derived(megabytes(inputs.maxMb));
	const sizeKey = $derived(source ? `${fileKey(source.file)}#${maxBytes}` : '');
	let plan = $state<SplitPlan | null>(null);
	let planError = $state<AppError | null>(null);
	let running = $state(false);
	let jobId = $state<number | null>(null);
	let progress = $state<Progress | null>(null);
	let written = $state<WrittenFile[]>([]);

	const stem = (n: string) => n.replace(/\.pdf$/i, '');
	const today = () => new Date().toLocaleDateString('sv-SE');
	const naming = $derived({
		original: source ? stem(source.name) : '',
		date: today(),
		defaultPattern: pattern.trim() || DEFAULT_PATTERN
	});
	const subDir = $derived(subfolder && source ? `${stem(source.name)}_split` : null);
	const cuts = $derived(
		new Set(
			inputs.cutAfter
				.split(/[,\n]/)
				.map((t) => Number(t.trim()))
				.filter((n) => Number.isInteger(n) && n > 0)
		)
	);
	const groups = $derived(info ? pageGroups(plan?.outputs ?? [], info.pageCount) : []);
	const unusedLines = $derived(
		plan?.warnings.flatMap((w) =>
			w.source === 'naming' && w.kind === 'unusedLines' ? w.lines : []
		) ?? []
	);
	const oversized = $derived(
		modeName === 'maxSize' && sized?.key === sizeKey ? sized.result.oversized : []
	);
	/** Limit used for the last run, to check the real sizes against. */
	let ranLimit = $state<number | null>(null);
	const overLimit = $derived(
		ranLimit === null ? [] : written.filter((w) => !w.skipped && w.bytes > ranLimit!)
	);
	const otherWarnings = $derived(
		plan?.warnings.filter((w) => !(w.source === 'naming' && w.kind === 'unusedLines')) ?? []
	);

	onMount(() => {
		let off: (() => void) | undefined;
		gw.onDrop(
			(f) => f[0] && !running && open(f[0]),
			(over) => (dragging = over)
		).then((u) => (off = u));
		// Reader "Split from page N": open the file cut before that page.
		const handed = session.splitFile;
		if (handed) {
			session.splitFile = null;
			void open(handed.file).then(() => {
				if (handed.from > 1 && info && handed.from <= info.pageCount) {
					modeName = 'cutAfter';
					inputs.cutAfter = String(handed.from - 1);
				}
			});
		}
		return () => off?.();
	});

	// Max size: estimate groups in Rust first (needs the file), then plan them like any mode.
	$effect(() => {
		if (modeName !== 'maxSize' || !info || !source || sized?.key === sizeKey) return;
		const key = sizeKey;
		const file = source.file;
		const pw = needsPassword ? password : null;
		const bytes = maxBytes;
		plan = null;
		const t = setTimeout(async () => {
			try {
				sized = { key, result: await cmd.sizeGroups(file, pw, bytes) };
				planError = null;
			} catch (e) {
				sized = null;
				planError = e as AppError;
			}
		}, 300);
		return () => clearTimeout(t);
	});
	const sizeReady = $derived(modeName !== 'maxSize' || sized?.key === sizeKey);

	// Live preview, debounced 150 ms (SPEC 1.2).
	$effect(() => {
		if (!info || !sizeReady) return;
		const pageCount = info.pageCount;
		const outline = info.outline;
		const request = {
			mode: buildMode(modeName, inputs, sized?.result.groups),
			names,
			naming
		};
		const t = setTimeout(async () => {
			try {
				plan = await cmd.previewSplit(pageCount, outline, request);
				planError = null;
			} catch (e) {
				plan = null;
				planError = e as AppError;
			}
		}, 150);
		return () => clearTimeout(t);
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
		if (source) closePdf(fileKey(source.file));
		source = file;
		info = null;
		plan = null;
		planError = null;
		written = [];
		progress = null;
		needsPassword = false;
		password = '';
		passwordError = null;
		const saved = rememberedOutputDir(FEATURE);
		remembered = !!saved;
		outputDir = saved ?? (gw.hasDefaultOutputDir ? await gw.defaultOutputDir(file.file) : null);
		if (gw.kind === 'android' && file.size > ANDROID_LARGE) {
			toasts.push('info', t().split.largeFile);
		}
		await load();
	}

	async function load() {
		if (!source) return;
		try {
			info = await cmd.inspectFile(source.file, needsPassword ? password : null);
			passwordError = null;
			if (modeName === 'bookmarks' && !info.outline.length) modeName = 'ranges';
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
		if (!source) return;
		rememberOutputDir(FEATURE, null);
		remembered = false;
		outputDir = await gw.defaultOutputDir(source.file);
	}

	async function fill() {
		if (!plan) return;
		try {
			names = await cmd.fillNames(
				naming.defaultPattern,
				plan.outputs.map((o) => ({
					start: o.start,
					end: o.end,
					pages: o.pageCount,
					bookmark: o.bookmark
				})),
				naming
			);
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function copy() {
		if (!plan) return;
		try {
			await navigator.clipboard.writeText(copyList(plan.outputs));
			toasts.push('success', t().common.copied);
		} catch {
			toasts.push('error', t().common.copyFailed);
		}
	}

	async function run() {
		if (!source || !info || !plan || !outputDir || running) return;
		running = true;
		ranLimit = modeName === 'maxSize' ? maxBytes : null;
		written = [];
		progress = null;
		try {
			const result = await cmd.splitGroups(
				{
					input: source.file,
					password: needsPassword ? password : null,
					groups: plan.outputs.map((o) => o.pages),
					names: plan.outputs.map((o) => o.fileName),
					outputDir,
					subDir,
					conflict,
					keepMetadata,
					keepBookmarks: keepBookmarks && info.outline.length > 0
				},
				(e) => {
					if (e.event === 'started') jobId = e.jobId;
					else if (e.event === 'progress') progress = e;
					else if (e.event === 'written') written = [...written, e];
				}
			);
			const skipped = result.written.filter((w) => w.skipped).length;
			const made = result.written.length - skipped;
			toasts.push('success', t().split.result(made, skipped));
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
		const f = written.find((w) => w.file)?.file;
		if (f) await gw.reveal(f).catch((e) => toasts.push('error', errorMessage(e)));
	}

	function openInReader(w: WrittenFile) {
		if (!w.file) return;
		session.readerFile = { file: w.file, name: w.name, size: w.bytes };
		goto(resolve('/read'));
	}

	function onkeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
			e.preventDefault();
			run();
		}
	}

	/** Split an input value at the error span so the bad token can be marked. */
	function marked(value: string, err: AppError | null) {
		if (!err || !('kind' in err) || err.kind !== 'range') return null;
		return {
			before: value.slice(0, err.start),
			token: value.slice(err.start, err.end) || ' ',
			after: value.slice(err.end),
			message: rangeMessage(err.error, err.token)
		};
	}

	const rangeField = $derived(
		modeName === 'ranges'
			? 'ranges'
			: modeName === 'extract'
				? 'extract'
				: modeName === 'cutAfter'
					? 'cutAfter'
					: null
	);
	const fieldMark = $derived(rangeField ? marked(inputs[rangeField], planError) : null);
	const generalError = $derived(planError && !fieldMark ? errorMessage(planError) : null);
	const modeHint = $derived(t().split.modes[modeName].hint);
	const canRun = $derived(!!plan && !!outputDir && !running && plan.outputs.length > 0);
	const runLabel = $derived(plan ? t().split.run(plan.outputs.length) : t().split.runIdle);
</script>

<svelte:window {onkeydown} />

<section class="page">
	<PageHeader title={t().split.title} lede={t().split.lede} />

	{#if !source}
		<Dropzone
			title={gw.kind === 'android' ? t().split.dropTitleAndroid : t().split.dropTitle}
			hint={gw.kind === 'android' ? t().split.dropHintAndroid : t().split.dropHint}
			action={t().common.choosePdf}
			active={dragging}
			onpick={pick}
			ondropfiles={(f) => {
				const [first] = gw.adoptDroppedFiles(f);
				if (first) open(first);
			}}
		/>
	{:else}
		<div class="file">
			<FileText size={20} aria-hidden="true" />
			<div class="file-text">
				<p class="name">{source.name}</p>
				<p class="meta mono">
					{#if info}{t().common.pages(info.pageCount)}{#if info.encrypted},
							{t().common.passwordProtected}{/if}{:else}{t().common.reading}{/if}
				</p>
			</div>
			<Button variant="ghost" onclick={pick} disabled={running}>{t().common.chooseAnother}</Button>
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
					label={t().common.password}
					type="password"
					bind:value={password}
					error={passwordError}
					hint={t().split.passwordHint}
					autocomplete="off"
				/>
				<Button type="submit" variant="primary">{t().common.unlock}</Button>
			</form>
		{/if}

		{#if info}
			<section class="block" aria-labelledby="how">
				<h2 id="how">{t().split.how}</h2>
				<SegmentedControl
					label={t().split.modeLabel}
					bind:value={modeName}
					options={MODES.filter((m) => m !== 'bookmarks' || info?.outline.length).map((m) => ({
						value: m,
						label: t().split.modes[m].label
					}))}
				/>
				<p class="hint">{modeHint}</p>

				<div class="mode-input">
					{#if modeName === 'ranges' || modeName === 'extract'}
						<TextField
							id="split-ranges"
							label={t().split.pages}
							mono
							bind:value={inputs[modeName]}
							placeholder="1-3, 5, 8-end"
							hint={modeName === 'extract' ? t().split.extractHint : t().split.rangesHint}
							error={fieldMark?.message ?? null}
						/>
					{:else if modeName === 'everyN'}
						<TextField
							id="split-every"
							label={t().split.perFile}
							type="number"
							min="1"
							max={info.pageCount}
							bind:value={inputs.everyN}
						/>
					{:else if modeName === 'equalParts'}
						<TextField
							id="split-parts"
							label={t().split.parts}
							type="number"
							min="1"
							max={info.pageCount}
							bind:value={inputs.equalParts}
							hint={t().split.partsHint}
						/>
					{:else if modeName === 'cutAfter'}
						<TextField
							id="split-cuts"
							label={t().split.cutAfter}
							mono
							bind:value={inputs.cutAfter}
							placeholder="3, 7"
							hint={t().split.cutHint}
							error={fieldMark?.message ?? null}
						/>
					{:else if modeName === 'bookmarks'}
						<Select
							id="split-level"
							label={t().split.level}
							value={String(inputs.level)}
							onchange={(e) => (inputs.level = Number(e.currentTarget.value))}
							options={[
								{ value: '1', label: t().split.level1 },
								{ value: '2', label: t().split.level2 },
								{ value: '3', label: t().split.level3 }
							]}
						/>
					{:else if modeName === 'maxSize'}
						<TextField
							id="split-maxsize"
							label={t().split.maxSize}
							type="number"
							min="0.01"
							step="any"
							bind:value={inputs.maxMb}
							hint={t().split.maxSizeHint}
						/>
						{#if oversized.length}
							<p class="error" role="status">
								<CircleAlert size={16} strokeWidth={2.5} aria-hidden="true" />
								{t().split.oversized(oversized, formatBytes(maxBytes))}
							</p>
						{/if}
						{#if !sizeReady && !planError}<p class="hint">{t().split.estimating}</p>{/if}
					{:else if modeName === 'list'}
						<p class="hint">{t().split.listHint}</p>
					{/if}

					{#if fieldMark}
						<p class="echo mono" aria-hidden="true">
							{fieldMark.before}<mark>{fieldMark.token}</mark>{fieldMark.after}
						</p>
					{/if}
					{#if generalError}
						<p class="error" role="alert">
							<CircleAlert size={16} strokeWidth={2.5} aria-hidden="true" />
							{generalError}
						</p>
					{/if}
				</div>

				<ThumbStrip
					file={source.file}
					pages={info.pages}
					{groups}
					cutting={modeName === 'cutAfter'}
					{cuts}
					oncut={(p) => info && (inputs.cutAfter = toggleCut(inputs.cutAfter, p, info.pageCount))}
				/>
			</section>

			<section class="block" aria-labelledby="names">
				<h2 id="names">{t().split.names}</h2>
				<NamesEditor
					bind:text={names}
					bind:pattern
					outputs={plan?.outputs ?? []}
					{unusedLines}
					listMode={modeName === 'list'}
					onfill={fill}
					oncopy={copy}
				/>
				{#if otherWarnings.length}
					<ul class="warnings">
						{#each otherWarnings as w, i (i)}
							<li>
								<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />{planWarningMessage(
									w
								)}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="block" aria-labelledby="save">
				<h2 id="save">{t().common.save}</h2>
				<div class="row">
					<div class="row-text">
						<p class="label">{t().common.folder}</p>
						<p class="meta mono">
							{dirLabel(outputDir)}{#if subDir}<span class="sub">
									{gw.kind === 'desktop' ? '\\' : '/'}{subDir}
								</span>{/if}
						</p>
					</div>
					<div class="row-actions">
						{#if remembered && gw.hasDefaultOutputDir}
							<Button variant="ghost" size="sm" onclick={useSourceFolder}>
								{t().split.useSourceFolder}
							</Button>
						{/if}
						<Button size="sm" onclick={chooseDir} disabled={running}>
							{t().common.changeFolder}
						</Button>
					</div>
				</div>
				<div class="options">
					<Toggle
						id="split-subfolder"
						label={t().split.subfolder}
						hint={source ? `${stem(source.name)}_split` : ''}
						bind:checked={subfolder}
					/>
					<Toggle
						id="split-meta"
						label={t().split.keepMeta}
						hint={t().split.keepMetaHint}
						bind:checked={keepMetadata}
					/>
					{#if info.outline.length}
						<Toggle
							id="split-bookmarks"
							label={t().split.keepBookmarks}
							hint={t().split.keepBookmarksHint}
							bind:checked={keepBookmarks}
						/>
					{/if}
					{#if gw.kind !== 'android'}
						<Select
							id="split-conflict"
							label={t().common.conflictLabel}
							bind:value={conflict}
							options={[
								{ value: 'rename', label: t().common.conflictRename },
								{ value: 'overwrite', label: t().common.conflictOverwrite },
								{ value: 'skip', label: t().common.conflictSkipFile }
							]}
						/>
					{/if}
				</div>
			</section>

			<div class="run">
				<Button variant="primary" onclick={run} disabled={!canRun}>{runLabel}</Button>
				{#if running}<Button onclick={cancel}>{t().common.cancel}</Button>{/if}
				{#if !outputDir}<span class="hint">{t().common.chooseFolderFirst}</span>{/if}
				{#if canRun}<span class="hint kbd">{t().common.ctrlEnter}</span>{/if}
			</div>

			{#if running || progress}
				<ProgressBar
					label={running ? t().split.running : t().common.done}
					value={progress && progress.total ? progress.done / progress.total : null}
					detail={t().split.progress(written.length, plan?.outputs.length ?? 0)}
				/>
			{/if}

			{#if written.length && !running}
				{#if overLimit.length && ranLimit !== null}
					<p class="error" role="status">
						<CircleAlert size={16} strokeWidth={2.5} aria-hidden="true" />
						{t().split.overLimit(overLimit.length, formatBytes(ranLimit))}
					</p>
				{/if}
				<div class="results">
					<div class="results-head">
						<h2>{t().split.created}</h2>
						{#if gw.canReveal}
							<Button size="sm" onclick={reveal}>
								<FolderOpen size={14} />
								{t().common.openFolder}
							</Button>
						{/if}
					</div>
					<ul>
						{#each written as w, i (i)}
							<li>
								<span class="mono">{w.name}</span>
								{#if !w.skipped}<span class="meta size mono">{formatBytes(w.bytes)}</span>{/if}
								{#if w.skipped}<span class="meta">{t().common.skippedExists}</span>
								{:else}
									<Button variant="ghost" size="sm" onclick={() => openInReader(w)}>
										<BookOpen size={14} />
										{t().common.openInReader}
									</Button>
								{/if}
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		{/if}
	{/if}
</section>

<style>
	.page {
		display: grid;
		gap: var(--space-6);
		max-width: 1200px;
	}
	.file {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	.file-text {
		flex: 1;
		min-width: 0;
	}
	.name {
		font-size: var(--text-lg);
		font-weight: 650;
		overflow-wrap: anywhere;
	}
	.meta {
		color: var(--muted);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.pw {
		display: flex;
		align-items: flex-end;
		gap: var(--space-2);
		max-width: 480px;
	}
	.block {
		display: grid;
		gap: var(--space-4);
		padding-top: var(--space-5);
		border-top: var(--border-w) solid var(--border);
	}
	h2 {
		font-size: var(--text-lg);
		font-weight: 700;
	}
	.hint {
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.kbd {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	.mode-input {
		display: grid;
		gap: var(--space-2);
		max-width: 520px;
	}
	/* The input echoed with the bad token inverted, so it can be found at a glance. */
	.echo {
		padding: var(--space-1) var(--space-2);
		border-left: var(--border-w-strong) solid var(--fg);
		font-size: var(--text-sm);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.echo mark {
		background: var(--fg);
		color: var(--bg);
		font-weight: 700;
		padding: 0 1px;
	}
	.error,
	.warnings li {
		display: flex;
		align-items: flex-start;
		gap: var(--space-1);
		font-weight: 700;
		font-size: var(--text-sm);
	}
	.error :global(svg),
	.warnings :global(svg) {
		flex: none;
		margin-top: 2px;
	}
	.warnings {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.warnings li {
		font-weight: 600;
		font-size: var(--text-xs);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.row-text {
		min-width: 0;
		flex: 1;
	}
	.row-actions {
		display: flex;
		gap: var(--space-2);
	}
	.label {
		font-weight: 600;
	}
	.sub {
		color: var(--fg);
	}
	.options {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--space-4);
		align-items: start;
	}
	.run {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		position: sticky;
		bottom: 0;
		padding: var(--space-3) 0;
		background: var(--bg);
		border-top: var(--border-w) solid var(--border);
	}
	.results {
		display: grid;
		gap: var(--space-2);
	}
	.results-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.results ul {
		margin: 0;
		padding: 0;
		list-style: none;
		max-height: 320px;
		overflow: auto;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
	}
	.results li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-1) var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
		font-size: var(--text-sm);
	}
	.results .size {
		margin-left: auto;
	}
	.results li:last-child {
		border-bottom: 0;
	}
</style>
