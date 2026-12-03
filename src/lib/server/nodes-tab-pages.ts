import type { gqlClient } from '$lib/server/api';
import { MEMORY_SCOPE_QUERY, NODES_PAGE_QUERY, NODES_SEARCH_PAGE_QUERY } from '$lib/server/queries';
import { CHILDREN_PAGE_SIZE, readSegmentsPage, type TreeRow } from '$lib/server/node-children';
import { FILTERABLE_NODE_TYPES, isRefusedObjectType, isRefusedTag } from '$lib/nodes-tab-views';
import { parseDoorSortParam, parseDoorWhereParam, type Where } from '$lib/search/door-query';
import type { PropertySort } from '$lib/search/property-sort';
import type { MemoryNode } from '$lib/types';
import { classViewNodeTypes, parseClassView, type NodeClassView } from '$lib/node-class-view';

/**
 * portal#1700: the two bounded reads behind the restored Nodes tab. Neither
 * touches `memoryNodes`/`memoryEdges` (the server flag still empties them) and
 * neither drains: one page per call.
 *
 * `findNodes` has no `hasMore` and a null `total` on these filters, so a page
 * is asked as N+1 and the extra row is the only evidence of more. It is never
 * returned.
 */
export const TABLE_PAGE_SIZE = 50;
export const OFFSET_MAX = 2147483647;
/** A search longer than this is refused (400) before any read. */
export const SEARCH_MAX_LENGTH = 200;

export type NodesTabClient = ReturnType<typeof gqlClient>;

/** The viewer's own read of the route's memory ref; null for unreadable AND absent alike. */
export async function resolveMemoryId(client: NodesTabClient, ref: string): Promise<string | null> {
  const d = await client.request<{ memory: { id: string } | null }>(MEMORY_SCOPE_QUERY, { ref });
  return d.memory?.id ?? null;
}

/** A single digit-only `name` param within a GraphQL Int, else null (a client bug, never "page one"). */
export function parseIntParam(url: URL, name: string): number | null {
  const raw = url.searchParams.getAll(name);
  if (raw.length !== 1 || !/^\d+$/.test(raw[0])) return null;
  const n = Number(raw[0]);
  return n > OFFSET_MAX ? null : n;
}

export const parseOffset = (url: URL): number | null => parseIntParam(url, 'offset');

/** portal#2685: the segments cursor is opaque to us; only its absence, its single value and a size cap are checked. */
export const CURSOR_MAX = 2048;
/** The tree's `after` cursor: null = first page, undefined = a request the client never sends (400). */
export function parseCursor(url: URL): string | null | undefined {
  const raw = url.searchParams.getAll('after');
  if (raw.length === 0) return null;
  if (raw.length !== 1 || raw[0] === '' || raw[0].length > CURSOR_MAX) return undefined;
  return raw[0];
}

/** What the Nodes tab may filter and sort by: every value is an allow-list entry or a capped shape, never passed through. */
export const FILTER_LIST_MAX = 20;
/** The types the tab lists; defined once in nodes-tab-views, shared with the buttons. */
export { FILTERABLE_NODE_TYPES };
export const CHANGED_WINDOWS = { '24h': 1, '7d': 7, '30d': 30 } as const;
/** portal#2706: which kinds of node a read returns. Absent (or 'content') is the default, content only; never passed through. */
export const SCOPES = { comments: 'COMMENTS', all: 'ALL' } as const;
export const SORTS = { loc: 'loc', updated: 'updatedAt', relevance: 'relevance' } as const;

export interface PageQuery {
  q?: string;
  /** portal#2706 PR 2: the query is a POSIX pattern (server mode regex). Only ever with a q. */
  regex?: true;
  nodeTypes?: string[];
  tags?: string[];
  sort?: (typeof SORTS)[keyof typeof SORTS];
  updatedAfter?: string;
  createdBy?: string;
  contentScope?: (typeof SCOPES)[keyof typeof SCOPES];
  /** portal#2838: the collection facet (findNodes filter.objectType). */
  objectType?: string;
  /** portal#2839: the property filter (findNodes filter.where), shape-checked and capped here. */
  where?: Where;
  /** portal#2839: the sort by a property (findNodes sortProperty). Never with `sort`. */
  sortProperty?: PropertySort;
}

/** The one value of a single-valued param: undefined = absent or blank, null = repeated. */
function one(url: URL, name: string): string | undefined | null {
  const raw = url.searchParams.getAll(name);
  if (raw.length === 0) return undefined;
  if (raw.length !== 1) return null;
  const v = raw[0].trim();
  return v === '' ? undefined : v;
}

/**
 * The optional search, filters and sort of one page. Returns undefined for the plain paged list
 * (nothing asked), a PageQuery for a narrowed one, or null for a request the client should never
 * send (answered 400 before any read): a repeated single param, an over-cap or unlisted value, or
 * `mine` with no signed-in viewer. `viewerId` is the TOKEN's user, never a client-supplied id.
 */
export function parsePageQuery(url: URL, viewerId: string | null, now = Date.now()): PageQuery | undefined | null {
  const out: PageQuery = {};
  const q = one(url, 'q');
  if (q === null) return null;
  if (q !== undefined) {
    if (q.length > SEARCH_MAX_LENGTH) return null;
    out.q = q;
  }
  // Only keyword (the default) and regex are asked from the browser; never vector or hybrid. A regex needs a pattern.
  const mode = one(url, 'mode');
  if (mode === null || (mode !== undefined && mode !== 'keyword' && mode !== 'regex')) return null;
  if (mode === 'regex') {
    if (out.q === undefined) return null;
    out.regex = true;
  }
  // portal#2695: the view. Instructions names the instruction class and nothing else (a type chip left over from
  // Knowledge cannot widen it); Knowledge, named or not, names no type of its own. A value naming neither is refused.
  const view = parseClassView(url.searchParams);
  if (view === undefined) return null;
  const types = [...new Set(url.searchParams.getAll('type').map((v) => v.trim()).filter((v) => v !== ''))];
  if (types.length > FILTER_LIST_MAX || !types.every((v) => FILTERABLE_NODE_TYPES.includes(v))) return null;
  if (view === 'instructions') out.nodeTypes = classViewNodeTypes(view)!;
  else if (types.length) out.nodeTypes = types;
  const tags = [...new Set(url.searchParams.getAll('tag').map((v) => v.trim()).filter((v) => v !== ''))];
  if (tags.length > FILTER_LIST_MAX || tags.some(isRefusedTag)) return null;
  if (tags.length) out.tags = tags;
  const sort = one(url, 'sort');
  if (sort === null || (sort !== undefined && !Object.hasOwn(SORTS, sort))) return null;
  if (sort !== undefined) out.sort = SORTS[sort as keyof typeof SORTS];
  const changed = one(url, 'changed');
  if (changed === null || (changed !== undefined && !Object.hasOwn(CHANGED_WINDOWS, changed))) return null;
  if (changed !== undefined) {
    out.updatedAfter = new Date(now - CHANGED_WINDOWS[changed as keyof typeof CHANGED_WINDOWS] * 86_400_000).toISOString();
  }
  const scope = one(url, 'scope');
  if (scope === null || (scope !== undefined && scope !== 'content' && !Object.hasOwn(SCOPES, scope))) return null;
  if (scope !== undefined && scope !== 'content') out.contentScope = SCOPES[scope as keyof typeof SCOPES];
  const objectType = one(url, 'objectType');
  if (objectType === null || (objectType !== undefined && isRefusedObjectType(objectType))) return null;
  if (objectType !== undefined) out.objectType = objectType;
  // portal#2839: two more named parameters, each parsed and capped here; the server stays the
  // authority on what the predicate means. Present but blank is not "none": the client never sends it.
  const where = url.searchParams.getAll('where');
  if (where.length > 1) return null;
  if (where.length === 1) {
    const parsed = parseDoorWhereParam(where[0]);
    if (parsed === 'invalid') return null;
    out.where = parsed;
  }
  const sortProperty = url.searchParams.getAll('sortProperty');
  if (sortProperty.length > 1) return null;
  if (sortProperty.length === 1) {
    const parsed = parseDoorSortParam(sortProperty[0]);
    // One order at a time: the server would let the property sort silently replace the other.
    if (parsed === 'invalid' || out.sort !== undefined) return null;
    out.sortProperty = parsed;
  }
  const mine = one(url, 'mine');
  if (mine === null || (mine !== undefined && mine !== '1')) return null;
  if (mine !== undefined) {
    if (!viewerId) return null;
    out.createdBy = viewerId;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A server refusal of the reader's own pattern (bad syntax): the server answers BAD_USER_INPUT. Anything else (a timeout, a transport failure) is retryable. */
export function isInvalidPatternError(e: unknown): boolean {
  const first = (e as { response?: { errors?: { extensions?: { code?: unknown } }[] } } | null)?.response?.errors?.[0];
  return first?.extensions?.code === 'BAD_USER_INPUT';
}

/** portal#2839: the server's refusal of a filter or sort it was asked: bad input, or a field a strict collection does not declare. */
export function isRefusedQueryError(e: unknown): boolean {
  const first = (e as { response?: { errors?: { extensions?: { code?: unknown } }[] } } | null)?.response?.errors?.[0];
  return first?.extensions?.code === 'BAD_USER_INPUT' || first?.extensions?.code === 'FIELD_NOT_DECLARED';
}

/** hrn:node:hadronmemory.com:specs:cor:sec:040:05: the findNodes `degraded` code for an encrypted memory a `data` filter or sort left out. */
const ENCRYPTED_DATA_LEFT_OUT = 'encrypted_data_left_out';

export type TablePageRow = Pick<MemoryNode, 'id' | 'urn' | 'loc' | 'name' | 'description' | 'nodeType' | 'tags' | 'seq' | 'isRunnable' | 'memoryId' | 'updatedAt' | 'memory'> & { comment?: unknown };

export async function readTablePage(
  client: NodesTabClient,
  memoryId: string,
  offset: number,
  query?: PageQuery,
): Promise<{ rows: TablePageRow[]; hasMore: boolean; encryptedLeftOut?: true }> {
  const d = await client.request<{ findNodes: { degraded?: string | null; hits: Array<{ node: TablePageRow & { commentSummary?: unknown; asComment?: unknown } }> } }>(
    query === undefined ? NODES_PAGE_QUERY : NODES_SEARCH_PAGE_QUERY,
    query === undefined
      ? { memoryId, limit: TABLE_PAGE_SIZE + 1, offset }
      : {
          memoryId,
          query: query.q ?? null,
          // keyword or regex only: never vector or hybrid from the browser
          mode: query.q === undefined ? null : query.regex ? 'regex' : 'keyword',
          sort: query.sort ?? null,
          createdBy: query.createdBy ?? null,
          updatedAfter: query.updatedAfter ?? null,
          nodeTypes: query.nodeTypes ?? null,
          tags: query.tags ?? null,
          contentScope: query.contentScope ?? null,
          // portal#2838: sent only when chosen, so every other narrowed read is the same request as before.
          ...(query.objectType !== undefined ? { objectType: query.objectType } : {}),
          ...(query.where !== undefined ? { where: query.where } : {}),
          ...(query.sortProperty !== undefined ? { sortProperty: query.sortProperty } : {}),
          limit: TABLE_PAGE_SIZE + 1,
          offset,
        },
  );
  // portal#2706: a comment hit keeps its feedback shape as `comment` (what NodeList renders); content has none.
  const rows = d.findNodes.hits.map(({ node: { commentSummary: _c, asComment, ...n } }) => (asComment ? { ...n, comment: asComment } : n) as TablePageRow);
  // `degraded` is a comma-separated set of codes: parse it, never compare the whole string.
  const leftOut = (d.findNodes.degraded ?? '').split(',').some((c) => c.trim() === ENCRYPTED_DATA_LEFT_OUT);
  return {
    rows: rows.slice(0, TABLE_PAGE_SIZE),
    hasMore: rows.length > TABLE_PAGE_SIZE,
    ...(leftOut ? { encryptedLeftOut: true as const } : {}),
  };
}

export async function readTreePage(
  client: NodesTabClient,
  memoryId: string,
  parentLoc: string,
  after: string | null,
  view: NodeClassView = 'knowledge',
): Promise<{ rows: TreeRow[]; hasMore: boolean; endCursor: string | null }> {
  return readSegmentsPage(client, memoryId, parentLoc, after, view);
}

export { CHILDREN_PAGE_SIZE };
