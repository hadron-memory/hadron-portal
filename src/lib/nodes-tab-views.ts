// portal#2705: what a saved view on the Nodes tab holds. A view is stored per browser profile
// (localStorageViewStore), so it only ever carries the allow-listed step 1 parameters, each
// re-validated on the way back in: a hand-edited or stale record can never widen what the
// bounded nodes/page door is asked. Access is the server's, re-run with the viewer's token.
import type { NodeClassView } from '$lib/node-class-view';
import type { SavedView } from '$lib/table/savedView';
import { NO_CRITERIA, type TableCriteria } from '$lib/nodes-tab-client';
import { NODE_TYPES, isHiddenNodeType } from '$lib/node-types';
import { readStoredSortProperty, readStoredWhere } from '$lib/search/stored-property-query';

export const SEARCH_MAX = 200;
export const TAG_MAX = 100;
export const FILTER_MAX = 20;
/** How long the Nodes tab's search box waits after the last keystroke before it reads. */
export const SEARCH_DEBOUNCE_MS = 300;
/** The longest node-type id the door allow-lists. */
const TYPE_ID_MAX = 40;

const CHANGED: readonly TableCriteria['changed'][] = ['', '24h', '7d', '30d'];
const SCOPES: readonly TableCriteria['scope'][] = ['', 'comments', 'all'];
const SORTS: readonly TableCriteria['sort'][] = ['', 'loc', 'updated', 'relevance'];
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** The types the tab lists (hidden ones are not offered: see isHiddenNodeType). One source for the buttons and the door. */
export const FILTERABLE_NODE_TYPES: readonly string[] = NODE_TYPES.filter((n) => !isHiddenNodeType(n));

/** portal#2838: the longest object type the door takes. objectType is free-form (hrn:node:hadronmemory.com:specs:cor:dmo:020:05), so only a cap and no control characters. */
export const OBJECT_TYPE_MAX = 100;
/** A control character in a name the reader typed. */
export const hasControlCharacter = (v: string): boolean => CONTROL.test(v);

/** An object type the nodes/page door answers with a 400. The box, the stored views and the door share this one rule. */
export const isRefusedObjectType = (v: string): boolean => v.length > OBJECT_TYPE_MAX || hasControlCharacter(v);

/** portal#2702: a tag the nodes/page door answers with a 400 (control character, or longer than TAG_MAX). The box and the door share this one rule. */
export const isRefusedTag = (tag: string): boolean => tag.length > TAG_MAX || hasControlCharacter(tag);

/**
 * The list key scopes the stored views: the viewer AND the memory, so two people on one browser never share.
 * portal#2695: the Instructions list is another list from the Knowledge one, so it has its own key; the Knowledge key is
 * the one it always was, so existing views stay.
 */
export const nodesListKey = (viewerId: string, memoryId: string, view: NodeClassView = 'knowledge'): string =>
  `nodes-tab:${encodeURIComponent(viewerId)}:${encodeURIComponent(memoryId)}${view === 'instructions' ? ':instructions' : ''}`;

type Server = Pick<SavedView, 'sorting' | 'columnFilters'>;

/** Criteria as the two server-owned slices a SavedView already has. */
export function criteriaToServerView(c: TableCriteria): Server {
  const columnFilters: Server['columnFilters'] = [];
  if (c.q !== '') columnFilters.push({ id: 'q', value: c.q });
  if (c.q !== '' && c.regex) columnFilters.push({ id: 'regex', value: true });
  if (c.types.length) columnFilters.push({ id: 'types', value: [...c.types] });
  if (c.tags.length) columnFilters.push({ id: 'tags', value: [...c.tags] });
  if (c.changed !== '') columnFilters.push({ id: 'changed', value: c.changed });
  if (c.mine) columnFilters.push({ id: 'mine', value: true });
  if (c.scope !== '') columnFilters.push({ id: 'scope', value: c.scope });
  if (c.objectType !== '') columnFilters.push({ id: 'objectType', value: c.objectType });
  // portal#2839: stored as objects, re-checked on the way back in like everything else here.
  if (c.where !== '') columnFilters.push({ id: 'where', value: JSON.parse(c.where) });
  if (c.sortProperty) columnFilters.push({ id: 'sortProperty', value: c.sortProperty });
  return { sorting: c.sort ? [{ id: c.sort, desc: false }] : [], columnFilters };
}

const strings = (v: unknown, max: number, count: number, refuse: (s: string) => boolean): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== '' && x.length <= max && !refuse(x)))].slice(0, count)
    : [];

/** Criteria back from a stored view; anything outside the allow-list is dropped, never passed on. */
export const viewToCriteria = (view: SavedView, allowedTypes: readonly string[]): TableCriteria =>
  readViewCriteria(view, allowedTypes).criteria;

/**
 * The same, and whether a stored property filter or sort could not be used (portal#2839): the reader
 * is told about those two, because losing one silently changes which rows they believe they see.
 */
export function readViewCriteria(view: SavedView, allowedTypes: readonly string[]): { criteria: TableCriteria; dropped: boolean; invalid: { where: boolean; sortProperty: boolean } } {
  // A stored record is untrusted JSON: a non-array slice or a null entry is "absent", never a throw.
  const filters = Array.isArray(view?.columnFilters) ? view.columnFilters : [];
  const get = (id: string) => filters.find((f) => typeof f === 'object' && f !== null && f.id === id)?.value;
  const q = get('q');
  const changed = get('changed');
  const objectType = get('objectType');
  const first: unknown = Array.isArray(view?.sorting) ? view.sorting[0] : undefined;
  const sortId = typeof first === 'object' && first !== null ? (first as { id?: unknown }).id : undefined;
  const where = readStoredWhere(get('where'));
  const sortProperty = readStoredSortProperty(get('sortProperty'));
  const out: TableCriteria = {
    ...NO_CRITERIA,
    q: typeof q === 'string' ? q.slice(0, SEARCH_MAX).trim() : '',
    regex: false,
    types: strings(get('types'), TYPE_ID_MAX, FILTER_MAX, (s) => !allowedTypes.includes(s)),
    tags: strings(get('tags'), TAG_MAX, FILTER_MAX, hasControlCharacter),
    changed: CHANGED.includes(changed as TableCriteria['changed']) ? (changed as TableCriteria['changed']) : '',
    mine: get('mine') === true,
    scope: SCOPES.includes(get('scope') as TableCriteria['scope']) ? (get('scope') as TableCriteria['scope']) : '',
    sort: SORTS.includes(sortId as TableCriteria['sort']) ? (sortId as TableCriteria['sort']) : '',
    objectType: typeof objectType === 'string' && !isRefusedObjectType(objectType.trim()) ? objectType.trim() : '',
    where: where.value ? JSON.stringify(where.value) : '',
    sortProperty: sortProperty.value,
  };
  // A pattern only means something with a q, as setCriteria holds it live.
  out.regex = out.q !== '' && get('regex') === true;
  // Relevance only means something for words: setCriteria clears it for a pattern as well.
  if (out.sort === 'relevance' && (out.q === '' || out.regex)) out.sort = '';
  if (out.sortProperty) out.sort = '';
  return { criteria: out, dropped: where.dropped || sortProperty.dropped, invalid: { where: where.dropped, sortProperty: sortProperty.dropped } };
}
