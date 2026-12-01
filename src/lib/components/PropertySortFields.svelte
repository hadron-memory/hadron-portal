<script lang="ts">
  // portal#2839: sort the Nodes tab by a value inside a node's properties or data
  // (findNodes sortProperty). The reader applies it; nothing is read while they type.
  import { untrack } from 'svelte';
  import { t } from '$lib/i18n/t';
  import type { MemorySchemaObjectType } from '$lib/schema/memory-schema';
  import { parseDoorSort } from '$lib/search/door-query';
  import type { PropertySort } from '$lib/search/property-sort';

  interface Props {
    /** The collections whose declared fields are suggested, and give a path its type. */
    collections: MemorySchemaObjectType[];
    value: PropertySort | null;
    onapply: (sort: PropertySort | null) => void;
    /** The applied sort is changing under the reader; keep an unapplied draft. */
    holdDrafts?: boolean;
  }
  let { collections, value, onapply, holdDrafts = false }: Props = $props();

  let path = $state('');
  let field = $state<PropertySort['field']>('properties');
  // '' = the path is declared with different types, so the reader has to choose.
  let as = $state<PropertySort['as'] | ''>('text');
  // portal#2910: the type is the reader's own choice (kept) or read from a declaration (reset once the
  // path or column no longer has one). Only the Compare as control sets it.
  let asExplicit = false;
  // The applied sort this editor itself just sent: its echo keeps the provenance, which the value does not carry.
  let lastApplied = '';
  let dirty = false;
  let direction = $state<PropertySort['direction']>('asc');
  let refused = $state<'path' | 'type' | null>(null);
  const uid = $props.id();
  const suggestions = $derived([...new Set(collections.flatMap((c) => Object.keys(c.fields)))].sort());

  // The editor follows the applied sort: a view, a Clear, or the plain sort replacing it.
  const applied = $derived(JSON.stringify(value));
  $effect(() => {
    void applied;
    untrack(() => {
      if (holdDrafts && dirty) return;
      dirty = false;
      path = value?.path.join('.') ?? '';
      field = value?.field ?? 'properties';
      as = value?.as ?? 'text';
      // A sort that did not come from this editor (a view, a Clear) carries no provenance: a type its own
      // declaration would not give was chosen by the reader. The echo of our own apply keeps what we know.
      if (applied !== lastApplied) {
        const declared = value ? declaredTypes(value.field, value.path.join('.')) : null;
        asExplicit = value !== null && !(declared?.size === 1 && declared.has(value.as));
      }
      lastApplied = '';
      direction = value?.direction ?? 'asc';
      refused = null;
    });
  });

  function edited() {
    dirty = true;
    refused = null;
  }

  // The comparison types a path is declared with, an enum comparing as text; only `properties` has declarations.
  function declaredTypes(source: PropertySort['field'], name: string): Set<string> | null {
    if (source !== 'properties') return null;
    return new Set(
      collections.filter((c) => Object.hasOwn(c.fields, name)).map((c) => c.fields[name].type).map((type) => (type === 'enum' ? 'text' : type)),
    );
  }

  // A declared field's type is its comparison type (when every declaration of that name agrees), read again
  // when the path or the column changes. A type read from a declaration resets to the default once nothing
  // declares it; one the reader chose stays.
  function inferType() {
    edited();
    const types = declaredTypes(field, path.trim());
    if (!types || types.size === 0) {
      if (!asExplicit) as = 'text';
    } else if (!asExplicit) {
      as = types.size === 1 ? ([...types][0] as PropertySort['as']) : '';
    }
  }

  function chooseType() {
    asExplicit = as !== '';
    edited();
  }

  function apply() {
    const parsed = parseDoorSort({ path: path.split('.').map((s) => s.trim()), field, as, direction });
    if (as === '') { refused = 'type'; return; }
    refused = parsed === 'invalid' || parsed === null ? 'path' : null;
    if (parsed !== 'invalid' && parsed !== null) {
      dirty = false;
      lastApplied = JSON.stringify(parsed);
      onapply(parsed);
    }
  }

  function clear() {
    path = '';
    refused = null;
    dirty = false;
    asExplicit = false;
    onapply(null);
  }

  const control = 'min-w-0 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white pointer-coarse:min-h-11';
  const label = 'block text-xs text-zinc-600 dark:text-zinc-400';
</script>

<div class="space-y-2">
  <label for={`${uid}-path`} class={label}>{t('property-sort.path', 'Field')}</label>
  <input id={`${uid}-path`} data-testid="property-sort-path" type="text" class={`${control} font-mono`} bind:value={path} oninput={inferType}
    list={suggestions.length > 0 ? `${uid}-fields` : undefined} aria-invalid={refused === 'path' ? 'true' : undefined}
    aria-describedby={`${uid}-help`}
    onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); apply(); } }} />
  {#if suggestions.length > 0}
    <datalist id={`${uid}-fields`}>{#each suggestions as name (name)}<option value={name}></option>{/each}</datalist>
  {/if}
  <p id={`${uid}-help`} class="text-xs text-zinc-500 dark:text-zinc-400">{t('property-sort.help', 'Use dots for a nested field. Nodes without a value come last.')}</p>
  <label for={`${uid}-direction`} class={label}>{t('property-sort.direction', 'Order')}</label>
  <select id={`${uid}-direction`} data-testid="property-sort-direction" class={control} bind:value={direction} onchange={edited}>
    <option value="asc">{t('property-sort.asc', 'Ascending')}</option>
    <option value="desc">{t('property-sort.desc', 'Descending')}</option>
  </select>
  <label for={`${uid}-as`} class={label}>{t('property-sort.as', 'Compare as')}</label>
  <select id={`${uid}-as`} data-testid="property-sort-as" class={control} bind:value={as} onchange={chooseType}>
    {#if as === ''}<option value="">{t('property-sort.choose-type', 'Choose a type')}</option>{/if}
    <option value="text">{t('property-sort.text', 'Text')}</option>
    <option value="number">{t('property-sort.number', 'Number')}</option>
    <option value="datetime">{t('property-sort.datetime', 'Date and time')}</option>
    <option value="boolean">{t('property-sort.boolean', 'True or false')}</option>
  </select>
  <label for={`${uid}-field`} class={label}>{t('property-sort.column', 'Stored in')}</label>
  <select id={`${uid}-field`} data-testid="property-sort-field" class={control} bind:value={field} onchange={inferType}>
    <option value="properties">{t('property-sort.properties', 'Properties')}</option>
    <option value="data">{t('property-sort.data', 'Data')}</option>
  </select>
  <p class="empty:m-0 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="property-sort-refused">{#if refused === 'path'}{t('property-sort.refused', 'Enter a field name made of letters, digits, _ or -, with dots between nested names.')}{:else if refused === 'type'}{t('property-sort.type-conflict', 'Object types declare this field with different types. Choose how to compare it, or choose an object type.')}{/if}</p>
  <div class="flex flex-wrap gap-2">
    <button type="button" disabled={path.trim() === ''} onclick={apply} class="rounded-lg bg-indigo-900 px-3 py-1.5 text-xs text-white disabled:opacity-50 dark:bg-indigo-400 dark:text-zinc-950 pointer-coarse:min-h-11">{t('property-sort.apply', 'Apply sort')}</button>
    <button type="button" onclick={clear} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs dark:border-zinc-700 pointer-coarse:min-h-11">{t('property-sort.clear', 'Clear sort')}</button>
  </div>
</div>
