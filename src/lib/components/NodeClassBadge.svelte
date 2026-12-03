<script lang="ts">
  /**
   * portal#2695 (Holger, 2026-11-28): "the platform does not make it clear, in an easily readable form, whether a node is
   * in the first or second class". Says it, in words, wherever a node is listed or opened: Instruction for node type
   * `system`, Knowledge for every other type ($lib/definition-nodes). The word is the signal, not the colour.
   */
  import { nodeClassOf } from '$lib/definition-nodes';
  import { t } from '$lib/i18n/t';

  let { nodeType, class: className = '' }: { nodeType: string | null | undefined; class?: string } = $props();
  const cls = $derived(nodeClassOf({ nodeType }));
</script>

<span
  data-testid="node-class-badge"
  data-node-class={cls}
  class="whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium {cls === 'instruction'
    ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200'
    : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'} {className}"
>{cls === 'instruction' ? t('node-class.badge-instruction', 'Instruction') : t('node-class.badge-knowledge', 'Knowledge')}</span>
