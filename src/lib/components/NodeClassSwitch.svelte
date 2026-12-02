<script lang="ts">
  /**
   * portal#2695: the switch between the two views of a memory, Knowledge and Instructions
   * (decision record hrn:node:hadronmemory.com:hadron-dev-team-shared:decisions:2026-11-27-holger-rulings-to-bo-system-nodes-and-roles, sections 8 and 9). Plain labels, one control, no mode dropdown;
   * the state is the caller's (the URL's `class=`), so a link and a reload keep it. The hint under it says what the other
   * view holds, in the reader's words, so the control is understood without opening it.
   */
  import ViewToggle from './ViewToggle.svelte';
  import { t } from '$lib/i18n/t';
  import type { NodeClassView } from '$lib/node-class-view';

  let { value, onselect, class: className = '' }: { value: NodeClassView; onselect: (view: NodeClassView) => void; class?: string } = $props();
  const options = $derived([
    { id: 'knowledge' as const, label: t('node-class.knowledge', 'Knowledge') },
    { id: 'instructions' as const, label: t('node-class.instructions', 'Instructions') },
  ]);
</script>

<div class="flex flex-col gap-1 {className}" data-testid="node-class-switch">
  <ViewToggle label={t('node-class.label', 'Show')} {options} {value} {onselect} />
  <p class="text-xs text-zinc-500 dark:text-zinc-400" data-testid="node-class-hint">
    {value === 'instructions'
      ? t('node-class.hint-instructions', 'Instructions for an LLM: conversations, stages, prompts and boot prompts.')
      : t('node-class.hint-knowledge', 'Knowledge: everything that is not an instruction.')}
  </p>
</div>
