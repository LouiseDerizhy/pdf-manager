<script lang="ts">
	import { theme, type ThemeChoice } from '#lib/theme.svelte.ts';
	import { PageHeader, SegmentedControl } from '#lib/ui/index.ts';

	let choice = $state<ThemeChoice>(theme.choice);
</script>

<section class="page">
	<PageHeader title="Settings" lede="Preferences are stored on this device only." />

	<div class="group">
		<h2>Appearance</h2>
		<div class="row">
			<div>
				<p class="name">Theme</p>
				<p class="desc">System follows your computer's light or dark setting.</p>
			</div>
			<SegmentedControl
				label="Theme"
				bind:value={choice}
				options={[
					{ value: 'system', label: 'System' },
					{ value: 'light', label: 'Light' },
					{ value: 'dark', label: 'Dark' }
				]}
				onchange={(v: ThemeChoice) => theme.set(v)}
			/>
		</div>
	</div>

	<div class="group">
		<h2>Privacy</h2>
		<p class="desc">
			PDF Manager works fully offline. It makes no network requests and sends no usage data.
		</p>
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
