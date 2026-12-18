<script lang="ts">
	import { Dropzone, PageHeader, toasts } from '#lib/ui/index.ts';

	interface Props {
		title: string;
		lede: string;
		dropTitle: string;
		dropHint: string;
		action: string;
		multiple?: boolean;
	}

	let { title, lede, dropTitle, dropHint, action, multiple = false }: Props = $props();

	// Phase 0 placeholder: real file access goes through FileGateway (Phase 2).
	function pending() {
		toasts.push('info', 'Opening files is not connected yet in this build.');
	}
</script>

<section class="page">
	<PageHeader {title} {lede} />
	<Dropzone
		title={dropTitle}
		hint={dropHint}
		{action}
		{multiple}
		onpick={pending}
		ondropfiles={pending}
	/>
</section>

<style>
	.page {
		display: grid;
		gap: var(--space-6);
		max-width: 1080px;
	}
</style>
