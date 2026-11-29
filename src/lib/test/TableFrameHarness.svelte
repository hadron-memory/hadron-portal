<script lang="ts">
  import TableFrame from '$lib/components/table/TableFrame.svelte';
  let { showSearch, showViews, showColumns }: { showSearch?: boolean; showViews?: boolean; showColumns?: boolean } = $props();
</script>

<TableFrame {showSearch} {showViews} {showColumns}>
  {#snippet controls()}<span>controls</span>{/snippet}
  <p>table</p>
</TableFrame>
