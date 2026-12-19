<script lang="ts">
	import { i18n, t, type LocaleChoice } from '#lib/i18n/index.svelte.ts';
	import { theme, type ThemeChoice } from '#lib/theme.svelte.ts';
	import { PageHeader, SegmentedControl } from '#lib/ui/index.ts';

	let choice = $state<ThemeChoice>(theme.choice);
	let lang = $state<LocaleChoice>(i18n.choice);
	const m = $derived(t().common.settings);
	// The credit is a name, so it is the same in every language.
	const COPYRIGHT = '© 2026 Louise Derizhy';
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

	<div class="group about">
		<h2>{m.about}</h2>
		<div class="credit">
			<p class="name">{t().common.appName}</p>
			<p class="desc mono">{m.version(__APP_VERSION__)}</p>
			<p class="desc">{m.license}</p>
			<p class="copy">{COPYRIGHT}</p>
		</div>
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
	.credit {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-4) 0;
		border-top: var(--border-w) solid var(--border);
	}
	.mono {
		font-family: var(--font-mono);
	}
	.copy {
		margin-top: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 600;
	}
</style>
