<script lang="ts">
	import FeatureStart from '#lib/features/FeatureStart.svelte';
</script>

<FeatureStart
	title="Compress"
	lede="Make PDFs smaller. Most of the saving comes from lowering image quality; files that are mostly text shrink very little."
	dropTitle="Drop PDFs to compress"
	dropHint="Several files at once is fine. If a result would be larger, the original is kept."
	action="Choose PDFs"
	multiple
/>
