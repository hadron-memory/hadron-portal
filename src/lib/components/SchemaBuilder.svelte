<script lang="ts">
  // #2836: form builder over the Memory.schema JSON text. It owns no state of
  // its own: `value` is the editor text, every control calls a pure edit from
  // `$lib/schema/schema-builder` and hands the result to `onchange`, so the
  // form and the Advanced JSON view can never disagree about what will be saved.
  import {
    FIELD_TYPES,
    addField,
    addObjectType,
    parseEnumValues,
    readBuilderModel,
    removeField,
    removeObjectType,
    setEnumValues,
    setFieldType,
    setRequired,
    setStrict,
  } from '$lib/schema/schema-builder';
  import type { MemorySchemaFieldType } from '$lib/schema/memory-schema';
  import { schemaBuilderStrings as s } from '$lib/i18n/schema-builder-strings';

  interface Props {
    /** The schema as editor text; empty means no schema. */
    value: string;
    onchange: (next: string) => void;
  }

  let { value, onchange }: Props = $props();

  const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

  const model = $derived(readBuilderModel(value));

  const inputClass =
    'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white';
  const ghostButton =
    'rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800';
  const linkButton =
    'rounded px-2 py-1 text-sm text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400';

  // The component owns only transient drafts of the two "add" rows; the parent
  // owns the schema text. Field drafts are keyed by collection so typing in one
  // collection's row never leaks into another's.
  let newCollection = $state('');
  let collectionError = $state<string | null>(null);
  // Keys carry a prefix: a collection may be called `__proto__`, which must not
  // reach a plain object as a bare key.
  let fieldDraftsByCollection = $state<Record<string, { name: string; type: MemorySchemaFieldType; error: string | null }>>({});
  const draftKey = (collection: string) => `c:${collection}`;
  // Raw enum-values text while a textarea is being edited, keyed by collection
  // and field (JSON-encoded so names cannot collide once joined).
  let valuesDrafts = $state<Record<string, string>>({});
  const valuesKey = (collection: string, field: string) => JSON.stringify([collection, field]);

  function nameProblem(name: string, taken: boolean): string | null {
    if (!NAME_RE.test(name)) return s.nameInvalid();
    return taken ? s.nameTaken() : null;
  }

  function submitCollection() {
    const name = newCollection.trim();
    const taken = model?.objectTypes.some((o) => o.name === name) ?? false;
    collectionError = nameProblem(name, taken);
    if (collectionError) return;
    const next = addObjectType(value, name);
    if (next === value) return;
    onchange(next);
    newCollection = '';
  }

  function draftFor(collection: string) {
    return fieldDraftsByCollection[draftKey(collection)] ?? { name: '', type: 'text' as MemorySchemaFieldType, error: null };
  }

  function submitField(collection: string) {
    const draft = draftFor(collection);
    const name = draft.name.trim();
    const taken = model?.objectTypes.find((o) => o.name === collection)?.fields.some((f) => f.name === name) ?? false;
    const error = nameProblem(name, taken);
    if (error) {
      fieldDraftsByCollection[draftKey(collection)] = { ...draft, error };
      return;
    }
    const next = addField(value, collection, name, draft.type);
    if (next === value) return;
    onchange(next);
    fieldDraftsByCollection[draftKey(collection)] = { name: '', type: draft.type, error: null };
  }

  // A removed collection takes its draft with it, so recreating the name does
  // not resurrect the old draft text, type or error.
  function removeCollection(name: string) {
    delete fieldDraftsByCollection[draftKey(name)];
    onchange(removeObjectType(value, name));
  }

  // The draft is shown only while it still parses to the field's values. A
  // removed or restored field, or an edit made elsewhere, makes it stale
  // without a blur ever firing.
  function shownValues(collection: string, field: string, values: string[]): string {
    const draft = valuesDrafts[valuesKey(collection, field)];
    const current = draft !== undefined && JSON.stringify(parseEnumValues(draft)) === JSON.stringify(values);
    return current ? draft : values.join('\n');
  }

  // Input and change both commit; the change after a blur is then a no-op
  // because the text it would produce is already the current value.
  function commitValues(collection: string, field: string, text: string) {
    const next = setEnumValues(value, collection, field, parseEnumValues(text));
    if (next !== value) onchange(next);
  }

  function typeLabel(type: string): string {
    return s.typeLabels[type]?.() ?? type;
  }
</script>

{#if model === null}
  <p class="text-sm text-zinc-500 dark:text-zinc-400">{s.cannotBuild()}</p>
{:else}
  <div class="space-y-4">
    <p class="text-xs text-zinc-500 dark:text-zinc-400">{s.typesHelp()}</p>
    {#if model.objectTypes.length === 0}
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{s.empty()}</p>
    {/if}

    {#each model.objectTypes as ot (ot.name)}
      {@const draft = draftFor(ot.name)}
      <div class="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <div class="flex items-center justify-between gap-3">
          <h3 class="min-w-0 truncate font-mono text-sm font-semibold text-zinc-900 dark:text-white">{ot.name}</h3>
          <button type="button" class={linkButton} aria-label={s.removeCollectionLabel(ot.name)}
            onclick={() => removeCollection(ot.name)}>{s.removeCollection()}</button>
        </div>

        <label class="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={ot.strict}
            onchange={(e) => onchange(setStrict(value, ot.name, e.currentTarget.checked))} />
          {s.strict()}
        </label>

        {#if ot.fields.length === 0}
          <p class="text-sm text-zinc-500 dark:text-zinc-400">{s.noFields()}</p>
        {/if}

        <ul class="space-y-3">
          {#each ot.fields as f (f.name)}
            <li class="space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="min-w-0 flex-1 truncate font-mono text-sm text-zinc-800 dark:text-zinc-200">{f.name}</span>
                <select class="{inputClass} w-auto" aria-label={s.fieldTypeLabel(f.name)} value={f.type}
                  onchange={(e) => onchange(setFieldType(value, ot.name, f.name, e.currentTarget.value as MemorySchemaFieldType))}>
                  {#if !FIELD_TYPES.includes(f.type as MemorySchemaFieldType)}
                    <option value={f.type}>{f.type}</option>
                  {/if}
                  {#each FIELD_TYPES as type (type)}
                    <option value={type}>{typeLabel(type)}</option>
                  {/each}
                </select>
                <label class="flex items-center gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">
                  <input type="checkbox" checked={f.required} aria-label={s.requiredLabel(f.name)}
                    onchange={(e) => onchange(setRequired(value, ot.name, f.name, e.currentTarget.checked))} />
                  {s.required()}
                </label>
                <button type="button" class={linkButton} aria-label={s.removeFieldLabel(f.name)}
                  onclick={() => onchange(removeField(value, ot.name, f.name))}>{s.removeField()}</button>
              </div>
              {#if f.type === 'enum'}
                {#if f.valuesEditable}
                <div>
                  <label class="block">
                  <span class="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{s.values()}</span>
                  <!-- Committed on every input so Save follows the text. While the
                       field is being edited the textarea shows the user's own
                       text (a draft), never the re-joined values: parsing a
                       trailing newline away would make a second line
                       impossible to start. Blur drops the draft. -->
                  <textarea rows="3" class="{inputClass} w-full font-mono text-xs"
                    aria-label={s.valuesLabel(f.name)} spellcheck="false"
                    value={shownValues(ot.name, f.name, f.values)}
                    oninput={(e) => {
                      valuesDrafts[valuesKey(ot.name, f.name)] = e.currentTarget.value;
                      commitValues(ot.name, f.name, e.currentTarget.value);
                    }}
                    onchange={(e) => commitValues(ot.name, f.name, e.currentTarget.value)}
                    onblur={() => delete valuesDrafts[valuesKey(ot.name, f.name)]}></textarea>
                  </label>
                  <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{s.valuesHelp()}</p>
                </div>
                {:else}
                  <p class="text-xs text-zinc-500 dark:text-zinc-400">{s.valuesAdvanced()}</p>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>

        <div>
          <div class="flex flex-wrap items-start gap-2">
            <input class="{inputClass} min-w-[12rem] flex-1" aria-label={s.fieldName()} placeholder={s.fieldName()}
              aria-invalid={draft.error ? 'true' : undefined} value={draft.name}
              oninput={(e) => (fieldDraftsByCollection[draftKey(ot.name)] = { ...draftFor(ot.name), name: e.currentTarget.value, error: null })}
              onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitField(ot.name); } }} />
            <select class="{inputClass} w-auto" aria-label={s.fieldType()} value={draft.type}
              onchange={(e) => (fieldDraftsByCollection[draftKey(ot.name)] = { ...draftFor(ot.name), type: e.currentTarget.value as MemorySchemaFieldType })}>
              {#each FIELD_TYPES as type (type)}
                <option value={type}>{typeLabel(type)}</option>
              {/each}
            </select>
            <button type="button" class={ghostButton} onclick={() => submitField(ot.name)}>{s.addField()}</button>
          </div>
          {#if draft.error}
            <p role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{draft.error}</p>
          {/if}
        </div>
      </div>
    {/each}

    <div>
      <div class="flex flex-wrap items-start gap-2">
        <input class="{inputClass} min-w-[12rem] flex-1" aria-label={s.collectionName()} placeholder={s.collectionName()}
          aria-invalid={collectionError ? 'true' : undefined} bind:value={newCollection}
          oninput={() => (collectionError = null)}
          onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitCollection(); } }} />
        <button type="button" class={ghostButton} onclick={submitCollection}>{s.addCollection()}</button>
      </div>
      {#if collectionError}
        <p role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{collectionError}</p>
      {/if}
    </div>
  </div>
{/if}
