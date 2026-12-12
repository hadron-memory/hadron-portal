<script lang="ts">
  // portal#3152: holds the Approve form for as long as the Agent's page shows a boot prompt, whatever the source mode.
  import { untrack, type Snippet } from 'svelte';
  import { createBootApprove, type ApproveForm, type ReportRefusal } from './boot-approve';

  let { initial, submitted, onTab, onPress, children }: {
    initial: ApproveForm; submitted?: ApproveForm | null; onTab: boolean; onPress: () => ReportRefusal;
    children: Snippet<[ReturnType<typeof createBootApprove>]>;
  } = $props();
  const approve = untrack(() => createBootApprove(submitted ?? initial, () => onPress()));
  // A message does not stay for the reader's next visit to the tab.
  $effect(() => { if (!onTab) untrack(() => approve.message.set(undefined)); });
</script>

{@render children(approve)}
