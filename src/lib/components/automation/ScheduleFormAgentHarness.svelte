<script lang="ts">
  import { untrack } from 'svelte';
  // Test harness (portal#1926): the edit page re-renders the SAME mounted form with the reloaded schedule after a save
  // (use:enhance, no remount). `reload` stands in for that reload.
  import ScheduleForm from './ScheduleForm.svelte';
  import type { InstalledAgent } from '$lib/app-installed-agents';

  let { agents: initialAgents, storedAgentId }: { agents: InstalledAgent[]; storedAgentId: string | null } = $props();
  let stored = $state<string | null>(untrackedInitial());
  function untrackedInitial() { return storedAgentId; }
  // `null` is what the edit page's loader hands the form when the roster is withheld or unreadable (portal#2894).
  let agents = $state<InstalledAgent[] | null>(untrack(() => initialAgents));
  export function setAgents(a: InstalledAgent[] | null) { agents = a; }
  export function reload(id: string | null) { stored = id; }
</script>

<ScheduleForm
  mode="edit"
  submitLabel="Save"
  nodeMemories={{ kind: 'ok', value: [] }}
  {agents}
  initial={{ name: 'Digest', entryNodeUrn: '', entryName: null, timing: null, timezone: null, agentId: stored }}
/>
