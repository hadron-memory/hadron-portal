<script lang="ts">
  // portal#1700: the Nodes tab, restored on BOUNDED reads. The layout still
  // drains nothing; this component reads one page per user action through the
  // two same-origin doors (nodes/children, nodes/page). MemoryBrowser is not
  // used: it takes a fully loaded node array and keeps local search/sort/
  // select-all/export/move state that would read as whole-memory results over a
  // partial page. Those controls are not offered here; the Table's own column
  // sort and paging apply to the rows loaded so far, and say so.
  import { flushSync, onDestroy, onMount, tick } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { isAmbiguousInherited, sourceOrdinals, treeMemoriesByLoc } from '$lib/tree-folder-ambiguity';
  import NodeList from './NodeList.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import ViewToggle from '$lib/components/ViewToggle.svelte';
  import PropertyFilter from '$lib/components/PropertyFilter.svelte';
  import PropertySortFields from '$lib/components/PropertySortFields.svelte';
  import { PATH_MAX_SEGMENTS, WHERE_MAX_BYTES, WHERE_MAX_DEPTH, WHERE_MAX_IN, WHERE_MAX_LEAVES, parseDoorWhere } from '$lib/search/door-query';
  import type { PropertySort } from '$lib/search/property-sort';
  import { t } from '$lib/i18n/t';
  import { NO_CRITERIA, appendUnique, hasCriteria, readTablePage, MEMORY_NAME_RETRY_MS, readTreeMemoryName, readTreePage, type TableCriteria, type TreeRow, type TreeShadow } from '$lib/nodes-tab-client';
  import type { MemoryNode } from '$lib/types';
  import type { NodeClassView } from '$lib/node-class-view';
  import type { SavedView } from '$lib/table/savedView';
  import { localStorageViewStore } from '$lib/table/localStorageViewStore';
  import { resolveInitialView } from '$lib/table/viewStore';
  import { forgetRefusal, readRefusal, rememberRefusal } from '$lib/nodes-tab-refusal';
  import { FILTERABLE_NODE_TYPES, FILTER_MAX, OBJECT_TYPE_MAX, SEARCH_DEBOUNCE_MS, SEARCH_MAX, TAG_MAX, criteriaToServerView, hasControlCharacter, isRefusedObjectType, isRefusedTag, nodesListKey, readViewCriteria } from '$lib/nodes-tab-views';
  import { objectTypeNames, readMemorySchema } from '$lib/schema/memory-schema';
  import { keepPropertyColumns, propertyColumnChoices, type NodePropertiesRow } from '$lib/node-properties';
  import { createNodeColumns } from '$lib/node-columns.svelte';
  import { RetryFocus } from '$lib/retry-focus.svelte';

  // portal#2705: `viewerId` scopes the saved views (browser storage is per profile, not per person);
  // with no id there is no strip, never a shared key.
  // portal#2838: `schema` is the memory's Memory.schema (the layout's memory read already carries it):
  // its declared collections feed the object type choice and its declared fields the property columns.
  // portal#2695: `view` is the Knowledge or Instructions view the tab shows (hrn:node:hadronmemory.com:hadron-portal:nodes-tab,
  // $lib/node-class-view). It is fixed for the life of the component: a change of view re-keys it, so the folders and the
  // table are read afresh and a late answer for the other view can never land in this one.
  let { memoryId, viewerId = '', schema = null, view = 'knowledge' }: { memoryId: string; viewerId?: string; schema?: unknown; view?: NodeClassView } = $props();

  type Status = 'idle' | 'loading' | 'failed' | 'invalid' | 'refused' | 'done';
  interface Folder {
    rows: TreeRow[];
    /** portal#2685: the server's cursor for the next page of branches (null before the first page). */
    after: string | null;
    hasMore: boolean;
    status: Status;
    expanded: boolean;
  }

  // The top level's key. Not a loc: a node can have the empty loc, and `childrenOf: ""` means
  // the top level, so that node has no children of its own to open and must not alias this folder.
  const TOP = '\u0000top';
  const PANE_KEY = 'hadron:memoryBrowser:nodesPane';
  const ROW_HEIGHT_FINE = 32;
  // A coarse pointer needs 44px hit areas, so the windowed rows grow with it (set on mount).
  const ROW_HEIGHT_COARSE = 44;
  const OVERSCAN = 10;
  const FALLBACK_VIEWPORT = 448;

  let pane = $state<'tree' | 'table'>('table');
  let rowHeight = $state(ROW_HEIGHT_FINE);
  // One controller for the tree and its resolve path (the table has tableCtl); destroy (a memory switch re-keys this component) aborts it.
  const treeCtl = new AbortController();
  let alive = true;
  // portal#3081: the pending single retries of failed name lookups; destroy clears them.
  const retryTimers = new Set<ReturnType<typeof setTimeout>>();
  // portal#2693: the Table's own controller, replaced when the search changes so an answer to an
  // older search is aborted, and (guarded again by identity below) never applied.
  let tableCtl = new AbortController();
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => {
    alive = false;
    treeCtl.abort();
    for (const timer of retryTimers) clearTimeout(timer);
    retryTimers.clear();
    tableCtl.abort();
    clearTimeout(searchTimer);
  });

  // ── Tree ─────────────────────────────────────────────────────────────
  // A Map, not a record: a loc is user data, and a node named 'constructor' must not read the prototype.
  const folders = new SvelteMap<string, Folder>();
  // A null placeholder reserves the lookup before it starts, including unreadable and failed results, so
  // concurrent pages never start a second chain in this view. portal#3081: a FAILED lookup (not an unreadable
  // memory) is retried once, so a memory costs at most 2 requests per view; the fallback wording shows meanwhile.
  const branchMemoryNames = new SvelteMap<string, string | null>();

  function lookupBranchMemoryName(ref: string, attempt: number) {
    void readTreeMemoryName(memoryId, ref, treeCtl.signal).then((result) => {
      if (!alive) return;
      if (result.kind === 'failed' && attempt === 0) {
        const timer = setTimeout(() => {
          retryTimers.delete(timer);
          if (alive) lookupBranchMemoryName(ref, 1);
        }, MEMORY_NAME_RETRY_MS);
        retryTimers.add(timer);
        return;
      }
      branchMemoryNames.set(ref, result.kind === 'name' ? result.name : null);
    });
  }

  function rememberBranchMemoryNames(rows: TreeRow[]) {
    for (const row of rows) {
      if (row.hasNode || row.memoryId === memoryId || row.sourceMemoryName || branchMemoryNames.has(row.memoryId)) continue;
      branchMemoryNames.set(row.memoryId, null);
      lookupBranchMemoryName(row.memoryId, 0);
    }
  }

  // portal#2921: a segment the viewed memory and an inherited one both contribute is two rows with ONE loc,
  // so a folder is keyed by (memory, loc), never loc alone. The top level has no memory (it lists every one).
  const folderKey = (memory: string, loc: string) => (loc === TOP ? TOP : `${memory}\u0000${loc}`);

  // portal#2924: the memories whose segment at a loc the server folded into the row of the node that shadows it,
  // by that row's folder key. The row's folder lists their children too. A page names them even when the row was
  // on an earlier page, so this is the component's, not a row's: a row already on screen picks it up.
  const shadowMap = new SvelteMap<string, string[]>();

  function applyShadows(shadows: TreeShadow[]) {
    for (const s of shadows) {
      const key = folderKey(s.into, s.loc);
      const known = shadowMap.get(key) ?? [];
      if (known.includes(s.memoryId)) continue;
      shadowMap.set(key, [...known, s.memoryId]);
      // A folder already read without that memory's children is read again; one still loading appends with the new
      // list, because the answer is the same page for every memory.
      const f = folders.get(key);
      if (f && (f.status === 'done' || f.status === 'failed')) {
        f.rows = [];
        f.after = null;
        f.hasMore = false;
        f.status = 'idle';
        if (f.expanded) void loadFolder(s.into, s.loc);
      }
    }
  }

  async function loadFolder(folderMemoryId: string, loc: string) {
    const key = folderKey(folderMemoryId, loc);
    const parent = loc === TOP ? '' : loc;
    let f = folders.get(key);
    if (!f) {
      const fresh = $state<Folder>({ rows: [], after: null, hasMore: false, status: 'idle', expanded: loc === TOP });
      folders.set(key, fresh);
      f = fresh;
    }
    // A second expansion or click while a page is in flight must not append it twice.
    if (f.status === 'loading') return;
    f.status = 'loading';
    const cursor = { after: f.after };
    const page = await readTreePage(memoryId, parent, cursor, treeCtl.signal, view);
    if (!alive) return;
    if (!page) {
      f.status = 'failed';
      return;
    }
    // A response for a page already consumed (a late duplicate) changes nothing.
    if (f.after !== cursor.after) return;
    // The read answers for the viewed memory, so its page carries the inherited memories' children too; a folder
    // keeps its own memory's rows (the top level keeps all). The cursor still advances over the whole page.
    applyShadows(page.shadows ?? []);
    const shadowed = shadowMap.get(key) ?? [];
    f.rows = appendUnique(f.rows, loc === TOP ? page.rows : page.rows.filter((r) => r.memoryId === folderMemoryId || shadowed.includes(r.memoryId)));
    rememberBranchMemoryNames(f.rows);
    f.after = page.endCursor;
    f.hasMore = page.hasMore;
    f.status = 'done';
  }

  function toggle(memory: string, loc: string) {
    const key = folderKey(memory, loc);
    const f = folders.get(key);
    if (f?.expanded) {
      f.expanded = false;
      return;
    }
    if (!f) {
      void loadFolder(memory, loc);
      const created = folders.get(key);
      if (created) created.expanded = true;
      return;
    }
    f.expanded = true;
    if (f.status === 'idle') void loadFolder(memory, loc);
  }

  // The source name the viewer may see for a row's folder: the row's own, or the gated lookup's answer.
  const rowSourceName = (node: TreeRow) => node.sourceMemoryName ?? (!node.hasNode ? branchMemoryNames.get(node.memoryId) : null) ?? null;

  type FlatRow =
    | { kind: 'node'; node: TreeRow; depth: number; open: boolean }
    | { kind: 'status'; status: 'loading' | 'failed' | 'more'; key: string; memory: string; loc: string; depth: number; sourceMemoryName: string | null; pending?: boolean; failed?: boolean; after?: string | null }
    | { kind: 'status'; status: 'empty'; key: string; memory: string; loc: string; depth: number };

  // portal#3079: one focus policy for the tree's Retry and Load more, shared with the Agent page (portal#3074).
  const retryFocus = new RetryFocus();
  // Which control a folder's in-flight read was started from; set before the read, so the row keeps that control.
  const controlKind = new Map<string, 'retry' | 'more'>();
  let scroller = $state<HTMLElement>();
  // The tree's own status line: said, and focusable, when a read that succeeds adds nothing and leaves no row to say so.
  let treeNote = $state('');
  let noteEl = $state<HTMLElement>();
  // The mounted elements a read may hand focus to, registered by attachment so no id is written into the markup.
  const itemEls = new Map<string, HTMLElement>();
  const statusEls = new Map<string, HTMLElement>();
  const register = (map: Map<string, HTMLElement>, key: string) => (el: HTMLElement) => {
    map.set(key, el);
    return () => { if (map.get(key) === el) map.delete(key); };
  };

  /** Run a folder's Retry or Load more under the focus policy: the first item the read added, else the folder's status. */
  function activate(control: HTMLElement, kind: 'retry' | 'more', memory: string, loc: string) {
    const key = folderKey(memory, loc);
    if (retryFocus.isPending(key)) return;
    controlKind.set(key, kind);
    treeNote = '';
    const known = new Set((folders.get(key)?.rows ?? []).map((r) => r.id));
    let added: string | undefined;
    void retryFocus.run(
      control,
      async () => {
        await loadFolder(memory, loc);
        added = folders.get(key)?.rows.find((r) => !known.has(r.id))?.id;
      },
      async () => {
        if (added === undefined) return null;
        // The added row may sit outside the mounted window. Mount it now, at the handoff, so a reader who moved on
        // while the read ran is never scrolled back.
        const at = flatRows.findIndex((r) => r.kind === 'node' && r.node.id === added);
        if (at >= 0 && (at < first || at >= last)) {
          scrollTop = at * rowHeight;
          if (scroller) scroller.scrollTop = scrollTop;
          await tick();
        }
        return itemEls.get(added);
      },
      async () => {
        const row = statusEls.get(key);
        if (row) return row;
        // A read that failed must not report a result: say it failed.
        treeNote = folders.get(key)?.status === 'failed' ? t('nodes-tab.failed', 'Could not load this page.') : t('nodes-tab.none-added', 'No nodes were added.');
        await tick();
        return noteEl;
      },
      key,
    ).finally(() => controlKind.delete(key));
  }

  const flatRows = $derived.by(() => {
    const out: FlatRow[] = [];
    const walk = (memory: string, loc: string, depth: number, sourceMemoryName: string | null = null) => {
      const key = folderKey(memory, loc);
      const f = folders.get(key);
      if (!f) return;
      for (const node of f.rows) {
        const open = node.loc !== '' && folders.get(folderKey(node.memoryId, node.loc))?.expanded === true;
        out.push({ kind: 'node', node, depth, open });
        if (open) walk(node.memoryId, node.loc, depth + 1, rowSourceName(node));
      }
      // portal#3079: a Retry or Load more that is reading keeps its row, and so its button, mounted (aria-disabled, never
      // removed), so the focus the reader put there survives the read.
      const control = controlKind.get(key);
      if (f.status === 'loading' && control && retryFocus.isPending(key)) out.push({ kind: 'status', status: control === 'retry' ? 'failed' : 'more', key, memory, loc, depth, sourceMemoryName, pending: true, after: f.after });
      else if (f.status === 'loading') out.push({ kind: 'status', status: 'loading', key, memory, loc, depth, sourceMemoryName });
      // portal#3079: a later page that fails keeps the Load more button the reader used (present, still focused), with the
      // failure said beside it; only a first page that fails offers Retry.
      else if (f.status === 'failed' && f.after !== null && f.hasMore) out.push({ kind: 'status', status: 'more', key, memory, loc, depth, sourceMemoryName, failed: true, after: f.after });
      else if (f.status === 'failed') out.push({ kind: 'status', status: 'failed', key, memory, loc, depth, sourceMemoryName });
      // A folder keeps only its own memory's rows of a page that spans several, so a page can add none while more remain.
      else if (f.status === 'done' && f.rows.length === 0 && !f.hasMore) out.push({ kind: 'status', status: 'empty', key, memory, loc, depth });
      else if (f.status === 'done' && f.hasMore) out.push({ kind: 'status', status: 'more', key, memory, loc, depth, sourceMemoryName, after: f.after });
    };
    walk(memoryId, TOP, 0);
    return out;
  });

  // One persistent region announces the folders that are still loading, one entry per folder, so a second
  // folder that starts while the first is pending is a new addition and is announced. The per-row line is
  // plain text, because a virtualised row is re-keyed when its status changes and cannot hold a live region.
  const memoriesByLoc = $derived(treeMemoriesByLoc(flatRows));
  const ambiguousInherited = (memory: string, loc: string) => isAmbiguousInherited(memoriesByLoc, memoryId, memory, loc);
  // portal#3082: same-named inherited folders at one loc. `spokenSource` is what every announcement and control
  // name below says for a folder's source, so they cannot drift apart.
  const ordinals = $derived(sourceOrdinals(flatRows.flatMap((r) => (r.kind === 'node' && r.node.loc !== '' && r.node.memoryId !== memoryId
    ? [{ key: folderKey(r.node.memoryId, r.node.loc), loc: r.node.loc, name: rowSourceName(r.node) }]
    : []))));
  const spokenSource = (key: string, sourceMemoryName: string | null) => {
    const name = sourceMemoryName?.trim() || null;
    const place = ordinals.get(key);
    return name && place ? t('nodes-tab.source-ordinal', '{memory}, {n} of {total}', { memory: name, ...place }) : name;
  };
  const loadingFolders = $derived(flatRows.flatMap((r) => (r.kind === 'status' && r.status !== 'empty' && (r.status === 'loading' || r.pending) ? [{ key: r.key, loc: r.loc, inherited: ambiguousInherited(r.memory, r.loc), sourceMemoryName: spokenSource(r.key, r.sourceMemoryName) }] : [])));
  // portal#2775: the folders whose read failed, for the one persistent alert region below. A row is
  // windowed in and out of the DOM, so its own text cannot be the live region.
  const failedFolders = $derived(flatRows.flatMap((r) => (r.kind === 'status' && r.status !== 'empty' && (r.status === 'failed' || r.failed) && !r.pending ? [{ key: r.key, loc: r.loc, inherited: ambiguousInherited(r.memory, r.loc), sourceMemoryName: spokenSource(r.key, r.sourceMemoryName) }] : [])));

  // The visible verbs stay short; the accessible name identifies the folder
  // and whether it comes from an inherited memory. TOP is not a folder loc.
  const folderActionName = (action: 'retry' | 'more', memory: string, loc: string, sourceMemoryName: string | null) => {
    const verb = action === 'retry' ? t('nodes-tab.retry', 'Retry') : t('nodes-tab.more-nodes', 'Load more nodes');
    if (loc === TOP) return verb;
    const inherited = memory !== memoryId;
    const source = ambiguousInherited(memory, loc) ? spokenSource(folderKey(memory, loc), sourceMemoryName) : null;
    const vars = { verb, loc };
    const name = source
      ? (action === 'retry'
        ? t('nodes-tab.retry-folder-from-memory', '{verb} folder {loc} from {memory}', { ...vars, memory: source })
        : t('nodes-tab.more-folder-from-memory', '{verb} in folder {loc} from {memory}', { ...vars, memory: source }))
      : action === 'retry'
      ? (inherited ? t('nodes-tab.retry-inherited-folder-name', '{verb} inherited folder {loc}', vars) : t('nodes-tab.retry-folder-name', '{verb} folder {loc}', vars))
      : (inherited ? t('nodes-tab.more-inherited-folder-name', '{verb} in inherited folder {loc}', vars) : t('nodes-tab.more-folder-name', '{verb} in folder {loc}', vars));
    // A translated phrase that drops {verb} must not hide the visible label.
    return name.includes(verb) ? name : `${verb} ${name}`;
  };

  // Bounded window: only the rows in (and just around) the scroller's viewport are mounted.
  let scrollTop = $state(0);
  // The scroller is a fixed max-h-[28rem] (448px), so the fallback is exact until it scrolls.
  let viewport = $state(FALLBACK_VIEWPORT);
  // scrollTop is clamped to the content: rows shrink (a folder collapses) before a scroll event arrives.
  const top = $derived(Math.min(scrollTop, Math.max(0, flatRows.length * rowHeight - viewport)));
  const first = $derived(Math.max(0, Math.floor(top / rowHeight) - OVERSCAN));
  const last = $derived(Math.min(flatRows.length, Math.ceil((top + viewport) / rowHeight) + OVERSCAN));
  const windowed = $derived(flatRows.slice(first, last));

  const rowKey = (row: FlatRow) => (row.kind === 'node' ? row.node.id : row.status === 'more' ? `more:${row.key}:${row.after}` : `${row.status}:${row.key}`);
  // portal#3126: the row holding focus stays mounted however far the tree scrolls (as TreeView does), so a control the
  // reader is on is never unmounted under them. A pinned row sits at its own offset, first or last in the DOM.
  // Keys live in a WeakMap, never in the markup: a key carries memory ids the page must not print.
  const rowKeys = new WeakMap<Element, string>();
  const rowEl = (from: EventTarget | null) => { for (let el = from as Element | null; el; el = el.parentElement) if (rowKeys.has(el)) return el as HTMLElement; return null; };
  let focusedKey = $state<string | null>(null);
  const focusedAt = $derived(focusedKey === null ? -1 : flatRows.findIndex((r) => rowKey(r) === focusedKey));
  const pinned = $derived(focusedAt !== -1 && (focusedAt < first || focusedAt >= last) ? { row: flatRows[focusedAt], at: focusedAt, above: focusedAt < first } : null);
  // One keyed list, so a row that scrolls out of the window while it holds focus is the same DOM node, never a remount.
  const mounted = $derived(pinned ? (pinned.above ? [pinned.row, ...windowed] : [...windowed, pinned.row]) : windowed);
  const rowTabbables = (li: Element) => [...li.querySelectorAll<HTMLElement>('a[href], button')].filter((el) => el.tabIndex >= 0);
  const rowHasControl = (row: FlatRow) => row.kind === 'node' ? row.node.loc !== '' || row.node.hasNode : row.status === 'failed' || row.status === 'more';
  let treeList = $state<HTMLElement>();
  function trackFocus(e: FocusEvent) {
    const li = rowEl(e.target);
    if (li) focusedKey = rowKeys.get(li) ?? null;
  }
  function releaseFocus() {
    // Focus moving to another row is trackFocus's; the window losing focus leaves activeElement in the row.
    queueMicrotask(() => { if (!treeList?.contains(document.activeElement)) focusedKey = null; });
  }
  // A pinned row is first or last in the DOM, so the browser's Tab from it would skip the rows between it and the window.
  // From its edge control, move focus to the neighbouring row in tree order ourselves; the window follows the scroll.
  function tabFromPinned(e: KeyboardEvent) {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || !pinned || !treeList) return;
    const li = rowEl(e.target);
    if (!li || rowKeys.get(li) !== focusedKey) return;
    const own = rowTabbables(li);
    if (e.target !== (e.shiftKey ? own[0] : own[own.length - 1])) return;
    let next = pinned.at + (e.shiftKey ? -1 : 1);
    while (next >= 0 && next < flatRows.length && !rowHasControl(flatRows[next])) next += e.shiftKey ? -1 : 1;
    if (next < 0 || next >= flatRows.length) return;
    e.preventDefault();
    focusedKey = rowKey(flatRows[next]);
    flushSync();
    const nextLi = [...treeList.querySelectorAll<HTMLElement>('li')].find((el) => rowKeys.get(el) === focusedKey);
    const theirs = nextLi ? rowTabbables(nextLi) : [];
    (e.shiftKey ? theirs[theirs.length - 1] : theirs[0])?.focus();
  }

  const nodeHref = (n: TreeRow) => `/app/memories/${n.memoryId}/nodes/${n.id}`;

  // ── Table ────────────────────────────────────────────────────────────
  let tableRows = $state<MemoryNode[]>([]);
  let tableConsumed = 0;
  let tableHasMore = $state(false);
  let tableStatus = $state<Status>('idle');

  // portal#2693: content search, filters and sort are run by the SERVER over the whole memory (the
  // nodes/page door); none is ever a filter over the rows loaded so far. `typed` is the search box,
  // `criteria` what the list currently answers (NO_CRITERIA = the plain paged list).
  // The same list the door allow-lists (visible types only), from the one shared source.
  const TYPE_CHOICES: readonly string[] = FILTERABLE_NODE_TYPES;
  const typeLabel = (type: string) =>
    ({
      info: t('nodes-tab.type-info', 'Info'),
      reference: t('nodes-tab.type-reference', 'Reference'),
      prompt: t('nodes-tab.type-prompt', 'Prompt'),
      data: t('nodes-tab.type-data', 'Data'),
      chat: t('nodes-tab.type-chat', 'Chat'),
      abstract: t('nodes-tab.type-abstract', 'Abstract'),
    })[type] ?? type;
  // The door refuses a tag with a control character (a 400 a Retry could never fix), so the box does too,
  // by the same rule (isRefusedTag), and says so instead of dropping the tag.
  let tagRefused = $state(false);
  // portal#2763 item 2: a duplicate names the box's own answer (the chip is already there);
  // it is said, never dropped silently.
  let tagDuplicate = $state(false);
  // portal#2820: a new tag tried at FILTER_MAX is said too, not kept silently in the box.
  let tagOverLimit = $state(false);
  let typed = $state('');
  let tagDraft = $state('');
  // portal#2706: the search box holds a pattern, not words. A pattern runs only on Enter (never as you type).
  let regexOn = $state(false);
  const uid = $props.id();
  const helpId = `nodes-regex-help-${uid}`;
  const alertId = `nodes-regex-alert-${uid}`;
  // portal#2763 item 2 + portal#2820: the tag box's own refusal, duplicate and limit messages, each
  // tied to the input. All three regions stay mounted and only their content changes (the portal#1627
  // live-region law).
  const tagRefusedId = `nodes-tag-alert-${uid}`;
  const tagDuplicateId = `nodes-tag-dup-${uid}`;
  const tagOverLimitId = `nodes-tag-over-limit-${uid}`;
  const tagReasonId = $derived(tagRefused ? tagRefusedId : tagDuplicate ? tagDuplicateId : tagOverLimit ? tagOverLimitId : undefined);
  function retireTagReasons() {
    tagRefused = false;
    tagDuplicate = false;
    tagOverLimit = false;
  }
  let criteria = $state<TableCriteria>(NO_CRITERIA);

  // ── Object type and property columns (portal#2838) ────────────────────
  // The object type narrows the list on the server (findNodes filter.objectType). The property columns
  // show values from each node's `properties` (plaintext at rest, hrn:node:hadronmemory.com:specs:cor:dmo:020:05), read lazily for the
  // rows on screen and only while a column is on, so with none on the list reads exactly what it did.
  // Never `data`: a different, unschematised field, ciphertext on an encrypted memory (hrn:node:hadronmemory.com:specs:cor:sec:040:05).
  const memorySchema = $derived(readMemorySchema(schema));
  const collectionNames = $derived(objectTypeNames(memorySchema));
  const columnChoices = $derived(propertyColumnChoices(memorySchema, criteria.objectType));
  let propertyColumns = $state<string[]>([]);
  // The declared fields, then any field added by name, so an added one can be turned off again.
  const offeredFields = $derived([...new Set([...columnChoices.declared, ...propertyColumns])]);
  let propertyDraft = $state('');
  // portal#2871: a field name with a control character is refused, said, and stays typed.
  let propertyRefused = $state(false);
  const propertyAlertId = `nodes-property-add-alert-${uid}`;
  // A schema-less memory takes the object type as text; it applies on Enter.
  let objectTypeDraft = $state('');
  let objectTypeRefused = $state(false);
  const objectTypeAlertId = `nodes-object-type-alert-${uid}`;
  const nodeProperties = createNodeColumns<NodePropertiesRow>(async (refs) => {
    const res = await fetch('/api/nodes/properties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refs }),
    });
    if (!res.ok) throw new Error(`properties ${res.status}`);
    return (await res.json()) as { rows: NodePropertiesRow[]; unavailable: string[]; omitted: string[] };
  });
  onDestroy(() => nodeProperties.destroy());
  const propertyData = $derived(Object.fromEntries(Object.entries(nodeProperties.rows).map(([id, r]) => [id, r.properties])));
  const readVisibleProperties = (ids: string[]) => void nodeProperties.ensure(ids);

  // A new object type re-scopes the chosen columns: a strict collection keeps only what it declares.
  function rescopePropertyColumns() {
    propertyColumns = keepPropertyColumns(propertyColumns, propertyColumnChoices(memorySchema, criteria.objectType));
    // A strict collection has no add box, so no reason is left behind for it.
    if (!propertyColumnChoices(memorySchema, criteria.objectType).canAdd) propertyRefused = false;
  }

  // ── Property filter and sort by property (portal#2839) ────────────────
  // Run by the server over the whole memory (findNodes filter.where and sortProperty) and saved with
  // a view. A stored one that fails the door's checks, or that the server refuses, is removed and
  // said; one the reader just typed stays for them to change.
  // portal#2923: each removed part keeps its own cause, so the notice never says the server refused a
  // part that was not sent. A restore starts it over; a later refusal adds to it.
  type Removed = Partial<Record<'where' | 'sortProperty', 'refused' | 'invalid'>>;
  type Notice = 'invalid' | 'refused-both' | 'refused-filter' | 'refused-sort' | 'refused-filter-invalid-sort' | 'refused-sort-invalid-filter';
  let removed: Removed = {};
  let viewNotice = $state<Notice | null>(null);
  function noticeFor({ where, sortProperty }: Removed): Notice | null {
    if (where === 'refused') return sortProperty === 'refused' ? 'refused-both' : sortProperty === 'invalid' ? 'refused-filter-invalid-sort' : 'refused-filter';
    if (sortProperty === 'refused') return where === 'invalid' ? 'refused-sort-invalid-filter' : 'refused-sort';
    return where || sortProperty ? 'invalid' : null;
  }
  // The values were just removed by a refusal, not by the reader: an editor holding an unapplied draft keeps it.
  let holdDrafts = $state(false);
  // Where each of the filter and sort now asked came from: a saved view the server has not answered
  // yet ('view'), one it has since accepted, or the reader.
  type Origin = 'view' | 'accepted' | 'typed';
  const QUERY_KEYS = ['where', 'sortProperty'] as const;
  const origin: Record<(typeof QUERY_KEYS)[number], Origin> = { where: 'typed', sortProperty: 'typed' };
  // Every read the server has answered.
  const answeredReads = new Set<string>();
  // portal#2910: the saved view the live filter and sort were last restored from, and what it stored,
  // so a refusal of exactly those values can be remembered for that view (see $lib/nodes-tab-refusal).
  let appliedViewId: string | null = null;
  let appliedQuery: { where: string; sortProperty: string } = { where: '', sortProperty: '' };
  // portal#2923: every saved view applied while the current read is in flight, with what it stored. Views
  // with the same criteria share one read, so its refusal is theirs as much as the last one's.
  let readViews = new Map<string, typeof appliedQuery>();
  let filterStatus = $state('');
  let editorVersion = $state(0);
  let encryptedLeftOut = $state(false);
  const collection = $derived(
    memorySchema && Object.hasOwn(memorySchema.objectTypes, criteria.objectType) ? memorySchema.objectTypes[criteria.objectType] : null,
  );
  // The chosen collection's fields, or every declared one: what a sort path can be picked from.
  const sortCollections = $derived(collection ? [collection] : Object.values(memorySchema?.objectTypes ?? {}));

  function checkWhere(text: string): string | null {
    const parsed: unknown = JSON.parse(text);
    // parseDoorWhere reads null as "none asked", which is not a filter to apply.
    if (parsed !== null && parseDoorWhere(parsed) !== 'invalid') return null;
    return t('nodes-tab.filter-limits', 'This filter cannot be applied. Use the path and operator grammar, within {depth} levels, {leaves} conditions, {values} values in a list, {segments} path parts and {bytes} bytes.', {
      depth: WHERE_MAX_DEPTH, leaves: WHERE_MAX_LEAVES, values: WHERE_MAX_IN, segments: PATH_MAX_SEGMENTS, bytes: WHERE_MAX_BYTES,
    });
  }

  function changeQuery(patch: Pick<Partial<TableCriteria>, 'where' | 'sortProperty'>) {
    if (patch.where !== undefined) origin.where = 'typed';
    if (patch.sortProperty !== undefined) origin.sortProperty = 'typed';
    // A value the reader types or applies is sent, whatever was remembered as refused for the view (only a
    // restore consults the marker). The marker stays until the server accepts that exact value (see loadTablePage).
    removed = {};
    viewNotice = null;
    holdDrafts = false;
    setCriteria(patch);
  }
  const applyWhere = (text: string) => changeQuery({ where: text.trim() ? JSON.stringify(JSON.parse(text)) : '' });
  const applySort = (sortProperty: PropertySort | null) => changeQuery({ sortProperty });

  function setObjectType(value: string) {
    const v = value.trim();
    objectTypeRefused = isRefusedObjectType(v);
    if (objectTypeRefused) return;
    // A declared field belongs to one collection: its filter does not carry to another.
    if (v !== criteria.objectType && criteria.where !== '') {
      filterStatus = t('nodes-tab.filter-type-changed', 'Property filter removed because the object type changed.');
      changeQuery({ where: '' });
    }
    setCriteria({ objectType: v });
    rescopePropertyColumns();
  }

  function toggleProperty(field: string) {
    propertyColumns = propertyColumns.includes(field) ? propertyColumns.filter((f) => f !== field) : [...propertyColumns, field];
  }

  function addProperty() {
    const field = propertyDraft.trim();
    if (field === '') return;
    propertyRefused = hasControlCharacter(field);
    if (propertyRefused) return;
    if (!propertyColumns.includes(field)) propertyColumns = [...propertyColumns, field];
    propertyDraft = '';
  }
  const narrowed = $derived(hasCriteria(criteria));
  // portal#2702: a sort changes the order and filters nothing, so it must not say it searched or filtered.
  const sortOnly = $derived((criteria.sort !== '' || criteria.sortProperty !== null) && !hasCriteria({ ...criteria, sort: '', sortProperty: null }));

  function setCriteria(patch: Partial<TableCriteria>) {
    const next = { ...criteria, ...patch };
    // One order at a time. The plain sort's own control passes sortProperty: null.
    if (next.sortProperty) next.sort = '';
    if (next.q === '') next.regex = false;
    // Relevance only means something for a text search, and a pattern match has no ranking.
    if (next.sort === 'relevance' && (next.q === '' || next.regex)) next.sort = '';
    if (JSON.stringify(next) === JSON.stringify(criteria)) return;
    criteria = next;
    // portal#2871: what was read, and what failed, belongs to the list being replaced.
    nodeProperties.reset();
    tableCtl.abort();
    tableCtl = new AbortController();
    tableRows = [];
    tableConsumed = 0;
    tableHasMore = false;
    tableStatus = 'idle';
    encryptedLeftOut = false;
    void loadTablePage();
  }

  // portal#2705: the views strip reads and applies the criteria through the same setCriteria, so a
  // view is the typed search again: one bounded nodes/page read, the viewer's own token.
  const listKey = $derived(viewerId ? nodesListKey(viewerId, memoryId, view) : undefined);
  const serverView = {
    get: () => criteriaToServerView(criteria),
    apply: (view: SavedView, options?: { viewId?: string }) => {
      // ViewTabs' init resumes after an awaited storage read: it can land after teardown.
      if (!alive) return;
      const { criteria: next, invalid } = readViewCriteria(view, TYPE_CHOICES);
      appliedViewId = options?.viewId ?? null;
      appliedQuery = { where: next.where, sortProperty: next.sortProperty ? JSON.stringify(next.sortProperty) : '' };
      // A read this apply replaces is aborted and its set with it (see loadTablePage).
      if (appliedViewId) readViews.set(appliedViewId, appliedQuery);
      // portal#2910: values the server already refused for this view in this session are not sent again.
      const refused = listKey && appliedViewId ? readRefusal(listKey, appliedViewId) : {};
      const lostWhere = refused.where !== undefined && refused.where === appliedQuery.where;
      const lostSort = refused.sortProperty !== undefined && refused.sortProperty === appliedQuery.sortProperty;
      if (lostWhere) next.where = '';
      if (lostSort) next.sortProperty = null;
      removed = {};
      if (lostWhere) removed.where = 'refused';
      else if (invalid.where) removed.where = 'invalid';
      if (lostSort) removed.sortProperty = 'refused';
      else if (invalid.sortProperty) removed.sortProperty = 'invalid';
      viewNotice = noticeFor(removed);
      // A view whose read the server has already answered (an identical view sends none) has nothing
      // unanswered in it.
      origin.where = origin.sortProperty = answeredReads.has(JSON.stringify(next)) ? 'accepted' : 'view';
      holdDrafts = false;
      filterStatus = '';
      editorVersion++;
      clearTimeout(searchTimer);
      typed = next.q;
      // The checkbox mirrors the view's flag, so an applied pattern view is not shown as plain words.
      regexOn = next.regex;
      tagDraft = '';
      retireTagReasons();
      objectTypeDraft = next.objectType;
      objectTypeRefused = false;
      setCriteria(next);
      rescopePropertyColumns();
      // An empty-criteria view changes nothing, yet the list still has to be read once.
      ensureLoaded();
    },
    // portal#2923: an overwritten view starts clean. A value it still holds that the server refuses is
    // sent once on the next reopen, and marked again.
    saved: (viewId: string) => {
      // A read begun before the save must not mark the rewritten record again; its other views keep theirs.
      readViews.delete(viewId);
      if (listKey) forgetRefusal(listKey, viewId, QUERY_KEYS);
    },
  };

  // portal#2763 item 3: an input event mid-composition is the IME working, not a query. The debounce
  // ignores composition input, as the Enter guard already did, until the composition ends.
  // Chrome's final input still says isComposing, so compositionend schedules the read there;
  // Safari's final input says it is not and this branch runs. Either engine ends with one read.
  function onSearchInput(e: Event) {
    // A composing input also cancels whatever the pre-composition keystrokes had scheduled:
    // that timer must not fire mid-composition on half-composed text (compositionend reschedules).
    if ((e as InputEvent).isComposing) { clearTimeout(searchTimer); return; }
    scheduleSearch();
  }

  function onCompositionEnd() {
    scheduleSearch();
  }

  function scheduleSearch() {
    clearTimeout(searchTimer);
    if (regexOn) return;
    searchTimer = setTimeout(() => setCriteria({ q: typed.trim() }), SEARCH_DEBOUNCE_MS);
  }

  function submitSearch() {
    clearTimeout(searchTimer);
    const q = typed.trim();
    setCriteria({ q, regex: regexOn && q !== '' });
  }

  function setRegex(on: boolean) {
    regexOn = on;
    clearTimeout(searchTimer);
    // A search already showing is asked again in the other mode. Text typed since waits for Enter: with the
    // box ticked a pattern never runs as you type, and unticking does not submit it either (portal#2711).
    if (criteria.q !== '') setCriteria({ regex: on });
  }

  function toggleType(type: string) {
    setCriteria({ types: criteria.types.includes(type) ? criteria.types.filter((x) => x !== type) : [...criteria.types, type] });
  }

  // portal#2763 item 2 (ruled "keep"): a tag the box does not take (refused, duplicate, or past the
  // limit) stays typed beside the reason, so the reader fixes it instead of typing it again.
  function addTag() {
    const tag = tagDraft.trim();
    tagRefused = isRefusedTag(tag);
    tagDuplicate = !tagRefused && tag !== '' && criteria.tags.includes(tag);
    tagOverLimit = !tagRefused && !tagDuplicate && tag !== '' && criteria.tags.length >= FILTER_MAX;
    if (tagRefused || tagDuplicate || tagOverLimit) return;
    tagDraft = '';
    if (tag !== '') setCriteria({ tags: [...criteria.tags, tag] });
  }

  function clearSearch() {
    clearTimeout(searchTimer);
    typed = '';
    tagDraft = '';
    retireTagReasons();
    regexOn = false;
    objectTypeDraft = '';
    objectTypeRefused = false;
    filterStatus = '';
    removed = {};
    viewNotice = null;
    origin.where = origin.sortProperty = 'typed';
    holdDrafts = false;
    editorVersion++;
    setCriteria(NO_CRITERIA);
  }

  async function loadTablePage() {
    if (tableStatus === 'loading') return;
    tableStatus = 'loading';
    const offset = tableConsumed;
    const ctl = tableCtl;
    readViews = new Map(appliedViewId ? [[appliedViewId, appliedQuery]] : []);
    const page = await readTablePage(memoryId, offset, ctl.signal, criteria, view);
    // A newer search replaced this one while it was in flight: its answer is not ours to show.
    if (!alive || ctl !== tableCtl) return;
    if (!page) {
      tableStatus = 'failed';
      return;
    }
    if (page === 'invalid') {
      tableStatus = 'invalid';
      return;
    }
    if (page === 'refused') {
      // "Filter applied." would contradict the refusal.
      filterStatus = '';
      // portal#2839 condition 5 (ruled on the issue): a view's filter and sort in a refused read are all
      // removed, in one notice, and none is tried alone. The suspects are the saved values the server has
      // not answered yet; failing those, accepted ones when the server now refuses a read it has answered.
      const asked = QUERY_KEYS.filter((k) => criteria[k]);
      let drop = asked.filter((k) => origin[k] === 'view');
      if (drop.length === 0 && asked.every((k) => origin[k] === 'accepted') && answeredReads.has(JSON.stringify(criteria))) drop = asked;
      if (drop.length === 0) {
        tableStatus = 'refused';
        return;
      }
      for (const k of drop) removed[k] = 'refused';
      viewNotice = noticeFor(removed);
      // portal#2910: what a stored view held and the server refused, so a reopen or remount drops it too.
      if (listKey) {
        const sent = { where: criteria.where, sortProperty: criteria.sortProperty ? JSON.stringify(criteria.sortProperty) : '' };
        for (const [viewId, query] of readViews) {
          const held = QUERY_KEYS.filter((k) => drop.includes(k) && sent[k] !== '' && sent[k] === query[k]);
          if (held.length > 0) rememberRefusal(listKey, viewId, Object.fromEntries(held.map((k) => [k, sent[k]])));
        }
      }
      holdDrafts = true;
      tableStatus = 'idle';
      setCriteria({ ...(drop.includes('where') ? { where: '' } : {}), ...(drop.includes('sortProperty') ? { sortProperty: null } : {}) });
      return;
    }
    if (tableConsumed !== offset) return;
    for (const k of QUERY_KEYS) if (origin[k] === 'view') origin[k] = 'accepted';
    answeredReads.add(JSON.stringify(criteria));
    // portal#2910: the server accepted a value the view had remembered as refused (the reader entered it by hand):
    // the marker for it no longer stands. A retry still refused, or still in flight, leaves it.
    // portal#3046: so for every view applied while this read was in flight, as a refusal marks them all.
    // A marker holds what its view stored when refused, so matching it to what was sent is matching the
    // stored value; a view whose value was dropped from this read keeps its marker.
    if (listKey) {
      const sent = { where: criteria.where, sortProperty: criteria.sortProperty ? JSON.stringify(criteria.sortProperty) : '' };
      for (const viewId of readViews.keys()) {
        const held = readRefusal(listKey, viewId);
        const accepted = QUERY_KEYS.filter((k) => held[k] !== undefined && held[k] === sent[k]);
        if (accepted.length > 0) forgetRefusal(listKey, viewId, accepted);
      }
    }
    encryptedLeftOut = page.encryptedLeftOut === true;
    tableRows = appendUnique(tableRows, page.rows);
    tableConsumed = offset + page.rows.length;
    tableHasMore = page.hasMore;
    tableStatus = 'done';
  }

  // portal#2695: an empty Instructions list says where the notes are.
  const noneText = $derived(view === 'instructions'
    ? t('nodes-tab.none-instructions', 'No instructions in this memory. Switch to Knowledge to see its notes.')
    : t('nodes-tab.none', 'No matching or visible nodes.'));

  // What an empty answer says: what was searched (the scope), and never the pattern (a regex is not echoed).
  const emptyText = $derived.by(() => {
    const { q, regex, scope } = criteria;
    if (!narrowed || sortOnly) return noneText;
    if (q !== '' && regex) {
      // Never the pattern: it is the reader's own text and a regex is not echoed.
      if (scope === 'comments') return t('nodes-tab.regex-none-comments', 'No comments in this memory match that pattern.');
      if (scope === 'all') return t('nodes-tab.regex-none-all', 'Nothing in this memory matches that pattern.');
      return t('nodes-tab.regex-none', 'No nodes in this memory match that pattern.');
    }
    if (q !== '') {
      if (scope === 'comments') return t('nodes-tab.search-none-comments', 'No comments match “{q}” anywhere in this memory.', { q });
      // The widened scope names BOTH kinds it searched (#2713 item 8), parallel to its siblings.
      if (scope === 'all') return t('nodes-tab.search-none-all', 'No nodes or comments in this memory match “{q}”.', { q });
      return t('nodes-tab.search-none', 'No nodes match “{q}” anywhere in this memory.', { q });
    }
    if (scope === 'comments') return t('nodes-tab.filter-none-comments', 'No comments in this memory match these filters.');
    if (scope === 'all') return t('nodes-tab.filter-none-all', 'No nodes or comments in this memory match these filters.');
    return t('nodes-tab.filter-none', 'No nodes in this memory match these filters.');
  });

  // What a pattern search covered, as whole sentences (a fragment would not translate): the scope, never the pattern.
  const regexStatusLine = $derived.by(() => {
    const more = tableHasMore;
    if (criteria.scope === 'comments') {
      return more
        ? t('nodes-tab.regex-more-comments', 'Searched every comment in this memory with the pattern; more matches are available.')
        : t('nodes-tab.regex-all-comments', 'Searched every comment in this memory with the pattern; these are all the matches.');
    }
    if (criteria.scope === 'all') {
      return more
        ? t('nodes-tab.regex-more-everything', 'Searched every node and comment in this memory with the pattern; more matches are available.')
        : t('nodes-tab.regex-all-everything', 'Searched every node and comment in this memory with the pattern; these are all the matches.');
    }
    return more
      ? t('nodes-tab.regex-more', 'Searched every node in this memory with the pattern; more matches are available.')
      : t('nodes-tab.regex-all', 'Searched every node in this memory with the pattern; these are all the matches.');
  });

  // The Table's rows: an empty name or the empty loc still gets a label (the Tree's "(root node)").
  const tableView = $derived(
    tableRows.map((n) => (n.name ? n : { ...n, name: n.loc === '' ? t('nodes-tab.root-node', '(root node)') : n.loc })),
  );

  function show(next: 'tree' | 'table') {
    pane = next;
    try {
      window.localStorage.setItem(PANE_KEY, next);
    } catch {
      /* a convenience only */
    }
    ensureLoaded();
  }

  function ensureLoaded() {
    if (pane === 'table' && tableStatus === 'idle') void loadTablePage();
    if (pane === 'tree' && !folders.has(TOP)) void loadFolder(memoryId, TOP);
  }

  onMount(() => {
    try {
      if (window.localStorage.getItem(PANE_KEY) === 'tree') pane = 'tree';
    } catch {
      /* default stays */
    }
    try {
      if (window.matchMedia?.('(pointer: coarse)').matches) rowHeight = ROW_HEIGHT_COARSE;
    } catch {
      /* fine pointer */
    }
    // portal#2705: a stored view that will apply on its own replaces the plain first read, so the
    // plain one is not made first (it would be aborted, and a wasted door call).
    if (listKey && pane === 'table') void startWithViews(listKey);
    else ensureLoaded();
  });

  async function startWithViews(key: string) {
    let willApply = false;
    try {
      const views = await localStorageViewStore.list(key);
      willApply = resolveInitialView(views, await localStorageViewStore.getActiveId(key)) !== null;
    } catch {
      /* unreadable storage: read the plain list */
    }
    if (!alive) return;
    if (!willApply) ensureLoaded();
  }
</script>

<section class="space-y-3" data-testid="lazy-nodes-browser" aria-label={t('nodes-tab.label', 'Nodes')}>
  <ViewToggle
    label={t('nodes-tab.view', 'Nodes view')}
    class="ml-auto"
    options={[
      { id: 'table', label: t('nodes-tab.table', 'Table') },
      { id: 'tree', label: t('nodes-tab.tree', 'Tree') },
    ]}
    value={pane}
    onselect={show}
  />
  <p class="text-xs text-zinc-500" data-testid="nodes-scope">
    {#if view === 'instructions'}
      {t('nodes-tab.scope-instructions', 'Listing live instruction nodes, and comments only when you choose them. Pages load as you ask; the list can skip or repeat a row if the memory changes while you browse.')}
    {:else}
      {t('nodes-tab.scope', 'Listing live nodes. Instruction nodes are in the Instructions view, and comments only when you choose them. Pages load as you ask; the list can skip or repeat a row if the memory changes while you browse.')}
    {/if}
  </p>

  {#if pane === 'tree'}
    <p class="text-xs text-zinc-500" data-testid="tree-limit">
      {t('nodes-tab.tree-limit', 'Branches without a node of their own are listed and marked. The Table lists every node.')}
      <button type="button" class="text-indigo-500 hover:underline pointer-coarse:min-h-11 pointer-coarse:px-2" onclick={() => show('table')}>{t('nodes-tab.open-table', 'Open the Table')}</button>
    </p>
    <LiveRegion class="sr-only" data-testid="tree-loading">{#each loadingFolders as { key, loc, inherited, sourceMemoryName } (key)}<span class="block">{loc === TOP ? t('nodes-tab.loading', 'Loading…') : inherited && sourceMemoryName ? t('nodes-tab.loading-folder-from-memory', 'Loading folder {loc} from {memory}…', { loc, memory: sourceMemoryName }) : inherited ? t('nodes-tab.loading-folder-inherited', 'Loading inherited folder {loc}…', { loc }) : t('nodes-tab.loading-folder', 'Loading {loc}…', { loc })}</span>{/each}</LiveRegion>
    <!-- portal#2775 + the portal#1627 live-region law: mounted once, only its content changes. The failed
         row below is windowed in and out of the DOM, so the row shows the text and this region announces it. -->
    <span class="sr-only" role="alert" data-testid="tree-failed">{#each failedFolders as { key, loc, inherited, sourceMemoryName } (key)}<span class="block">{loc === TOP ? t('nodes-tab.failed', 'Could not load this page.') : inherited && sourceMemoryName ? t('nodes-tab.failed-folder-from-memory', 'Could not load folder {loc} from {memory}.', { loc, memory: sourceMemoryName }) : inherited ? t('nodes-tab.failed-folder-inherited', 'Could not load inherited folder {loc}.', { loc }) : t('nodes-tab.failed-folder', 'Could not load folder {loc}.', { loc })}</span>{/each}</span>
    <div
      class="max-h-[28rem] overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800"
      data-testid="tree-scroller"
      bind:this={scroller}
      onscroll={(e) => { scrollTop = e.currentTarget.scrollTop; viewport = e.currentTarget.clientHeight || FALLBACK_VIEWPORT; }}
    >
      {#snippet treeRow(row: FlatRow, at: number | null)}
          <li {@attach (el) => { rowKeys.set(el, rowKey(row)); }} style:height="{rowHeight}px" style:padding-left="{row.depth * 16 + 8}px" style:position={at === null ? undefined : 'absolute'} style:top={at === null ? undefined : `${at * rowHeight}px`} style:left={at === null ? undefined : '0'} style:right={at === null ? undefined : '0'} class="flex items-center gap-2 text-sm">
            {#if row.kind === 'node'}
              {#if row.node.loc === ''}
                <span class="w-5 shrink-0"></span>
              {:else}
              <button
                type="button"
                class="inline-flex h-5 w-5 shrink-0 items-center justify-center text-zinc-500 pointer-coarse:h-11 pointer-coarse:w-11"
                aria-expanded={row.open}
                {@attach row.node.hasNode ? undefined : register(itemEls, row.node.id)}
                aria-label={row.open ? t('nodes-tab.collapse', 'Collapse') : t('nodes-tab.expand', 'Expand')}
                onclick={() => toggle(row.node.memoryId, row.node.loc)}
              >{row.open ? '▾' : '▸'}</button>
              {/if}
              {#if row.node.hasNode}
                <a data-testid="tree-node" {@attach register(itemEls, row.node.id)} href={nodeHref(row.node)} class="min-w-0 truncate text-zinc-900 hover:underline dark:text-white" title={row.node.loc}>
                  {row.node.name || row.node.loc || t('nodes-tab.root-node', '(root node)')}
                </a>
              {:else}
                <!-- portal#2685: a branch that only has nodes below it. Expandable, never a link. -->
                <span data-testid="tree-branch" class="min-w-0 truncate italic text-zinc-500 dark:text-zinc-400" title={row.node.loc}>{row.node.name}</span>
                <span class="shrink-0 rounded border border-dashed border-zinc-300 px-1.5 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400" data-testid="tree-branch-mark" title={t('nodes-tab.branch-hint', 'This branch has nodes below it, but no node of its own.')}>{t('nodes-tab.branch-mark', 'no node')}</span>
              {/if}
              <span class="min-w-0 truncate text-xs text-zinc-500">{row.node.loc === '' ? t('nodes-tab.root-node', '(root node)') : row.node.loc}</span>
              {#if row.node.memoryId !== memoryId}
                <span class="shrink-0 rounded bg-zinc-100 px-1.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">{t('nodes-tab.inherited', 'inherited')}</span>
              {/if}
            {:else if row.status === 'loading'}
              <span class="text-xs text-zinc-500">{t('nodes-tab.loading', 'Loading…')}</span>
            {:else if row.status === 'failed'}
              {#if row.pending}
                <span class="text-xs text-zinc-500">{t('nodes-tab.loading', 'Loading…')}</span>
              {:else}
                <span class="text-xs text-red-600 dark:text-red-400">{t('nodes-tab.failed', 'Could not load this page.')}</span>
              {/if}
              <button type="button" class="text-xs text-indigo-500 hover:underline aria-disabled:opacity-60 pointer-coarse:min-h-11 pointer-coarse:px-2" aria-disabled={row.pending ? 'true' : undefined} aria-label={folderActionName('retry', row.memory, row.loc, row.sourceMemoryName)} onclick={(e) => activate(e.currentTarget, 'retry', row.memory, row.loc)}>{t('nodes-tab.retry', 'Retry')}</button>
            {:else if row.status === 'empty'}
              <span class="text-xs text-zinc-500" {@attach register(statusEls, row.key)} tabindex="-1">{row.loc === TOP ? noneText : t('nodes-tab.no-children', 'No child nodes.')}</span>
            {:else}
              {#if row.pending}<span class="text-xs text-zinc-500">{t('nodes-tab.loading', 'Loading…')}</span>{:else if row.failed}<span class="text-xs text-red-600 dark:text-red-400">{t('nodes-tab.failed', 'Could not load this page.')}</span>{/if}
              <button type="button" class="text-xs text-indigo-500 hover:underline aria-disabled:opacity-60 pointer-coarse:min-h-11 pointer-coarse:px-2" aria-disabled={row.pending ? 'true' : undefined} aria-label={folderActionName('more', row.memory, row.loc, row.sourceMemoryName)} onclick={(e) => activate(e.currentTarget, 'more', row.memory, row.loc)}>{t('nodes-tab.more-nodes', 'Load more nodes')}</button>
            {/if}
          </li>
      {/snippet}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ul data-testid="tree-list" bind:this={treeList} onfocusin={trackFocus} onfocusout={releaseFocus} onkeydown={tabFromPinned} aria-label={t('nodes-tab.tree', 'Tree')} style:position="relative" style:height="{flatRows.length * rowHeight}px" style:padding-top="{first * rowHeight}px" style:box-sizing="border-box">
        {#each mounted as row (rowKey(row))}
          {@render treeRow(row, pinned && rowKey(row) === focusedKey ? pinned.at : null)}
        {/each}
      </ul>
    </div>
    <LiveRegion data-testid="tree-note-region">{#if treeNote}<p bind:this={noteEl} tabindex="-1" class="text-xs text-zinc-500" data-testid="tree-note">{treeNote}</p>{/if}</LiveRegion>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <input
        type="search"
        data-testid="nodes-search"
        class="min-w-[10rem] max-w-sm flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500 pointer-coarse:min-h-11"
        placeholder={t('nodes-tab.search-placeholder', 'Search this memory')}
        aria-label={t('nodes-tab.search-label', 'Search the content of every node in this memory')}
        maxlength={SEARCH_MAX}
        aria-describedby={[regexOn ? helpId : '', tableStatus === 'invalid' ? alertId : ''].filter(Boolean).join(' ') || undefined}
        aria-invalid={tableStatus === 'invalid' ? 'true' : undefined}
        bind:value={typed}
        oninput={onSearchInput}
        oncompositionend={onCompositionEnd}
        onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submitSearch(); }}
      />
      <label class="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 pointer-coarse:min-h-11">
        <input type="checkbox" data-testid="nodes-regex" checked={regexOn} onchange={(e) => setRegex(e.currentTarget.checked)} />
        {t('nodes-tab.regex', 'Regular expression')}
      </label>
      {#if typed !== '' || narrowed}
        <button type="button" data-testid="nodes-search-clear" class="rounded-md px-2 py-1.5 text-sm text-indigo-500 hover:underline pointer-coarse:min-h-11 pointer-coarse:px-3" onclick={clearSearch}>{t('nodes-tab.search-clear', 'Clear')}</button>
      {/if}
    </div>
    {#if regexOn}
      <p id={helpId} class="text-xs text-zinc-500" data-testid="nodes-regex-help">{t('nodes-tab.regex-help', 'Press Enter to search with the pattern. Patterns are POSIX regular expressions as PostgreSQL runs them, not JavaScript, and backreferences are refused. Patterns are limited to {max} characters.', { max: SEARCH_MAX })}</p>
    {/if}
    <!-- the reader's own pattern: said once, here beside the box, never echoed, and nothing to retry.
         Said whenever the status is invalid, not only with the box ticked: a refused read never goes silent.
         portal#2775 + the portal#1627 live-region law: the region stays mounted and only its content changes. -->
    <p id={alertId} class="empty:m-0 text-sm text-red-600 dark:text-red-400" role="alert" data-testid="nodes-regex-invalid">{#if tableStatus === 'invalid'}{t('nodes-tab.regex-invalid', 'That is not a valid pattern. Change it and press Enter.')}{/if}</p>
    <div class="flex flex-wrap items-center gap-2" data-testid="nodes-filters">
      <!-- portal#2695: in Instructions the class is the type, so the type chips (which never name `system`) are not offered. -->
      {#if view === 'knowledge'}
      <div role="group" aria-label={t('nodes-tab.filter-types', 'Node type')} class="flex flex-wrap gap-1">
        {#each TYPE_CHOICES as type (type)}
          <button
            type="button"
            data-testid={`nodes-type-${type}`}
            aria-pressed={criteria.types.includes(type)}
            class="rounded-full border px-2.5 py-1 text-xs pointer-coarse:min-h-11 pointer-coarse:px-3 {criteria.types.includes(type) ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : 'border-zinc-300 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-400'}"
            onclick={() => toggleType(type)}
          >{typeLabel(type)}</button>
        {/each}
      </div>
      {/if}
      <label class="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 pointer-coarse:min-h-11">
        <input type="checkbox" data-testid="nodes-mine" checked={criteria.mine} onchange={(e) => setCriteria({ mine: e.currentTarget.checked })} />
        {t('nodes-tab.filter-mine', 'My nodes')}
      </label>
      <select
        data-testid="nodes-changed"
        aria-label={t('nodes-tab.filter-changed', 'Changed')}
        class="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 pointer-coarse:min-h-11"
        value={criteria.changed}
        onchange={(e) => setCriteria({ changed: e.currentTarget.value as TableCriteria['changed'] })}
      >
        <option value="">{t('nodes-tab.changed-any', 'Changed any time')}</option>
        <option value="24h">{t('nodes-tab.changed-24h', 'Changed in the last 24 hours')}</option>
        <option value="7d">{t('nodes-tab.changed-7d', 'Changed in the last 7 days')}</option>
        <option value="30d">{t('nodes-tab.changed-30d', 'Changed in the last 30 days')}</option>
      </select>
      <select
        data-testid="nodes-scope-select"
        aria-label={t('nodes-tab.filter-scope', 'Show')}
        class="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 pointer-coarse:min-h-11"
        value={criteria.scope}
        onchange={(e) => setCriteria({ scope: e.currentTarget.value as TableCriteria['scope'] })}
      >
        <option value="">{t('nodes-tab.scope-content', 'Nodes')}</option>
        <option value="comments">{t('nodes-tab.scope-comments', 'Comments')}</option>
        <option value="all">{t('nodes-tab.scope-all', 'Nodes and comments')}</option>
      </select>
      <select
        data-testid="nodes-sort"
        aria-label={t('nodes-tab.sort', 'Sort')}
        class="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 pointer-coarse:min-h-11"
        value={criteria.sortProperty ? 'property' : criteria.sort}
        onchange={(e) => {
          const sort = e.currentTarget.value as TableCriteria['sort'];
          viewNotice = null;
          holdDrafts = false;
          setCriteria({ sort, sortProperty: null });
        }}
      >
        <option value="">{t('nodes-tab.sort-default', 'Default order')}</option>
        <option value="loc">{t('nodes-tab.sort-loc', 'By location')}</option>
        <option value="updated">{t('nodes-tab.sort-updated', 'Recently changed')}</option>
        <option value="relevance" disabled={criteria.q === '' || criteria.regex}>{t('nodes-tab.sort-relevance', 'Best match')}</option>
        {#if criteria.sortProperty}<option value="property">{t('nodes-tab.sort-by-property-chosen', 'By property')}</option>{/if}
      </select>
    </div>
    <div class="flex flex-wrap items-center gap-2" data-testid="nodes-tags">
      <input
        type="text"
        data-testid="nodes-tag-input"
        class="w-40 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white pointer-coarse:min-h-11"
        placeholder={t('nodes-tab.tag-placeholder', 'Filter by tag')}
        aria-label={t('nodes-tab.tag-label', 'Filter by a tag')}
        maxlength={TAG_MAX}
        aria-invalid={tagReasonId ? 'true' : undefined}
        aria-describedby={tagReasonId}
        bind:value={tagDraft}
        oninput={retireTagReasons}
        onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); addTag(); } }}
      />
      <button type="button" data-testid="nodes-tag-add" class="rounded-md px-2 py-1 text-xs text-indigo-500 hover:underline pointer-coarse:min-h-11 pointer-coarse:px-3" disabled={tagDraft.trim() === ''} onclick={addTag}>{t('nodes-tab.tag-add', 'Add')}</button>
      {#if criteria.tags.length >= FILTER_MAX}<span class="text-xs text-zinc-500" data-testid="nodes-tag-limit">{t('nodes-tab.tag-limit', 'Tag limit reached')}</span>{/if}
    </div>
    <!-- portal#2763 item 2 + the portal#1627 live-region law: the refusal regions stay mounted and
         only their content changes — a region inserted into the DOM already populated is not
         reliably announced. They sit OUTSIDE the gap-2 row above (an idle span inside it would be a
         phantom flex item) and drop their margin while empty, so an idle region draws nothing. -->
    <span id={tagRefusedId} class="block empty:m-0 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="nodes-tag-refused">{#if tagRefused}{t('nodes-tab.tag-refused', 'A tag cannot contain a tab or other control character, or be longer than {max} characters.', { max: TAG_MAX })}{/if}</span>
    <span id={tagDuplicateId} class="block empty:m-0 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="nodes-tag-duplicate">{#if tagDuplicate}{t('nodes-tab.tag-duplicate', 'That tag is already applied.')}{/if}</span>
    <span id={tagOverLimitId} class="block empty:m-0 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="nodes-tag-over-limit">{#if tagOverLimit}{t('nodes-tab.tag-over-limit', 'You can filter by at most {max} tags. Remove one to add another.', { max: FILTER_MAX })}{/if}</span>
    <!-- portal#2763 item 2: the chips come after the two messages, so a reason stays next to the box
         however many tags are applied. -->
    {#if criteria.tags.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        {#each criteria.tags as tag (tag)}
          <span class="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" data-testid="nodes-tag-chip">
            {tag}
            <button type="button" aria-label={t('nodes-tab.tag-remove', 'Remove tag {tag}', { tag })} class="text-zinc-500 hover:text-zinc-900 dark:hover:text-white pointer-coarse:min-h-11 pointer-coarse:px-2" onclick={() => { retireTagReasons(); setCriteria({ tags: criteria.tags.filter((x) => x !== tag) }); }}>×</button>
          </span>
        {/each}
      </div>
    {/if}
    <!-- portal#2838: what the user wants is to see chosen property values as columns, optionally for one object type. -->
    <div class="flex flex-wrap items-start gap-2" data-testid="nodes-properties">
      {#if collectionNames.length > 0}
        <select
          data-testid="nodes-object-type"
          aria-label={t('nodes-tab.object-type', 'Object type')}
          class="min-w-0 max-w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 pointer-coarse:min-h-11"
          value={criteria.objectType}
          onchange={(e) => setObjectType(e.currentTarget.value)}
        >
          <option value="">{t('nodes-tab.object-type-any', 'Any object type')}</option>
          {#each collectionNames as name (name)}
            <option value={name}>{name}</option>
          {/each}
          <!-- portal#2871: a stored view can name a type the schema no longer declares; it narrows the list, so it is shown. -->
          {#if criteria.objectType !== '' && !collectionNames.includes(criteria.objectType)}
            <option value={criteria.objectType}>{t('nodes-tab.object-type-undeclared', '{name} (not declared by the schema)', { name: criteria.objectType })}</option>
          {/if}
        </select>
      {:else}
        <input
          type="text"
          data-testid="nodes-object-type-input"
          class="w-40 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white pointer-coarse:min-h-11"
          placeholder={t('nodes-tab.object-type-placeholder', 'Filter by object type')}
          aria-label={t('nodes-tab.object-type-label', 'Filter by an object type')}
          maxlength={OBJECT_TYPE_MAX}
          aria-invalid={objectTypeRefused ? 'true' : undefined}
          aria-describedby={objectTypeRefused ? objectTypeAlertId : undefined}
          bind:value={objectTypeDraft}
          oninput={() => { objectTypeRefused = false; }}
          onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); setObjectType(objectTypeDraft); } }}
        />
      {/if}
      <details class="text-xs" data-testid="nodes-property-columns">
        <summary class="cursor-pointer rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300 pointer-coarse:min-h-11">
          {propertyColumns.length > 0
            ? t('nodes-tab.property-columns-count', 'Property columns ({n})', { n: propertyColumns.length })
            : t('nodes-tab.property-columns', 'Property columns')}
        </summary>
        <div class="mt-2 w-72 max-w-full space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          {#if offeredFields.length === 0}
            <p class="text-zinc-500 dark:text-zinc-400">{t('nodes-tab.property-none-declared', 'No fields are declared for this object type.')}</p>
          {:else}
            <div class="space-y-1">
              {#each offeredFields as field (field)}
                <label class="flex items-center gap-2 text-zinc-700 dark:text-zinc-300 pointer-coarse:min-h-11">
                  <input type="checkbox" data-testid="nodes-property-column" value={field} checked={propertyColumns.includes(field)} onchange={() => toggleProperty(field)} />
                  <span class="min-w-0 truncate font-mono">{field}</span>
                </label>
              {/each}
            </div>
          {/if}
          {#if columnChoices.canAdd}
            <div class="flex items-center gap-1">
              <input
                type="text"
                data-testid="nodes-property-add-input"
                class="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 font-mono text-xs text-zinc-900 placeholder-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white pointer-coarse:min-h-11"
                placeholder={t('nodes-tab.property-add-placeholder', 'Field name')}
                aria-label={t('nodes-tab.property-add-label', 'Add a column for a field')}
                maxlength={200}
                bind:value={propertyDraft}
                oninput={() => { propertyRefused = false; }}
                aria-invalid={propertyRefused ? 'true' : undefined}
                aria-describedby={propertyRefused ? propertyAlertId : undefined}
                onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); addProperty(); } }}
              />
              <button type="button" data-testid="nodes-property-add" class="rounded-md px-2 py-1 text-indigo-500 hover:underline disabled:opacity-40 pointer-coarse:min-h-11 pointer-coarse:px-3" disabled={propertyDraft.trim() === ''} onclick={addProperty}>{t('nodes-tab.property-add', 'Add')}</button>
            </div>
          {/if}
          <!-- Mounted whether or not there is an add box (the portal#1627 live-region law): only its content changes. Directly after the add row, before the help text (portal#2886). -->
          <span id={propertyAlertId} class="block empty:m-0 text-red-600 dark:text-red-400" role="alert" data-testid="nodes-property-add-refused">{#if propertyRefused}{t('nodes-tab.property-add-refused', 'A field name cannot contain a tab or other control character.')}{/if}</span>
          {#if columnChoices.canAdd}
            <p class="text-zinc-500 dark:text-zinc-400">{t('nodes-tab.property-add-help', 'Values come from the node properties. Fields the schema does not declare can be added by name.')}</p>
          {/if}
        </div>
      </details>
      <details class="min-w-0 max-w-full text-xs" data-testid="nodes-property-filter">
        <summary class="cursor-pointer rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300 pointer-coarse:min-h-11">
          {criteria.where !== '' ? t('nodes-tab.property-filter-on', 'Property filter (on)') : t('nodes-tab.property-filter', 'Property filter')}
        </summary>
        <div class="mt-2 w-72 max-w-full rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          {#key `${criteria.objectType}:${editorVersion}`}
            <PropertyFilter {collection} {holdDrafts} check={checkWhere} onstatus={(message) => (filterStatus = message)} bind:value={() => criteria.where, applyWhere} />
          {/key}
        </div>
      </details>
      <details class="min-w-0 max-w-full text-xs" data-testid="nodes-property-sort">
        <summary class="cursor-pointer rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300 pointer-coarse:min-h-11">
          {criteria.sortProperty ? t('nodes-tab.property-sort-on', 'Sort by property (on)') : t('nodes-tab.property-sort', 'Sort by property')}
        </summary>
        <div class="mt-2 w-72 max-w-full rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
          {#key editorVersion}
            <PropertySortFields {holdDrafts} collections={sortCollections} value={criteria.sortProperty} onapply={applySort} />
          {/key}
        </div>
      </details>
    </div>
    <LiveRegion data-testid="nodes-property-filter-status">{#if filterStatus}<p class="text-xs text-zinc-500 dark:text-zinc-400">{filterStatus}</p>{/if}</LiveRegion>
    <!-- portal#2839 + the portal#1627 live-region law: mounted once, only the content changes. -->
    <p class="empty:m-0 text-sm text-amber-800 dark:text-amber-400" role="alert" data-testid="nodes-view-dropped">{#if viewNotice === 'invalid'}{t('nodes-tab.view-query-invalid', "This view's saved property filter or sort is no longer valid, so it was removed.")}{:else if viewNotice === 'refused-both'}{t('nodes-tab.view-query-refused-both', "The server refused this view's read, so both its property filter and its sort were removed.")}{:else if viewNotice === 'refused-filter'}{t('nodes-tab.view-query-refused-filter', "The server refused this view's property filter, so it was removed.")}{:else if viewNotice === 'refused-sort'}{t('nodes-tab.view-query-refused-sort', "The server refused this view's sort by property, so it was removed.")}{:else if viewNotice === 'refused-filter-invalid-sort'}{t('nodes-tab.view-query-refused-filter-invalid-sort', "The server refused this view's property filter, and its saved sort by property is no longer valid, so both were removed.")}{:else if viewNotice === 'refused-sort-invalid-filter'}{t('nodes-tab.view-query-refused-sort-invalid-filter', "The server refused this view's sort by property, and its saved property filter is no longer valid, so both were removed.")}{/if}</p>
    <p class="empty:m-0 text-sm text-red-600 dark:text-red-400" role="alert" data-testid="nodes-query-refused">{#if tableStatus === 'refused'}{criteria.regex ? t('nodes-tab.read-refused', 'The server refused this search. Check the property filter, the property sort and the pattern.') : t('nodes-tab.query-refused', 'The server refused this property filter or sort. Change it or clear it.')}{/if}</p>
    <LiveRegion data-testid="nodes-encrypted-left-out">{#if encryptedLeftOut}<p class="text-sm text-amber-800 dark:text-amber-400">{t('nodes-tab.encrypted-left-out', 'This memory was left out: it is encrypted, so a filter or sort on data cannot read it. A filter or sort on properties works.')}</p>{/if}</LiveRegion>
    <span id={objectTypeAlertId} class="block empty:m-0 text-xs text-red-600 dark:text-red-400" role="alert" data-testid="nodes-object-type-refused">{#if objectTypeRefused}{t('nodes-tab.object-type-refused', 'An object type cannot contain a tab or other control character, or be longer than {max} characters.', { max: OBJECT_TYPE_MAX })}{/if}</span>
    <LiveRegion data-testid="nodes-property-status">
      {#if propertyColumns.length > 0 && nodeProperties.loading > 0}<p class="text-xs text-zinc-500">{t('nodes-tab.property-loading', 'Loading property values…')}</p>{/if}
      {#if propertyColumns.length > 0 && nodeProperties.failed > 0}
        <p class="text-xs text-red-600 dark:text-red-400">
          {t('nodes-tab.property-failed', "Property values for {n} nodes couldn't be loaded.", { n: nodeProperties.failed })}
          <button type="button" class="ml-1 font-medium text-indigo-500 hover:underline" onclick={() => void nodeProperties.retry()}>{t('nodes-tab.retry', 'Retry')}</button>
        </p>
      {/if}
    </LiveRegion>
    <LiveRegion data-testid="nodes-tab-none">
      {#if tableStatus === 'done' && tableRows.length === 0 && !encryptedLeftOut}
        <p class="text-sm text-zinc-500">{emptyText}</p>
      {/if}
    </LiveRegion>
    <p class="text-xs text-zinc-500" data-testid="table-partial">
      {#if narrowed && tableStatus === 'done' && tableRows.length > 0}
        {#if criteria.q !== '' && criteria.regex}
          {regexStatusLine}
        {:else if criteria.q !== ''}
          {tableHasMore ? t('nodes-tab.search-more', 'Searched the whole memory for “{q}”; more matches are available.', { q: criteria.q }) : t('nodes-tab.search-all', 'Searched the whole memory for “{q}”; these are all the matches.', { q: criteria.q })}
        {:else if sortOnly}
          {tableHasMore ? t('nodes-tab.sort-more', 'Sorted the whole memory; more rows are available.') : t('nodes-tab.sort-all', 'Sorted the whole memory; these are all the rows.')}
        {:else}
          {tableHasMore ? t('nodes-tab.filter-more', 'Filtered the whole memory; more matches are available.') : t('nodes-tab.filter-all', 'Filtered the whole memory; these are all the matches.')}
        {/if}
      {:else if sortOnly && tableStatus === 'loading'}
        {t('nodes-tab.sorting', 'Sorting the whole memory…')}
      {:else if narrowed && tableStatus === 'loading'}
        {t('nodes-tab.searching', 'Searching the whole memory…')}
      {:else if narrowed && tableStatus !== 'done'}
        <!-- failed: the alert below says so; the plain-list caveat does not apply to a server search -->
      {:else if narrowed}
        <!-- an empty narrowed answer: the no-match line above says it; "End of the list." beside it would contradict it -->
      {:else if tableStatus === 'done' && !tableHasMore}
        {t('nodes-tab.table-end', 'End of the list.')}
      {:else}
        {t('nodes-tab.table-partial', 'Sorting and paging below apply to the rows loaded so far, not the whole memory.')}
      {/if}
      {#if tableRows.length > 0}{t('nodes-tab.loaded-count', '{n} loaded', { n: tableRows.length })}{/if}
    </p>
    {#if listKey}
      <!-- No re-key here: TanStack's autoResetPageIndex returns to page one when the rows change (pinned in the client test).
           The strip must outlive an empty answer (a view that finds nothing still has to be switched away from),
           so the list is always mounted; the page above says "no match" once. Scroll-to-top needs no re-key either:
           the new read is awaited, so the swap always passes through the rows-empty branch once, and that render
           tears the table block — with its scroll container — down; the rows that land mount a fresh container
           at zero. The NodeList component itself never remounts (that is the point of no-re-key); only its
           table block does. -->
      <NodeList
        nodes={tableView}
        hideSearch
        viewMemoryId={memoryId}
        {listKey}
        {serverView}
        emptyMessage=""
        {propertyColumns}
        {propertyData}
        onvisiblenodes={readVisibleProperties}
        onviewinit={(applied) => {
          // #2713 item 9: startWithViews skipped the plain first read on the promise
          // that the strip's init applies a stored view. When that init settles
          // WITHOUT applying one, the old floor returns: one plain read. The alive
          // guard keeps a post-teardown settlement from starting a fetch, exactly
          // like the guard inside apply.
          if (!applied && alive) ensureLoaded();
        }}
      />
    {:else if tableRows.length > 0}
      <!-- keyed on the criteria: a new search starts a fresh table (page, sort and scroll reset) -->
      {#key criteria}<NodeList nodes={tableView} hideSearch viewMemoryId={memoryId} {propertyColumns} {propertyData} onvisiblenodes={readVisibleProperties} />{/key}
    {/if}
    <LiveRegion>{#if tableStatus === 'loading'}<p class="text-sm text-zinc-500">{t('nodes-tab.loading', 'Loading…')}</p>{/if}</LiveRegion>
    <!-- portal#2775 + the portal#1627 live-region law: the failed message and its Retry sit inside a region that stays mounted. -->
    <p class="empty:m-0 text-sm text-red-600 dark:text-red-400" role="alert" data-testid="nodes-table-failed">{#if tableStatus === 'failed'}
      {t('nodes-tab.failed', 'Could not load this page.')}
      <button type="button" class="text-indigo-500 hover:underline" onclick={() => { tableStatus = 'idle'; void loadTablePage(); }}>{t('nodes-tab.retry', 'Retry')}</button>
    {/if}</p>
    {#if tableStatus === 'loading'}
      <!-- announced by the LiveRegion above -->
    {:else if tableStatus === 'invalid'}
      <!-- said beside the search box above -->
    {:else if tableStatus === 'failed'}
      <!-- said and retried in the alert region above -->
    {:else if tableStatus === 'refused'}
      <!-- said above; the reader changes the filter or sort -->
    {:else if tableStatus === 'done' && tableHasMore}
      <button type="button" class="rounded-md border border-zinc-300 px-3 py-1.5 text-sm pointer-coarse:min-h-11 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900" onclick={loadTablePage}>{t('nodes-tab.more-nodes', 'Load more nodes')}</button>
    {/if}
  {/if}
</section>
