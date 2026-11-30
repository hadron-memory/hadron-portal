<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  // #395 — "Merge node": folds a source node into a target. Second consumer of
  // the command-page framework, exercising the multiselect (include) + checkbox
  // (deleteSource) field kinds. Renders a link to the surviving target node.
  import { untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import CommandForm from '$lib/components/commands/CommandForm.svelte';
  import type { CommandField, CommandFieldValue } from '$lib/components/commands/command-field';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';
  import { mergeNodeSchema } from './schema';

  type MergeNodeForm = Infer<typeof mergeNodeSchema, 'zod4'>;
  type MergeNodeSuperform = SuperValidated<MergeNodeForm, App.Superforms.Message, MergeNodeForm>;

  let { form, data }: { form: ActionData; data: PageData } = $props();
  const initialForm = untrack(() => (form?.form ?? data.form) as MergeNodeSuperform);
  const {
    form: commandForm,
    errors: commandErrors,
    message: commandMessage,
    submitting: commandSubmitting,
    enhance: commandEnhance,
  } = superForm<MergeNodeForm, App.Superforms.Message, MergeNodeForm>(initialForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => commandMessage, postFailureText({ kind: 'create', what: t('form.merge-node.unconfirmed', 'the merge'), checkIn: t('form.merge-node.unconfirmed.check', 'the target node') })),
    validators: zod4Client(mergeNodeSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });

  // The foldable fields (hadron-server NodeMergeField), with friendly labels.
  const MERGE_FIELD_OPTIONS = [
    { value: 'CONTENT', label: t('commands.merge.field.content', 'Content') },
    { value: 'ABSTRACT', label: t('commands.merge.field.abstract', 'Abstract') },
    { value: 'DESCRIPTION', label: t('commands.merge.field.description', 'Description') },
    { value: 'TAGS', label: t('commands.merge.field.tags', 'Tags') },
    { value: 'DATA', label: t('commands.merge.field.data', 'Data') },
    { value: 'PROPERTIES', label: t('commands.merge.field.properties', 'Properties') },
    { value: 'EDGES', label: t('commands.merge.field.edges', 'Edges') },
  ];

  // Seed once at mount (see access-check for the untrack rationale). `include`
  // defaults to every field selected (the common "merge everything"); after a
  // submit it reflects the echoed selection.
  let values = $state<Record<string, CommandFieldValue>>(
    untrack(() => ({
      _kind: $commandForm._kind,
      source: $commandForm.source ?? data.prefill.source,
      target: $commandForm.target ?? data.prefill.target,
      include: $commandForm.include ?? data.prefill.include,
      deleteSource: $commandForm.deleteSource ?? data.prefill.deleteSource,
    })),
  );

  const fields: CommandField[] = [
    {
      name: 'source',
      label: t('commands.merge-node.field.source', 'Source node'),
      kind: 'urn',
      required: true,
      placeholder: t('commands.merge-node.field.source.placeholder', 'hrn:node:org::memory::loc  or a node id'),
      help: t('commands.merge-node.field.source.help', 'The node to fold in. Its selected fields are merged into the target.'),
    },
    {
      name: 'target',
      label: t('commands.merge-node.field.target', 'Target node'),
      kind: 'urn',
      required: true,
      placeholder: t('commands.merge-node.field.target.placeholder', 'hrn:node:org::memory::loc  or a node id'),
      help: t('commands.merge-node.field.target.help', 'The surviving node. Text is concatenated target-first; data/properties keep the target on key collisions.'),
    },
    {
      name: 'include',
      label: t('commands.merge.fields-to-merge', 'Fields to merge'),
      kind: 'multiselect',
      options: MERGE_FIELD_OPTIONS,
      help: t('commands.merge.fields-to-merge.help', 'Leave all selected to merge everything.'),
    },
    {
      name: 'deleteSource',
      label: t('commands.merge-node.field.delete-source', 'Delete the source node after merging'),
      kind: 'checkbox',
      help: t('commands.merge-node.field.delete-source.help', 'Hard-deletes the source once its fields are folded into the target.'),
    },
  ];

  const textValue = (value: CommandFieldValue | undefined): string =>
    typeof value === 'string' ? value : '';
  const setValue = (value: CommandFieldValue | undefined): string[] =>
    Array.isArray(value) ? value : [];
  const boolValue = (value: CommandFieldValue | undefined): boolean =>
    typeof value === 'boolean' ? value : false;

  function syncCommandForm(next: Record<string, CommandFieldValue>) {
    commandForm.update((current) => ({
      ...current,
      _kind: 'mergeNode',
      source: textValue(next.source),
      target: textValue(next.target),
      include: setValue(next.include) as MergeNodeForm['include'],
      deleteSource: boolValue(next.deleteSource),
    }));
  }

  const result = $derived(form && 'result' in form ? form.result : null);
  const error = $derived($commandMessage?.type === 'error' ? $commandMessage.text : null);
</script>

<CommandForm
  {fields}
  bind:values
  action="?/run"
  submitLabel={t('commands.merge-node.submit', 'Merge node')}
  enhanceAction={commandEnhance}
  errors={$commandErrors}
  busy={$commandSubmitting}
  onValueChange={syncCommandForm}
/>

{#if error}
  <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
    {error}
  </div>
{/if}

<LiveRegion>
{#if result}
  <section class="space-y-2 rounded-xl border border-green-300 bg-green-50 p-5 dark:border-green-800 dark:bg-green-950">
    <p class="text-sm text-green-800 dark:text-green-300">
      {t('commands.merge-node.result.merged-into', 'Merged into')} <span class="font-medium">{result.name || result.loc}</span>.
    </p>
    <p class="font-mono text-xs text-green-700 dark:text-green-400">{result.loc}</p>
    <a
      href={`/app/memories/${result.memoryId}/nodes/${result.id}`}
      class="inline-block text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
    >
      {t('commands.merge-node.result.view', 'View the merged node →')}
    </a>
  </section>
{/if}
</LiveRegion>
