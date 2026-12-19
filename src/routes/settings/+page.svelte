<script lang="ts">
	import { i18n, t, type LocaleChoice } from '#lib/i18n/index.svelte.ts';
	import { theme, type ThemeChoice } from '#lib/theme.svelte.ts';
	import { PageHeader, SegmentedControl } from '#lib/ui/index.ts';

	let choice = $state<ThemeChoice>(theme.choice);
	let lang = $state<LocaleChoice>(i18n.choice);
	const m = $derived(t().common.settings);
</script>

<section class="page">
	<PageHeader title={m.title} lede={m.lede} />

	<div class="group">
		<h2>{m.appearance}</h2>
		<div class="row">
			<div>
				<p class="name">{m.theme}</p>
				<p class="desc">{m.themeHint}</p>
			</div>
			<SegmentedControl
				label={m.theme}
				bind:value={choice}
				options={[
					{ value: 'system', label: m.system },
					{ value: 'light', label: m.light },
					{ value: 'dark', label: m.dark }
				]}
				onchange={(v: ThemeChoice) => theme.set(v)}
			/>
		</div>
		<div class="row">
			<div>
				<p class="name">{m.language}</p>
				<p class="desc">{m.languageHint}</p>
			</div>
			<!-- Language names are written in their own language, so they can always be found. -->
			<SegmentedControl
				label={m.language}
				bind:value={lang}
				options={[
					{ value: 'system', label: m.system },
					{ value: 'en', label: 'English' },
					{ value: 'id', label: 'Bahasa Indonesia' }
				]}
				onchange={(v: LocaleChoice) => i18n.set(v)}
			/>
		</div>
	</div>

	<div class="group">
		<h2>{m.privacy}</h2>
		<p class="desc">{m.privacyText}</p>
	</div>
</section>

<style>
	.page {
		display: grid;
		gap: var(--space-6);
		max-width: 720px;
	}
	.group {
		display: grid;
		gap: var(--space-3);
	}
	h2 {
		font-size: var(--text-lg);
		font-weight: 700;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding: var(--space-4) 0;
		border-top: var(--border-w) solid var(--border);
	}
	.name {
		font-weight: 600;
	}
	.desc {
		color: var(--muted);
		font-size: var(--text-sm);
	}
</style>
