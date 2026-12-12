// portal#1700: the Nodes tab's client half of its two paging doors (see
// src/routes/app/memories/[id]/nodes/{children,page}/+server.ts). Never
// rejects: null means the page could not be read (a rejected fetch, a non-OK
// status, a `{ failed: true }` answer or a payload that is not a page), and the
// caller keeps what it already shows and offers the same read again.
import type { PropertySort } from '$lib/search/property-sort';
import type { MemoryNode } from '$lib/types';
import { CLASS_VIEW_PARAM, type NodeClassView } from '$lib/node-class-view';

/** portal#2695: Knowledge is what a read without the param already is, so only Instructions is spelled out. */
const viewQuery = (view: NodeClassView) => (view === 'instructions' ? `&${CLASS_VIEW_PARAM}=instructions` : '');

export type NodesPage = { rows: MemoryNode[]; hasMore: boolean; encryptedLeftOut?: boolean };

/** The server refused the reader's own pattern (regex mode): the reader's to fix, not a retry. */
export type InvalidPattern = 'invalid';
/** portal#2839: the server refused the property filter or sort as asked. Not a retry either. */
export type RefusedQuery = 'refused';

async function readPage(url: string, signal?: AbortSignal): Promise<NodesPage | InvalidPattern | RefusedQuery | null> {
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store', signal });
    if (!response.ok) return null;
    const body = (await response.json()) as { rows?: unknown; hasMore?: unknown; invalid?: unknown; refused?: unknown; encryptedLeftOut?: unknown } | null;
    if (body && body.invalid === true) return 'invalid';
    if (body && body.refused === true) return 'refused';
    if (!body || !Array.isArray(body.rows) || typeof body.hasMore !== 'boolean') return null;
    const valid = body.rows.every(
      (r) => !!r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'string' && typeof (r as { loc?: unknown }).loc === 'string',
    );
    return valid ? { rows: body.rows as MemoryNode[], hasMore: body.hasMore, ...(body.encryptedLeftOut === true ? { encryptedLeftOut: true } : {}) } : null;
  } catch {
    return null;
  }
}

/** portal#2685: one page of a folder's branches. A row without a node of its own has `hasNode: false`. */
export type TreeRow = MemoryNode & { hasNode: boolean; sourceMemoryName?: string | null };
/**
 * portal#2924: a segment folded into the row of the node that shadows it (the nearest memory's node wins,
 * hrn:node:hadronmemory.com:specs:cor:dmo:050:14): the shadowed `memoryId`'s segment at `loc`, `into` the row of the memory whose node won.
 * That row's folder lists the shadowed memory's children too. A page names it even when the winner's row was on an
 * earlier page. Data for the folder, never shown. Shared by the server read and the client.
 */
export type TreeShadow = { loc: string; memoryId: string; into: string };
export type TreePage = { rows: TreeRow[]; hasMore: boolean; endCursor: string | null; shadows?: TreeShadow[] };

/** portal#3081: how a name lookup ended. Only `failed` is worth a retry; `unreadable` is a final answer. */
export type TreeMemoryName = { kind: 'name'; name: string } | { kind: 'unreadable' } | { kind: 'failed' };
/** The wait before the single retry of a failed lookup. */
export const MEMORY_NAME_RETRY_MS = 1500;

/**
 * Read a node-less branch's source name through the server's memory-record gate.
 * A 200 with no name, a 401 and a 400 are `unreadable` (final). A 5xx, a network error and a body that is
 * not the contract's are `failed`.
 */
export async function readTreeMemoryName(memoryRef: string, sourceRef: string, signal?: AbortSignal): Promise<TreeMemoryName> {
  try {
    const response = await fetch(`/app/memories/${encodeURIComponent(memoryRef)}/nodes/memory-name?ref=${encodeURIComponent(sourceRef)}`, {
      headers: { accept: 'application/json' }, cache: 'no-store', signal,
    });
    if (response.status >= 500) return { kind: 'failed' };
    if (!response.ok) return { kind: 'unreadable' };
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('name' in body)) return { kind: 'failed' };
    return typeof body.name === 'string' ? { kind: 'name', name: body.name } : body.name === null ? { kind: 'unreadable' } : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

export const readTreePage = async (
  memoryRef: string,
  parentLoc: string,
  cursor: { after: string | null },
  signal?: AbortSignal,
  view: NodeClassView = 'knowledge',
): Promise<TreePage | null> => {
  const after = cursor.after === null ? '' : `&after=${encodeURIComponent(cursor.after)}`;
  try {
    const response = await fetch(
      `/app/memories/${encodeURIComponent(memoryRef)}/nodes/children?parent=${encodeURIComponent(parentLoc)}${after}${viewQuery(view)}`,
      { headers: { accept: 'application/json' }, cache: 'no-store', signal },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<TreePage> | null;
    if (!body || !Array.isArray(body.rows) || typeof body.hasMore !== 'boolean') return null;
    if (body.endCursor !== null && typeof body.endCursor !== 'string') return null;
    if (body.hasMore && body.endCursor === null) return null;
    const valid = body.rows.every(
      (r) => !!r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'string' && typeof (r as { loc?: unknown }).loc === 'string' && typeof (r as { hasNode?: unknown }).hasNode === 'boolean',
    );
    return valid ? (body as TreePage) : null;
  } catch {
    return null;
  }
};

/** What the reader asked the Nodes tab to narrow by; empty means the plain paged list. */
export interface TableCriteria {
  q: string;
  /** q is a pattern (server mode regex). Only ever true with a q. */
  regex: boolean;
  types: string[];
  tags: string[];
  /** '' = any time. */
  changed: '' | '24h' | '7d' | '30d';
  /** The signed-in user's own nodes; the server reads the user from the token. */
  mine: boolean;
  /** '' = content only (the default); the server reads comments through contentScope. */
  scope: '' | 'comments' | 'all';
  /** '' = the default order. */
  sort: '' | 'loc' | 'updated' | 'relevance';
  /** portal#2838: the collection (Node.objectType) to list; '' = any. */
  objectType: string;
  /** portal#2839: the property filter as canonical JSON text; '' = none. */
  where: string;
  /** portal#2839: the sort by a property; null = none. Never with `sort`. */
  sortProperty: PropertySort | null;
}

export const NO_CRITERIA: TableCriteria = { q: '', regex: false, types: [], tags: [], changed: '', mine: false, scope: '', sort: '', objectType: '', where: '', sortProperty: null };

export const hasCriteria = (c: TableCriteria): boolean =>
  c.q !== '' || c.types.length > 0 || c.tags.length > 0 || c.changed !== '' || c.mine || c.scope !== '' || c.sort !== '' || c.objectType !== '' || c.where !== '' || c.sortProperty !== null;

export function tableQuery(c: TableCriteria): string {
  const p = new URLSearchParams();
  if (c.q) p.set('q', c.q);
  if (c.q && c.regex) p.set('mode', 'regex');
  for (const t of c.types) p.append('type', t);
  for (const t of c.tags) p.append('tag', t);
  if (c.changed) p.set('changed', c.changed);
  if (c.mine) p.set('mine', '1');
  if (c.scope) p.set('scope', c.scope);
  if (c.sort) p.set('sort', c.sort);
  if (c.objectType) p.set('objectType', c.objectType);
  if (c.where) p.set('where', c.where);
  if (c.sortProperty) p.set('sortProperty', JSON.stringify(c.sortProperty));
  const s = p.toString();
  return s ? `&${s}` : '';
}

export const readTablePage = (memoryRef: string, offset: number, signal?: AbortSignal, criteria: TableCriteria = NO_CRITERIA, view: NodeClassView = 'knowledge') =>
  readPage(`/app/memories/${encodeURIComponent(memoryRef)}/nodes/page?offset=${offset}${tableQuery(criteria)}${viewQuery(view)}`, signal);

/** Append `incoming` to `rows`, dropping any id already shown (offset paging can repeat rows). */
export function appendUnique<T extends { id: string }>(rows: T[], incoming: T[]): T[] {
  const seen = new Set(rows.map((r) => r.id));
  const out = rows.slice();
  for (const r of incoming) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}
