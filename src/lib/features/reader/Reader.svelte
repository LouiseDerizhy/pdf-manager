<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import type { PDFDocumentProxy } from 'pdfjs-dist';
	import {
		BookDown,
		ChevronDown,
		ChevronLeft,
		ChevronRight,
		ChevronUp,
		CircleAlert,
		FolderOpen,
		Moon,
		PanelLeft,
		Search,
		X,
		ZoomIn,
		ZoomOut
	} from '@lucide/svelte';
	import { errorMessage } from '#lib/ipc/errors.ts';
	import type { PickedFile } from '#lib/ipc/types.ts';
	import { closePdf, fileKey, openPdf, pinPdf } from '#lib/pdf/loader.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { files } from '#lib/platform/index.ts';
	import { prefs, type RecentFile, type ScrollKind, type SpreadKind } from '#lib/prefs.svelte.ts';
	import { session } from '#lib/session.svelte.ts';
	import { Button, Dropzone, IconButton, PageHeader, TextField, toasts } from '#lib/ui/index.ts';
	import Recent from './Recent.svelte';
	import Sidebar from './Sidebar.svelte';
	import Book from './book/Book.svelte';
	import SaveBookDialog from './book/SaveBookDialog.svelte';
	import { readerAction } from './keys.ts';
	import { destPage } from './outline.ts';
	import { createViewer, type FindResult, type Viewer } from './viewer.ts';
	import {
		LAYOUT_OPTIONS,
		VIEW_MODES,
		ZOOM_PRESETS,
		modeOf,
		zoomLabel,
		zoomPresetLabel,
		type ViewMode
	} from './state.ts';

	const gw = files();

	// ---- document -------------------------------------------------------------
	let current = $state<PickedFile | null>(null);
	let doc = $state.raw<PDFDocumentProxy | null>(null);
	let loading = $state(false);
	let needsPassword = $state(false);
	let password = $state('');
	let passwordError = $state<string | null>(null);
	let failure = $state<{ file: PickedFile; message: string; missing: boolean } | null>(null);
	let dragging = $state(false);

	// ---- view -----------------------------------------------------------------
	let viewer = $state.raw<Viewer | null>(null);
	let container = $state<HTMLDivElement | null>(null);
	let viewerEl = $state<HTMLDivElement | null>(null);
	let page = $state(1);
	let scale = $state(1);
	let scaleValue = $state('auto');
	let aspect = $state(1 / Math.SQRT2);
	let narrow = $state(false);
	/** Narrow screens: the sidebar overlays the page and closes after a jump. */
	let overlayOpen = $state(false);
	const rp = $derived(prefs.data.reader);
	const pageCount = $derived(doc?.numPages ?? 0);
	const sidebarShown = $derived(!!doc && (narrow ? overlayOpen : rp.sidebar !== null));
	const sidebarKind = $derived(rp.sidebar ?? 'thumbs');
	const viewMode = $derived(modeOf(rp.scroll, rp.spread, rp.book));
	const book = $derived(rp.book);
	let bookView = $state<ReturnType<typeof Book> | null>(null);
	let saveBookOpen = $state(false);
	/** Night page colours from the theme tokens (PDF.js and book view take them as values). */
	function nightColors() {
		const css = getComputedStyle(document.documentElement);
		return {
			background: css.getPropertyValue('--night-paper').trim(),
			foreground: css.getPropertyValue('--night-ink').trim()
		};
	}

	// ---- find -----------------------------------------------------------------
	let findOpen = $state(false);
	let query = $state('');
	let found = $state<FindResult | null>(null);
	let findInput = $state<HTMLInputElement | null>(null);
	let pageInput = $state<HTMLInputElement | null>(null);
	let pageText = $state('1');

	onMount(() => {
		let off: (() => void) | undefined;
		gw.onDrop(
			(f) => f[0] && void open(f[0]),
			(over) => (dragging = over)
		).then((u) => (off = u));
		const mq = matchMedia('(max-width: 720px)');
		const onMq = () => (narrow = mq.matches);
		onMq();
		mq.addEventListener('change', onMq);
		void prefs.load().then(() => {
			const handed = session.readerFile;
			if (handed) {
				session.readerFile = null;
				void open(handed);
			}
		});
		return () => {
			off?.();
			mq.removeEventListener('change', onMq);
			release();
		};
	});

	/** Drop the open document and its viewer. */
	function release() {
		viewer?.destroy();
		viewer = null;
		if (current) {
			pinPdf(current.file, false);
			closePdf(fileKey(current.file));
		}
		doc = null;
	}

	async function pick() {
		try {
			const picked = await gw.pickPdfs(false);
			if (picked[0]) await open(picked[0]);
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function open(file: PickedFile) {
		if (current && fileKey(current.file) === fileKey(file.file) && doc) return;
		release();
		current = file;
		failure = null;
		needsPassword = false;
		password = '';
		passwordError = null;
		findOpen = false;
		query = '';
		found = null;
		await load();
	}

	async function load() {
		const file = current;
		if (!file) return;
		loading = true;
		pinPdf(file.file, true);
		try {
			const d = await openPdf(file.file, needsPassword ? password : null);
			if (current !== file) return;
			const first = await d.getPage(1);
			const vp = first.getViewport({ scale: 1 });
			aspect = vp.width / vp.height;
			doc = d;
			needsPassword = false;
			passwordError = null;
			const seen = prefs.recentFor(file.file);
			page = seen ? Math.min(Math.max(1, seen.page), d.numPages) : 1;
			pageText = String(page);
			remember();
		} catch (e) {
			pinPdf(file.file, false);
			if (current !== file) return;
			const err = e as { name?: string; code?: number };
			if (err?.name === 'PasswordException') {
				// PasswordResponses: 1 = needed, 2 = incorrect.
				if (needsPassword && err.code === 2) passwordError = t().reader.wrongPassword;
				needsPassword = true;
			} else {
				const missing = !(err?.name && /PDF|Exception/.test(err.name));
				failure = {
					file,
					missing,
					message: missing
						? t().reader.missing(file.name, errorMessage(e))
						: t().reader.unreadable(file.name)
				};
				current = null;
			}
		} finally {
			loading = false;
		}
	}

	function remember() {
		if (!current || !doc) return;
		prefs.touchRecent({
			file: current.file,
			name: current.name,
			size: current.size,
			openedAt: Date.now(),
			page,
			pageCount: doc.numPages
		});
	}

	function closeDoc() {
		remember();
		release();
		current = null;
	}

	function openRecent(r: RecentFile) {
		void open({ file: r.file, name: r.name, size: r.size });
	}

	// ---- viewer lifecycle -----------------------------------------------------
	// Rebuilt when the document or night mode changes (PDF.js takes page colours only
	// at construction). The current page carries over.
	$effect(() => {
		const d = doc;
		const el = container;
		const inner = viewerEl;
		const night = rp.night;
		if (!d || !el || !inner) return;
		const startAt = untrack(() => page);
		const v = createViewer({
			container: el,
			viewer: inner,
			doc: d,
			pageColors: night ? nightColors() : null,
			events: {
				onReady() {
					const r = prefs.data.reader;
					v.setScroll(r.scroll);
					v.setSpread(r.spread);
					v.setZoom(r.zoom || 'auto');
					v.goTo(startAt);
				},
				onPage(n) {
					page = n;
					pageText = String(n);
					remember();
				},
				onScale(value, s) {
					scale = s;
					scaleValue = value;
				},
				onFind(r) {
					found = r;
				}
			}
		});
		viewer = v;
		return () => {
			v.destroy();
			if (viewer === v) viewer = null;
		};
	});

	// Re-run the search after a rebuild (night mode) so highlights come back.
	$effect(() => {
		const v = viewer;
		untrack(() => {
			if (v && findOpen && query) v.find(query, {});
		});
	});

	// ---- actions --------------------------------------------------------------
	function go(n: number) {
		if (book) bookView?.go(n);
		else viewer?.goTo(n);
	}
	function step(dir: 1 | -1) {
		if (book) {
			if (dir > 0) bookView?.next();
			else bookView?.prev();
			return;
		}
		if (!viewer) return;
		const p = viewer.pdf;
		if (dir > 0) p.nextPage();
		else p.previousPage();
	}

	function setMode(m: ViewMode) {
		if (m === 'book') {
			if (findOpen) closeFind();
			prefs.setReader({ book: true });
			return;
		}
		const { scroll, spread } = VIEW_MODES.find((v) => v.value === m)!;
		// Leaving book view builds a fresh PDF.js viewer, which reads these on start.
		prefs.setReader({ scroll, spread, book: false });
		viewer?.setScroll(scroll as ScrollKind);
		viewer?.setSpread(spread as SpreadKind);
	}

	/** Give the keyboard back to the pages (PDF.js scroller or the book). */
	function focusPages() {
		if (book) bookView?.focus();
		else container?.focus();
	}

	/** Search needs the text layer, which book view does not have. */
	function findFromBook() {
		prefs.setReader({ book: false });
		void openFind();
	}

	async function goToDest(d: unknown) {
		if (!book) return void viewer?.goToDest(d);
		if (!doc) return;
		const n = await destPage(doc, d);
		if (n) go(n);
	}

	function setZoom(value: string) {
		if (book) return;
		viewer?.setZoom(value);
		// Keep the named fits; a fixed percentage is remembered as typed.
		prefs.setReader({ zoom: value });
	}

	function zoomBy(steps: number) {
		if (book) return;
		viewer?.zoomBy(steps);
		queueMicrotask(() => prefs.setReader({ zoom: String(viewer?.pdf.currentScale ?? 1) }));
	}

	function toggleSidebar() {
		if (narrow) overlayOpen = !overlayOpen;
		else prefs.setReader({ sidebar: rp.sidebar === null ? 'thumbs' : null });
	}

	function fromSidebar(fn: () => void) {
		fn();
		if (narrow) overlayOpen = false;
	}

	async function openFind() {
		findOpen = true;
		await tick();
		findInput?.focus();
		findInput?.select();
	}

	function closeFind() {
		findOpen = false;
		found = null;
		viewer?.clearFind();
		focusPages();
	}

	function findNext(previous = false) {
		if (!query) return void openFind();
		viewer?.find(query, { again: true, previous });
	}

	function submitPage() {
		const n = Number(pageText.trim());
		if (Number.isInteger(n) && n >= 1 && n <= pageCount) go(n);
		else pageText = String(page);
	}

	const zoomOptions = $derived.by(() => {
		const list: { value: string; label: string }[] = ZOOM_PRESETS.map((z) => ({
			value: z,
			label: zoomPresetLabel(z)
		}));
		if (!list.some((z) => z.value === scaleValue)) {
			list.push({ value: scaleValue, label: zoomLabel(scale) });
		}
		return list;
	});

	function onZoomField(e: Event) {
		setZoom((e.currentTarget as HTMLSelectElement).value);
	}

	// ---- input ----------------------------------------------------------------
	function onkeydown(e: KeyboardEvent) {
		if (!doc || needsPassword) return;
		const t = e.target as HTMLElement | null;
		const typing =
			!!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
		const act = readerAction({
			key: e.key,
			ctrl: e.ctrlKey || e.metaKey,
			shift: e.shiftKey,
			alt: e.altKey,
			typing
		});
		if (!act) return;
		// Leave focused buttons and selects alone for keys they use themselves.
		if (!typing && t?.closest('[role="radiogroup"], select, [role="tree"]') && act.do !== 'find')
			return;
		switch (act.do) {
			case 'prev':
				step(-1);
				break;
			case 'next':
				step(1);
				break;
			case 'first':
				go(1);
				break;
			case 'last':
				go(pageCount);
				break;
			case 'find':
				if (book) findFromBook();
				else void openFind();
				break;
			case 'findNext':
				if (book) findFromBook();
				else findNext(act.previous);
				break;
			case 'goto':
				pageInput?.focus();
				pageInput?.select();
				break;
			case 'zoom':
				zoomBy(act.steps);
				break;
			case 'zoomReset':
				setZoom('auto');
				break;
			case 'escape':
				if (findOpen) closeFind();
				else if (overlayOpen) overlayOpen = false;
				else return;
				break;
		}
		e.preventDefault();
	}

	// Ctrl + wheel (and trackpad pinch, which arrives as Ctrl + wheel) zooms at the pointer.
	function wheelZoom(node: HTMLElement) {
		let saveTimer: ReturnType<typeof setTimeout> | undefined;
		const onWheel = (e: WheelEvent) => {
			if (!(e.ctrlKey || e.metaKey) || !viewer) return;
			e.preventDefault();
			const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
			const factor = Math.exp(-Math.max(-100, Math.min(100, dy)) / 300);
			viewer.zoomAt(factor, [e.clientX, e.clientY]);
			clearTimeout(saveTimer);
			saveTimer = setTimeout(
				() => prefs.setReader({ zoom: String(viewer?.pdf.currentScale ?? 1) }),
				400
			);
		};
		// Two-finger pinch on touch screens.
		let last = 0;
		const dist = (t: TouchList) =>
			Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
		const onStart = (e: TouchEvent) => {
			if (e.touches.length === 2) last = dist(e.touches);
		};
		const onMove = (e: TouchEvent) => {
			if (e.touches.length !== 2 || !last || !viewer) return;
			e.preventDefault();
			const d = dist(e.touches);
			const factor = d / last;
			if (Math.abs(factor - 1) < 0.04) return;
			last = d;
			const cx = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2;
			const cy = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2;
			viewer.zoomAt(factor, [cx, cy]);
		};
		const onEnd = (e: TouchEvent) => {
			if (e.touches.length < 2 && last) {
				last = 0;
				prefs.setReader({ zoom: String(viewer?.pdf.currentScale ?? 1) });
			}
		};
		node.addEventListener('wheel', onWheel, { passive: false });
		node.addEventListener('touchstart', onStart, { passive: true });
		node.addEventListener('touchmove', onMove, { passive: false });
		node.addEventListener('touchend', onEnd);
		return {
			destroy() {
				clearTimeout(saveTimer);
				node.removeEventListener('wheel', onWheel);
				node.removeEventListener('touchstart', onStart);
				node.removeEventListener('touchmove', onMove);
				node.removeEventListener('touchend', onEnd);
			}
		};
	}

	const progress = $derived(pageCount > 1 ? (page - 1) / (pageCount - 1) : 1);
	const findStatus = $derived.by(() => {
		if (!found || !query) return '';
		const m = t().reader;
		if (found.state === 'pending' && !found.total) return m.searching;
		if (found.state === 'notFound' || !found.total) return m.noMatches;
		const pos = m.matchOf(found.current, found.total);
		return found.state === 'wrapped' ? m.wrapped(pos) : pos;
	});
</script>

<svelte:window {onkeydown} />

{#if doc && current}
	<section class="reader" class:night={rp.night} aria-label={t().reader.region(current.name)}>
		<header class="bar">
			<div class="group">
				<IconButton
					label={sidebarShown ? t().reader.hideSidebar : t().reader.showSidebar}
					pressed={sidebarShown}
					onclick={toggleSidebar}
				>
					<PanelLeft />
				</IconButton>
				<p class="name" title={current.name}>{current.name}</p>
			</div>

			<div class="group pager">
				<IconButton label={t().reader.prevPage} disabled={page <= 1} onclick={() => step(-1)}>
					<ChevronLeft />
				</IconButton>
				<label class="pagebox">
					<span class="sr">{t().reader.pageBox}</span>
					<input
						bind:this={pageInput}
						bind:value={pageText}
						inputmode="numeric"
						style:width="{String(pageCount).length + 1}ch"
						onchange={submitPage}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								submitPage();
								focusPages();
							}
						}}
						onblur={() => (pageText = String(page))}
					/>
					<span class="of">/ {pageCount}</span>
				</label>
				<IconButton
					label={t().reader.nextPage}
					disabled={page >= pageCount}
					onclick={() => step(1)}
				>
					<ChevronRight />
				</IconButton>
			</div>

			<div class="group tools">
				{#if book}
					<!-- Book view fits the page to the window; zoom belongs to the other layouts. -->
					<IconButton label={t().reader.saveBook} onclick={() => (saveBookOpen = true)}>
						<BookDown />
					</IconButton>
				{:else}
					<IconButton label={t().reader.zoomOut} onclick={() => zoomBy(-1)}><ZoomOut /></IconButton>
					<select
						class="pick zoom"
						aria-label={t().reader.zoom}
						value={scaleValue}
						onchange={onZoomField}
					>
						{#each zoomOptions as z (z.value)}
							<option value={z.value}>{z.label}</option>
						{/each}
					</select>
					<IconButton label={t().reader.zoomIn} onclick={() => zoomBy(1)}><ZoomIn /></IconButton>
				{/if}
				<span class="sep" aria-hidden="true"></span>
				<select
					class="pick mode"
					aria-label={t().reader.layout}
					value={viewMode}
					onchange={(e) => setMode((e.currentTarget as HTMLSelectElement).value as ViewMode)}
				>
					{#each LAYOUT_OPTIONS as m (m)}
						<option value={m}>{t().reader.layouts[m]}</option>
					{/each}
				</select>
				<IconButton
					label={t().reader.night}
					pressed={rp.night}
					onclick={() => prefs.setReader({ night: !rp.night })}
				>
					<Moon />
				</IconButton>
				<IconButton
					label={book ? t().reader.findFromBook : t().reader.find}
					pressed={findOpen}
					onclick={() => (book ? findFromBook() : findOpen ? closeFind() : openFind())}
				>
					<Search />
				</IconButton>
				<IconButton label={t().reader.openAnother} onclick={pick}><FolderOpen /></IconButton>
				<IconButton label={t().reader.closeDoc} onclick={closeDoc}><X /></IconButton>
			</div>
			<div
				class="progress"
				role="progressbar"
				aria-label={t().reader.position}
				aria-valuemin={1}
				aria-valuemax={pageCount}
				aria-valuenow={page}
				style:--p={progress}
			></div>
		</header>

		{#if findOpen}
			<div class="find" role="search">
				<label class="findbox">
					<Search size={16} aria-hidden="true" />
					<span class="sr">{t().reader.findPlaceholder}</span>
					<input
						bind:this={findInput}
						bind:value={query}
						type="search"
						placeholder={t().reader.findPlaceholder}
						spellcheck="false"
						oninput={() => (query ? viewer?.find(query, {}) : viewer?.clearFind())}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								findNext(e.shiftKey);
							}
						}}
					/>
				</label>
				<span class="status" aria-live="polite" class:none={findStatus === t().reader.noMatches}>
					{findStatus}
				</span>
				<IconButton
					label={t().reader.prevMatch}
					disabled={!found?.total}
					onclick={() => findNext(true)}
				>
					<ChevronUp />
				</IconButton>
				<IconButton
					label={t().reader.nextMatch}
					disabled={!found?.total}
					onclick={() => findNext(false)}
				>
					<ChevronDown />
				</IconButton>
				<IconButton label={t().reader.closeFind} onclick={closeFind}><X /></IconButton>
			</div>
		{/if}

		<div class="body">
			{#if sidebarShown}
				<div class="sidebar" class:overlay={narrow}>
					<Sidebar
						file={current.file}
						{doc}
						{page}
						{aspect}
						kind={sidebarKind}
						onkind={(k) => prefs.setReader({ sidebar: k })}
						ongo={(n) => fromSidebar(() => go(n))}
						ondest={(d) => fromSidebar(() => void goToDest(d))}
					/>
				</div>
				{#if narrow}
					<button
						class="scrim"
						aria-label={t().reader.closeSidebar}
						onclick={() => (overlayOpen = false)}
					></button>
				{/if}
			{/if}
			{#if book}
				<div class="stage">
					<!-- Rebuilt for night pages: the colours are baked into the page images. -->
					{#key rp.night}
						<Book
							bind:this={bookView}
							{doc}
							start={untrack(() => page)}
							{aspect}
							colors={rp.night ? nightColors() : null}
							onpage={(n) => {
								page = n;
								pageText = String(n);
								remember();
							}}
						/>
					{/key}
				</div>
			{:else}
				<div class="stage" use:wheelZoom>
					<!-- PDF.js requires an absolutely positioned scroll container. -->
					<div
						class="scroller pdfjs-host"
						bind:this={container}
						tabindex="-1"
						role="document"
						aria-label={t().reader.pagesRegion}
					>
						<div class="pdfViewer" bind:this={viewerEl}></div>
					</div>
				</div>
			{/if}
		</div>
	</section>
	<SaveBookDialog bind:open={saveBookOpen} file={current} password={password || null} />
{:else}
	<section class="start">
		<PageHeader title={t().reader.title} lede={t().reader.lede} />

		{#if needsPassword && current}
			<form
				class="lock"
				onsubmit={(e) => {
					e.preventDefault();
					void load();
				}}
			>
				<p class="lock-title">{t().reader.locked(current.name)}</p>
				<TextField
					id="reader-password"
					label={t().common.password}
					type="password"
					bind:value={password}
					error={passwordError ?? undefined}
					autocomplete="off"
				/>
				<div class="row">
					<Button type="submit" disabled={!password || loading}>{t().common.unlock}</Button>
					<Button variant="ghost" onclick={() => ((current = null), (needsPassword = false))}>
						{t().common.cancel}
					</Button>
				</div>
			</form>
		{:else}
			{#if failure}
				<div class="failure" role="alert">
					<CircleAlert size={18} aria-hidden="true" />
					<p>{failure.message}</p>
					<div class="row">
						{#if failure.missing}
							<Button
								variant="secondary"
								onclick={() => {
									prefs.forgetRecent(failure!.file.file);
									failure = null;
								}}
							>
								{t().reader.removeFromRecent}
							</Button>
						{/if}
						<Button variant="ghost" onclick={() => (failure = null)}>{t().common.dismiss}</Button>
					</div>
				</div>
			{/if}
			<Dropzone
				title={loading ? t().reader.opening : t().reader.dropTitle}
				hint={t().reader.dropHint}
				action={t().reader.openPdf}
				active={dragging}
				onpick={pick}
				ondropfiles={(fs) => {
					const [f] = gw.adoptDroppedFiles(fs);
					if (f) void open(f);
				}}
			/>
			<Recent
				items={prefs.data.recent}
				onopen={openRecent}
				onforget={(f) => prefs.forgetRecent(f)}
			/>
		{/if}
	</section>
{/if}

<style>
	.start {
		display: grid;
		gap: var(--space-6);
		max-width: 1080px;
	}
	.lock,
	.failure {
		display: grid;
		gap: var(--space-4);
		max-width: 480px;
		padding: var(--space-5);
		border: var(--border-w-strong) solid var(--border-strong);
		border-radius: var(--radius-lg);
	}
	.lock-title,
	.failure p {
		font-weight: 650;
	}
	.failure {
		grid-template-columns: auto 1fr;
		max-width: 720px;
	}
	.failure .row {
		grid-column: 2;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	/* ---- open document: fills the content area edge to edge ---------------- */
	.reader {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr);
		background: var(--desk);
	}
	.bar {
		position: relative;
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
		gap: var(--space-1);
		min-width: 0;
	}
	.tools {
		justify-content: flex-end;
	}
	.name {
		overflow: hidden;
		font-weight: 650;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The page counter is the one loud element: big mono figures. */
	.pagebox {
		display: flex;
		align-items: baseline;
		gap: var(--space-1);
		padding: 0 var(--space-2);
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
	}
	.pagebox input {
		min-width: 3ch;
		padding: 0 2px;
		border: 0;
		border-bottom: var(--border-w-strong) solid var(--border-strong);
		background: transparent;
		color: var(--fg);
		font: inherit;
		font-size: var(--text-lg);
		font-weight: 700;
		text-align: right;
	}
	.pagebox input:focus-visible {
		outline: none;
		background: var(--fg);
		color: var(--bg);
	}
	.of {
		color: var(--muted);
		font-size: var(--text-md);
	}
	/* Reading position along the bottom edge of the toolbar. */
	.progress {
		position: absolute;
		right: 0;
		bottom: calc(-1 * var(--border-w));
		left: 0;
		height: var(--border-w-strong);
		background: linear-gradient(
			to right,
			var(--fg) calc(var(--p) * 100%),
			transparent calc(var(--p) * 100%)
		);
		transition: background var(--dur) var(--ease);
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
	.pick:hover {
		border-color: var(--border-strong);
	}
	.zoom {
		font-variant-numeric: tabular-nums;
	}
	.sep {
		width: var(--border-w);
		height: 20px;
		margin: 0 var(--space-1);
		background: var(--border);
	}

	.find {
		grid-row: 2;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border-bottom: var(--border-w) solid var(--border);
		background: var(--bg);
	}
	.findbox {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: min(360px, 100%);
		height: var(--control-h);
		padding: 0 var(--space-2);
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius);
		color: var(--muted);
	}
	.findbox input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--fg);
		font: inherit;
		outline: none;
	}
	.status {
		min-width: 12ch;
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}
	.status.none {
		color: var(--fg);
		font-weight: 700;
	}

	.body {
		/* Always the stretching row, whether or not the find bar is shown. */
		grid-row: 3;
		position: relative;
		display: flex;
		min-height: 0;
	}
	.sidebar {
		display: flex;
		min-height: 0;
	}
	.sidebar.overlay {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 3;
	}
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 2;
		border: 0;
		background: var(--overlay);
	}
	.stage {
		position: relative;
		flex: 1;
		min-width: 0;
		/* Native pinch-zoom would scale the whole UI; pinch is handled ourselves. */
		touch-action: pan-x pan-y;
	}
	.scroller {
		position: absolute;
		inset: 0;
		overflow: auto;
		outline: none;
		/* PDF.js sets "light dark" on its host; keep the app theme. */
		color-scheme: inherit;
	}

	/* ---- PDF.js viewer, restyled with tokens -------------------------------- */
	.reader :global(.pdfViewer) {
		--page-margin: var(--space-4) auto;
		--page-border: none;
		padding-bottom: var(--space-4);
	}
	.reader :global(.pdfViewer .page) {
		background: var(--paper);
		outline: var(--border-w) solid var(--border);
	}
	.reader.night :global(.pdfViewer .page) {
		background: var(--night-paper);
	}
	.reader :global(.pdfViewer.scrollPage .page),
	.reader :global(.pdfViewer .spread .page) {
		margin-block: var(--space-4);
	}
	.reader :global(.textLayer .highlight) {
		--highlight-bg-color: var(--find-hit);
		--highlight-selected-bg-color: var(--find-current);
		--highlight-backdrop-filter: none;
		--highlight-selected-backdrop-filter: none;
	}
	.reader.night :global(.textLayer .highlight) {
		--highlight-bg-color: var(--night-find-hit);
		--highlight-selected-bg-color: var(--night-find-current);
	}
	.reader :global(.textLayer ::selection) {
		background: var(--select);
	}
	.reader.night :global(.textLayer ::selection) {
		background: var(--night-find-hit);
	}
	.reader :global(.textLayer .highlight.selected) {
		outline: var(--border-w) solid var(--border-strong);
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
		.bar {
			grid-template-columns: auto minmax(0, 1fr);
			grid-template-areas: 'side pager' 'tools tools';
			row-gap: var(--space-1);
		}
		.name,
		.sep {
			display: none;
		}
		.pager {
			justify-content: flex-end;
		}
		.tools {
			grid-column: 1 / -1;
			justify-content: space-between;
		}
	}
</style>
