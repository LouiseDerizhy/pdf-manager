<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		ArrowDown,
		ArrowUp,
		BookOpen,
		CircleAlert,
		FolderOpen,
		GripVertical,
		Plus,
		RotateCw,
		X
	} from '@lucide/svelte';
	import * as cmd from '#lib/ipc/commands.ts';
	import { errorMessage, isKind, mergeWarningMessage } from '#lib/ipc/errors.ts';
	import type {
		AppError,
		ConflictPolicy,
		DirRef,
		MergePlan,
		PdfInfo,
		PickedFile,
		Progress,
		WrittenFile
	} from '#lib/ipc/types.ts';
	import Thumb from '#lib/pdf/Thumb.svelte';
	import { closePdf, fileKey } from '#lib/pdf/loader.ts';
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
	import { formatBytes } from '../splitter/state.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import ResultSheet from './ResultSheet.svelte';
	import {
		SORTS,
		TARGETS,
		buildRequest,
		defaultOutputName,
		defaultSize,
		move,
		nextRotation,
		sortFiles,
		withPdfExtension,
		type Rotation,
		type SortKey
	} from './state.ts';

	const gw = gateway();
	const FEATURE = 'merge';
	const ANDROID_LARGE = 200 * 1024 * 1024;

	interface Entry {
		id: number;
		picked: PickedFile;
		info: PdfInfo | null;
		ranges: string;
		rotate: Rotation;
		needsPassword: boolean;
		password: string;
		passwordError: string | null;
		loadError: string | null;
	}

	let nextId = 0;
	let entries = $state<Entry[]>([]);
	let dragging = $state(false);

	let size = $state(defaultSize());
	let blankAfterOdd = $state(false);
	let fileBookmarks = $state(true);
	let keepBookmarks = $state(true);

	let outputDir = $state<DirRef | null>(null);
	let remembered = $state(false);
	let fileName = $state('');
	let nameTouched = $state(false);
	let conflict = $state<ConflictPolicy>('rename');

	let plan = $state<MergePlan | null>(null);
	let planError = $state<AppError | null>(null);
	let running = $state(false);
	let jobId = $state<number | null>(null);
	let progress = $state<Progress | null>(null);
	let result = $state<WrittenFile | null>(null);

	const ready = $derived(entries.length > 0 && entries.every((e) => e.info));
	const pageTotal = $derived(plan?.pages.length ?? 0);
	const errorFile = $derived(
		planError && 'kind' in planError && planError.kind === 'inFile' ? planError.file : null
	);
	const generalError = $derived(planError && errorFile === null ? errorMessage(planError) : null);
	const canRun = $derived(
		!!plan && entries.length >= 2 && !!outputDir && !running && !entries.some((e) => !e.info)
	);

	onMount(() => {
		let off: (() => void) | undefined;
		gw.onDrop(
			(f) => !running && add(f),
			(over) => (dragging = over)
		).then((u) => (off = u));
		// Reader "Send to Merge".
		if (session.mergeFiles.length) {
			const handed = session.mergeFiles;
			session.mergeFiles = [];
			void add(handed);
		}
		return () => off?.();
	});

	// Live plan (debounced) whenever files, pages or options change.
	$effect(() => {
		if (!ready) {
			plan = null;
			return;
		}
		const pages = entries.map((e) => e.info!.pages);
		const request = buildRequest(entries, size, { blankAfterOdd, fileBookmarks, keepBookmarks });
		const t = setTimeout(async () => {
			try {
				plan = await cmd.previewMerge(pages, request);
				planError = null;
			} catch (e) {
				plan = null;
				planError = e as AppError;
			}
		}, 150);
		return () => clearTimeout(t);
	});

	$effect(() => {
		if (!nameTouched) fileName = defaultOutputName(entries[0]?.picked.name, t().merge.defaultName);
	});

	async function pick() {
		try {
			add(await gw.pickPdfs(true));
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function add(picked: PickedFile[]) {
		if (!picked.length) return;
		result = null;
		progress = null;
		const fresh = picked.map((p) => ({
			id: nextId++,
			picked: p,
			info: null,
			ranges: '',
			rotate: 0 as Rotation,
			needsPassword: false,
			password: '',
			passwordError: null,
			loadError: null
		}));
		const first = entries.length === 0;
		entries = [...entries, ...fresh];
		if (first) {
			const saved = rememberedOutputDir(FEATURE);
			remembered = !!saved;
			outputDir = saved ?? (await gw.defaultOutputDir(fresh[0]!.picked.file));
		}
		const total = entries.reduce((s, e) => s + e.picked.size, 0);
		if (gw.kind === 'android' && total > ANDROID_LARGE) {
			toasts.push('info', t().merge.largeFiles);
		}
		await Promise.all(fresh.map((f) => load(f.id)));
	}

	const find = (id: number) => entries.find((e) => e.id === id);

	async function load(id: number) {
		const e = find(id);
		if (!e) return;
		try {
			const info = await cmd.inspectFile(e.picked.file, e.needsPassword ? e.password : null);
			const cur = find(id);
			if (cur) {
				cur.info = info;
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
		const e = find(id);
		if (e && !entries.some((o) => o.id !== id && fileKey(o.picked.file) === fileKey(e.picked.file)))
			closePdf(fileKey(e.picked.file));
		entries = entries.filter((x) => x.id !== id);
		result = null;
	}

	function moveTo(from: number, to: number) {
		entries = move(entries, from, to);
	}

	function sortBy(key: SortKey) {
		entries = sortFiles(entries, key);
	}

	// ---- pointer reorder (HTML5 drag & drop is off: the window takes file drops) ----
	let listEl = $state<HTMLOListElement>();
	let dragId = $state<number | null>(null);

	function startDrag(e: PointerEvent, id: number) {
		if (e.button !== 0 || running) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragId = id;
	}

	function onDrag(e: PointerEvent) {
		if (dragId === null || !listEl) return;
		const rows = [...listEl.querySelectorAll<HTMLElement>(':scope > li')];
		const from = entries.findIndex((x) => x.id === dragId);
		let to = rows.findIndex((r) => {
			const b = r.getBoundingClientRect();
			return e.clientY < b.top + b.height / 2;
		});
		if (to === -1) to = rows.length - 1;
		else if (to > from) to -= 1;
		if (to !== from) moveTo(from, to);
	}

	function endDrag() {
		dragId = null;
	}

	function handleKey(e: KeyboardEvent, index: number) {
		if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
			e.preventDefault();
			moveTo(index, index + (e.key === 'ArrowUp' ? -1 : 1));
			// Keep focus on the moved row's handle.
			const id =
				entries[Math.max(0, Math.min(entries.length - 1, index + (e.key === 'ArrowUp' ? -1 : 1)))]
					?.id;
			requestAnimationFrame(() =>
				listEl?.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus()
			);
		}
	}

	// ---- save & run -------------------------------------------------------------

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
		if (!plan || !outputDir || !canRun) return;
		running = true;
		result = null;
		progress = null;
		try {
			const res = await cmd.mergeFiles(
				{
					inputs: entries.map((e) => e.picked.file),
					passwords: entries.map((e) => (e.needsPassword ? e.password : null)),
					plan,
					outputDir,
					fileName: withPdfExtension(fileName),
					conflict
				},
				(ev) => {
					if (ev.event === 'started') jobId = ev.jobId;
					else if (ev.event === 'progress') progress = ev;
				}
			);
			result = res.written[0] ?? null;
			if (result?.skipped) toasts.push('info', t().common.existsNothingSaved(result.name));
			else if (result) toasts.push('success', t().merge.merged(result.name));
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
		if (result?.file)
			await gw.reveal(result.file).catch((e) => toasts.push('error', errorMessage(e)));
	}

	function openInReader() {
		if (!result?.file) return;
		session.readerFiles = [{ file: result.file, name: result.name, size: result.bytes }];
		goto(resolve('/read'));
	}

	function onkeydown(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
			e.preventDefault();
			run();
		}
	}

	const pagesOf = (e: Entry) => (e.info ? t().common.pages(e.info.pageCount) : '…');
	const hasLinks = $derived(entries.some((e) => e.info?.hasAnnotations || e.info?.hasForms));
	const names = $derived(entries.map((e) => e.picked.name));
</script>

<svelte:window {onkeydown} />

<section class="page">
	<PageHeader title={t().merge.title} lede={t().merge.lede} />

	{#if entries.length === 0}
		<Dropzone
			title={gw.kind === 'android' ? t().merge.dropTitleAndroid : t().merge.dropTitle}
			hint={t().merge.dropHint}
			action={t().common.choosePdfs}
			multiple
			active={dragging}
			onpick={pick}
			ondropfiles={(f) => add(gw.adoptDroppedFiles(f))}
		/>
	{:else}
		<section class="block" aria-labelledby="order">
			<div class="head">
				<h2 id="order">{t().merge.order}</h2>
				<div class="sorts" role="group" aria-label={t().merge.sortLabel}>
					{#each SORTS as s (s)}
						<Button variant="ghost" size="sm" onclick={() => sortBy(s)} disabled={running}>
							{t().merge.sorts[s]}
						</Button>
					{/each}
				</div>
			</div>

			<ol
				class="files"
				class:dragging={dragId !== null}
				bind:this={listEl}
				onpointermove={onDrag}
				onpointerup={endDrag}
				onpointercancel={endDrag}
			>
				{#each entries as e, i (e.id)}
					<li
						class="row"
						class:lifted={dragId === e.id}
						class:bad={errorFile === i || !!e.loadError}
						animate:flip={{ duration: dragId === null ? 160 : 100 }}
					>
						<button
							type="button"
							class="handle"
							data-handle={e.id}
							aria-label={t().merge.moveHandle(e.picked.name)}
							onpointerdown={(ev) => startDrag(ev, e.id)}
							onkeydown={(ev) => handleKey(ev, i)}
							disabled={running}
						>
							<GripVertical size={16} aria-hidden="true" />
						</button>
						<span class="pos mono" aria-hidden="true">{i + 1}</span>
						<div class="thumb">
							{#if e.info}
								<div class="turn" style:transform="rotate({e.rotate}deg)">
									<Thumb
										file={e.picked.file}
										page={1}
										width={36}
										aspect={(e.info.pages[0]?.width ?? 1) / (e.info.pages[0]?.height ?? 1)}
									/>
								</div>
							{/if}
						</div>
						<div class="about">
							<p class="name">{e.picked.name}</p>
							<p class="meta mono">{pagesOf(e)} · {formatBytes(e.picked.size)}</p>
							{#if e.loadError}
								<p class="error">
									<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />{e.loadError}
								</p>
							{:else if errorFile === i && planError}
								<p class="error" role="alert">
									<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />{errorMessage(
										'error' in planError ? planError.error : planError
									)}
								</p>
							{/if}
						</div>

						{#if e.needsPassword && !e.info}
							<form
								class="pw"
								onsubmit={(ev) => {
									ev.preventDefault();
									load(e.id);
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
						{:else}
							<div class="ranges">
								<TextField
									id="ranges-{e.id}"
									label={t().merge.pages}
									mono
									placeholder={t().merge.allPages}
									bind:value={e.ranges}
									disabled={!e.info || running}
								/>
							</div>
						{/if}

						<div class="actions">
							<IconButton
								label={t().merge.turn(e.picked.name, e.rotate)}
								onclick={() => (e.rotate = nextRotation(e.rotate))}
								disabled={running}
							>
								<RotateCw size={16} />
							</IconButton>
							{#if e.rotate}<span class="deg mono">{e.rotate}°</span>{/if}
							<IconButton
								label={t().merge.moveUp(e.picked.name)}
								onclick={() => moveTo(i, i - 1)}
								disabled={i === 0 || running}
							>
								<ArrowUp size={16} />
							</IconButton>
							<IconButton
								label={t().merge.moveDown(e.picked.name)}
								onclick={() => moveTo(i, i + 1)}
								disabled={i === entries.length - 1 || running}
							>
								<ArrowDown size={16} />
							</IconButton>
							<IconButton
								label={t().merge.remove(e.picked.name)}
								onclick={() => remove(e.id)}
								disabled={running}
							>
								<X size={16} />
							</IconButton>
						</div>
					</li>
				{/each}
			</ol>
			<div class="add">
				<Button onclick={pick} disabled={running}><Plus size={14} /> {t().merge.add}</Button>
				{#if entries.length === 1}<span class="hint">{t().merge.addOneMore}</span>{/if}
			</div>
		</section>

		<section class="block" aria-labelledby="size">
			<h2 id="size">{t().merge.pageSize}</h2>
			<SegmentedControl
				label={t().merge.pageSize}
				value={size.uniform ? 'uniform' : 'keep'}
				onchange={(v) => (size.uniform = v === 'uniform')}
				options={[
					{ value: 'keep', label: t().merge.keepSizes },
					{ value: 'uniform', label: t().merge.oneSize }
				]}
			/>
			{#if size.uniform}
				<div class="grid">
					<Select
						id="merge-target"
						label={t().merge.size}
						bind:value={size.target}
						options={TARGETS.map((v) => ({ value: v, label: t().merge.targets[v] }))}
					/>
					{#if size.target === 'custom'}
						<div class="pair">
							<TextField
								id="merge-w"
								label={t().merge.width}
								type="number"
								min="1"
								bind:value={size.customWidthMm}
							/>
							<TextField
								id="merge-h"
								label={t().merge.height}
								type="number"
								min="1"
								bind:value={size.customHeightMm}
							/>
						</div>
					{/if}
					{#if size.target !== 'firstPage' && size.target !== 'largest'}
						<Select
							id="merge-orientation"
							label={t().merge.orientation}
							bind:value={size.orientation}
							options={[
								{ value: 'majority', label: t().merge.majority },
								{ value: 'portrait', label: t().merge.portrait },
								{ value: 'landscape', label: t().merge.landscape }
							]}
						/>
					{/if}
					<div class="field">
						<span class="label" id="merge-scaling-label">{t().merge.fit}</span>
						<SegmentedControl
							label={t().merge.fitLabel}
							bind:value={size.scaling}
							options={[
								{ value: 'fit', label: t().merge.fitWhole },
								{ value: 'fill', label: t().merge.fitFill }
							]}
						/>
					</div>
					<TextField
						id="merge-margin"
						label={t().merge.margin}
						type="number"
						min="0"
						step="1"
						bind:value={size.marginMm}
					/>
					<Toggle
						id="merge-autorotate"
						label={t().merge.autoRotate}
						hint={t().merge.autoRotateHint}
						bind:checked={size.autoRotate}
					/>
				</div>
				{#if hasLinks}
					<p class="note">
						<CircleAlert size={16} strokeWidth={2.5} aria-hidden="true" />
						{t().merge.linksRemoved}
					</p>
				{/if}
			{/if}
		</section>

		<section class="block" aria-labelledby="extras">
			<h2 id="extras">{t().merge.options}</h2>
			<div class="options">
				<Toggle
					id="merge-file-bookmarks"
					label={t().merge.fileBookmarks}
					hint={t().merge.fileBookmarksHint}
					bind:checked={fileBookmarks}
				/>
				<Toggle
					id="merge-keep-bookmarks"
					label={t().merge.keepBookmarks}
					bind:checked={keepBookmarks}
				/>
				<Toggle
					id="merge-blank"
					label={t().merge.blank}
					hint={t().merge.blankHint}
					bind:checked={blankAfterOdd}
				/>
			</div>
		</section>

		<section class="block" aria-labelledby="preview">
			<div class="head">
				<h2 id="preview">{t().merge.result}</h2>
				{#if plan}<span class="meta mono">{t().common.pages(pageTotal)}</span>{/if}
			</div>
			{#if generalError}
				<p class="error" role="alert">
					<CircleAlert size={16} strokeWidth={2.5} aria-hidden="true" />{generalError}
				</p>
			{/if}
			{#if plan && ready}
				{#if plan.warnings.filter((w) => w.kind !== 'annotationsDropped').length}
					<ul class="warnings">
						{#each plan.warnings.filter((w) => w.kind !== 'annotationsDropped') as w, k (k)}
							<li>
								<CircleAlert size={14} strokeWidth={2.5} aria-hidden="true" />{mergeWarningMessage(
									w,
									names
								)}
							</li>
						{/each}
					</ul>
				{/if}
				<ResultSheet
					{plan}
					sources={entries.map((e) => ({ file: e.picked.file, info: e.info! }))}
				/>
			{:else if !generalError && errorFile === null}
				<p class="hint">
					{entries.some((e) => e.needsPassword && !e.info)
						? t().merge.unlockFirst
						: t().merge.readingFiles}
				</p>
			{/if}
		</section>

		<section class="block" aria-labelledby="save">
			<h2 id="save">{t().common.save}</h2>
			<div class="save-grid">
				<TextField
					id="merge-name"
					label={t().merge.fileName}
					mono
					bind:value={fileName}
					oninput={() => (nameTouched = true)}
				/>
				<div class="row-folder">
					<div class="folder-text">
						<p class="label">{t().common.folder}</p>
						<p class="meta mono">{dirLabel(outputDir)}</p>
					</div>
					<div class="folder-actions">
						{#if remembered}
							<Button variant="ghost" size="sm" onclick={useSourceFolder}>
								{gw.hasDefaultOutputDir ? t().merge.useFirstFolder : t().common.useAppDocuments}
							</Button>
						{/if}
						<Button size="sm" onclick={chooseDir} disabled={running}>
							{t().common.changeFolder}
						</Button>
					</div>
				</div>
				{#if gw.kind !== 'android'}
					<Select
						id="merge-conflict"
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
				{t().merge.run(entries.length, plan ? pageTotal : null)}
			</Button>
			{#if running}<Button onclick={cancel}>{t().common.cancel}</Button>{/if}
			{#if !outputDir}<span class="hint">{t().merge.chooseFolder}</span>{/if}
			{#if canRun}<span class="hint kbd">{t().common.ctrlEnter}</span>{/if}
		</div>

		{#if running || progress}
			<ProgressBar
				label={running ? t().merge.running : t().common.done}
				value={progress && progress.total ? progress.done / progress.total : null}
				detail={progress ? t().merge.progress(progress.done, progress.total) : ''}
			/>
		{/if}

		{#if result && !running}
			<div class="result">
				<p class="name mono">{result.name}</p>
				{#if !result.skipped}<span class="meta mono">{formatBytes(result.bytes)}</span>{/if}
				<div class="folder-actions">
					{#if gw.canReveal}
						<Button size="sm" onclick={reveal}>
							<FolderOpen size={14} />
							{t().common.openFolder}
						</Button>
					{/if}
					{#if !result.skipped}
						<Button size="sm" onclick={openInReader}>
							<BookOpen size={14} />
							{t().common.openInReader}
						</Button>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</section>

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
	.sorts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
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

	/* ---- file list: a stack of sheets you can shuffle ---- */
	.files {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
	}
	.files.dragging {
		user-select: none;
		cursor: grabbing;
	}
	.row {
		display: grid;
		grid-template-columns: auto 24px 48px minmax(0, 1fr) minmax(120px, 180px) auto;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3);
		background: var(--bg);
		border-bottom: var(--border-w) solid var(--border);
	}
	.row:last-child {
		border-bottom: 0;
	}
	.row.lifted {
		position: relative;
		z-index: 1;
		outline: var(--border-w-strong) solid var(--fg);
		outline-offset: -2px;
	}
	.row.bad {
		box-shadow: inset var(--border-w-strong) 0 0 var(--fg);
	}
	.handle {
		display: grid;
		place-items: center;
		width: 28px;
		height: 40px;
		padding: 0;
		border: 0;
		border-radius: var(--radius);
		background: none;
		color: var(--muted);
		cursor: grab;
		touch-action: none;
	}
	@media (hover: hover) {
		.handle:hover {
			background: var(--surface);
			color: var(--fg);
		}
	}
	.pos {
		color: var(--muted);
		font-size: var(--text-sm);
		text-align: right;
	}
	.thumb {
		display: grid;
		place-items: center;
		height: 52px;
	}
	.turn {
		transition: transform var(--dur) var(--ease);
	}
	.about {
		min-width: 0;
	}
	.name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.ranges :global(label) {
		font-size: var(--text-xs);
	}
	.pw {
		display: flex;
		align-items: flex-end;
		gap: var(--space-2);
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.deg {
		min-width: 3ch;
		font-size: var(--text-xs);
	}
	.add {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.error,
	.note,
	.warnings li {
		display: flex;
		align-items: flex-start;
		gap: var(--space-1);
		font-weight: 700;
		font-size: var(--text-sm);
	}
	.error :global(svg),
	.note :global(svg),
	.warnings :global(svg) {
		flex: none;
		margin-top: 2px;
	}
	.note {
		font-weight: 600;
		max-width: 72ch;
	}
	.warnings {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.grid,
	.options {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--space-4);
		align-items: start;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}
	.field {
		display: grid;
		gap: var(--space-1);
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
		flex: 1;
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
		position: sticky;
		bottom: 0;
		z-index: 2;
		padding: var(--space-3) 0;
		background: var(--bg);
		border-top: var(--border-w) solid var(--border);
	}
	.result {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-lg);
	}
	.result .name {
		flex: 1;
		min-width: 0;
	}

	/* Narrow screens: the row folds into two lines. */
	@media (max-width: 720px) {
		.row {
			grid-template-columns: auto 48px minmax(0, 1fr);
			grid-template-areas:
				'handle thumb about'
				'ranges ranges ranges'
				'actions actions actions';
		}
		.handle {
			grid-area: handle;
			width: var(--touch-min);
			height: var(--touch-min);
		}
		.pos {
			display: none;
		}
		.thumb {
			grid-area: thumb;
		}
		.about {
			grid-area: about;
		}
		.ranges,
		.pw {
			grid-area: ranges;
		}
		.actions {
			grid-area: actions;
			justify-content: flex-end;
		}
	}
</style>
