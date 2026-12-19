<script lang="ts">
	import * as cmd from '#lib/ipc/commands.ts';
	import { errorMessage } from '#lib/ipc/errors.ts';
	import type { BookLayoutPlan, ConflictPolicy, DirRef, PickedFile } from '#lib/ipc/types.ts';
	import { dirLabel, files } from '#lib/platform/index.ts';
	import { rememberOutputDir, rememberedOutputDir } from '#lib/session.svelte.ts';
	import { Button, Dialog, Select, TextField, toasts } from '#lib/ui/index.ts';
	import { t } from '#lib/i18n/index.svelte.ts';
	import { bookFileName, planNotes } from './save.ts';

	interface Props {
		open: boolean;
		file: PickedFile;
		password: string | null;
	}

	let { open = $bindable(false), file, password }: Props = $props();

	const FEATURE = 'book';
	const gw = files();

	let plan = $state<BookLayoutPlan | null>(null);
	let planError = $state<string | null>(null);
	let name = $state('');
	let outputDir = $state<DirRef | null>(null);
	let conflict = $state<ConflictPolicy>('rename');
	let saving = $state(false);

	// Fresh plan each time the dialog opens (the file may have changed on disk).
	$effect(() => {
		if (!open) return;
		const f = file;
		plan = null;
		planError = null;
		name = bookFileName(f.name);
		void (async () => {
			outputDir = rememberedOutputDir(FEATURE) ?? (await gw.defaultOutputDir(f.file));
			try {
				const p = await cmd.previewBookLayout(f.file, password);
				if (open && file === f) plan = p;
			} catch (e) {
				if (open && file === f) planError = errorMessage(e);
			}
		})();
	});

	const nameError = $derived(name.trim() ? null : t().reader.enterName);
	const canSave = $derived(!!plan && !plan.already && !!outputDir && !nameError && !saving);

	async function chooseDir() {
		try {
			const d = await gw.pickOutputDir();
			if (d) {
				outputDir = d;
				rememberOutputDir(FEATURE, d);
			}
		} catch (e) {
			toasts.push('error', errorMessage(e));
		}
	}

	async function save() {
		if (!canSave || !outputDir) return;
		saving = true;
		try {
			const w = await cmd.saveBookLayout({
				input: file.file,
				password,
				outputDir,
				fileName: name.trim().toLowerCase().endsWith('.pdf') ? name.trim() : `${name.trim()}.pdf`,
				conflict
			});
			open = false;
			if (w.skipped) {
				toasts.push('info', t().common.existsNothingSaved(w.name));
			} else {
				const saved = w.file;
				toasts.push(
					'success',
					t().common.saved(w.name),
					saved && gw.canReveal
						? {
								label: t().common.showInFolder,
								run: () => void gw.reveal(saved).catch((e) => toasts.push('error', errorMessage(e)))
							}
						: undefined
				);
			}
		} catch (e) {
			toasts.push('error', errorMessage(e));
		} finally {
			saving = false;
		}
	}
</script>

<Dialog bind:open title={t().reader.saveBookTitle}>
	<div class="content">
		{#if planError}
			<p class="error" role="alert">{planError}</p>
		{:else if !plan}
			<p class="muted">{t().reader.checking}</p>
		{:else}
			<ul class="notes">
				{#each planNotes(plan) as note (note)}
					<li>{note}</li>
				{/each}
			</ul>
			{#if !plan.already}
				<TextField
					id="book-name"
					label={t().reader.fileName}
					mono
					bind:value={name}
					error={nameError}
				/>
				<div class="folder">
					<div>
						<p class="label">{t().common.folder}</p>
						<p class="meta mono">{dirLabel(outputDir)}</p>
					</div>
					<Button size="sm" onclick={chooseDir} disabled={saving}>{t().common.changeFolder}</Button>
				</div>
				{#if gw.kind !== 'android'}
					<Select
						id="book-conflict"
						label={t().common.conflictLabel}
						bind:value={conflict}
						options={[
							{ value: 'rename', label: t().common.conflictRename },
							{ value: 'overwrite', label: t().common.conflictOverwrite },
							{ value: 'skip', label: t().common.conflictSkip }
						]}
					/>
				{/if}
			{/if}
		{/if}
	</div>
	{#snippet actions()}
		<Button variant="ghost" onclick={() => (open = false)}>
			{plan?.already ? t().common.close : t().common.cancel}
		</Button>
		{#if !plan?.already}
			<Button variant="primary" onclick={save} disabled={!canSave}>
				{saving ? t().reader.saving : t().reader.saveCopy}
			</Button>
		{/if}
	{/snippet}
</Dialog>

<style>
	.content {
		display: grid;
		gap: var(--space-4);
	}
	.notes {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding-left: var(--space-4);
	}
	.notes li:first-child {
		font-weight: 650;
	}
	.folder {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.label {
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.meta {
		color: var(--muted);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.mono {
		font-family: var(--font-mono);
	}
	.muted {
		color: var(--muted);
	}
	.error {
		font-weight: 700;
	}
</style>
