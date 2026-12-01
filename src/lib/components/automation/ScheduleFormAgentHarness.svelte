<script lang="ts">
  // Test harness (portal#1926): the edit page re-renders the SAME mounted form with the reloaded schedule after a save
  // (use:enhance, no remount). `reload` stands in for that reload.
  import ScheduleForm from './ScheduleForm.svelte';
  import type { InstalledAgent } from '$lib/app-installed-agents';

  let { agents, storedAgentId }: { agents: InstalledAgent[]; storedAgentId: string | null } = $props();
  let stored = $state<string | null>(untrackedInitial());
  function untrackedInitial() { return storedAgentId; }
  export function reload(id: string | null) { stored = id; }
</script>

<ScheduleForm
  mode="edit"
  submitLabel="Save"
  nodeMemories={{ kind: 'ok', value: [] }}
  {agents}
  initial={{ name: 'Digest', entryNodeUrn: '', entryName: null, timing: null, timezone: null, agentId: stored }}
/>
