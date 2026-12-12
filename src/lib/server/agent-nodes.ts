import type { GraphQLClient } from 'graphql-request';
import { AGENT_NODES_QUERY, AGENT_NODES_SCOPE_QUERY, AGENT_SYSTEM_NODES_QUERY, AGENT_SYSTEM_NODE_BODY_QUERY } from '$lib/server/queries';
import { drainFindNodes } from '$lib/server/paginate';
import type { Memory, MemoryNode } from '$lib/types';

/**
 * portal#3064: the Agent page's node reads, made when a tab that shows them opens (never in the loader).
 *
 * Nodes tab: a slim `findNodes` selection (`AGENT_NODES_QUERY`), one memory at a time in `loc` order. Ties on `loc` are
 * possible across memories and not inside one, so a page that spans memories could repeat or skip a row; reading each
 * memory on its own is the same rule `drainFindNodes` follows. The position is an opaque cursor, `<memory index>.<offset>`.
 *
 * Chatbot Control: the system memory only, as a slim list (`AGENT_SYSTEM_NODES_QUERY`); the `data` of an opened
 * conversation and the `content` of an opened partial are read one node at a time (`readSystemNodeBody`).
 */

/** Rows per request; the contract's bound. The server may clamp it lower, so every advance uses what came back. */
export const AGENT_NODES_PAGE = 1000;

type Scope = { systemMemoryId: string | null; memories: Memory[]; memoryIds: string[] };
type Row = MemoryNode;
// The agent's memory item, as the loader attached it (null for a memory that is not one of its items).
const withMemory = (byId: Map<string, Memory>, n: MemoryNode): Row => ({ ...n, memory: (byId.get(n.memoryId) ?? null) as Row['memory'] });
type Page = { hits?: Array<{ node: MemoryNode }>; total?: number | null };

export async function readAgentNodeScope(client: GraphQLClient, agentRef: string): Promise<Scope | null> {
  const r = await client.request<{ agent: { systemMemoryId?: string | null; memoryItems?: Array<{ memory: Memory }> | null } | null }>(
    AGENT_NODES_SCOPE_QUERY,
    { ref: agentRef },
  );
  if (!r.agent) return null;
  const memories = (r.agent.memoryItems ?? []).map((m) => m.memory);
  const systemMemoryId = r.agent.systemMemoryId ?? null;
  const memoryIds = memories.map((m) => m.id);
  // The system memory is browsed with the rest even when it is not one of the agent's memory items.
  if (systemMemoryId && !memoryIds.includes(systemMemoryId)) memoryIds.push(systemMemoryId);
  return { systemMemoryId, memories, memoryIds };
}

export function parseCursor(raw: string | null): { index: number; offset: number } | null {
  if (raw === null) return { index: 0, offset: 0 };
  const m = /^(\d{1,6})\.(\d{1,9})$/.exec(raw);
  return m ? { index: Number(m[1]), offset: Number(m[2]) } : null;
}

export type NodesPage = { nodes: Row[]; nextCursor: string | null; total?: number | null };

export async function readNodesPage(
  client: GraphQLClient,
  scope: Scope,
  cursor: { index: number; offset: number },
  limit: number,
): Promise<NodesPage> {
  const { memoryIds, memories } = scope;
  const byId = new Map(memories.map((m) => [m.id, m]));
  const totals = new Map<number, number | null>();
  const nodes: Row[] = [];
  let { index, offset } = cursor;
  const read = (i: number, want: number, at: number) =>
    client.request<{ findNodes?: Page }>(AGENT_NODES_QUERY, { memoryIds: [memoryIds[i]], limit: want, offset: at });
  const reached = (i: number, at: number) => {
    const t = totals.get(i);
    return t != null && at >= t;
  };

  while (index < memoryIds.length && nodes.length < limit) {
    if (reached(index, offset)) { index++; offset = 0; continue; }
    const page = (await read(index, limit - nodes.length, offset)).findNodes;
    totals.set(index, page?.total ?? null);
    const hits = page?.hits ?? [];
    if (hits.length === 0) { index++; offset = 0; continue; }
    for (const h of hits) nodes.push(withMemory(byId, h.node));
    // Advance by what the server RETURNED, not what was asked for: a clamped page would otherwise skip rows.
    offset += hits.length;
  }
  while (index < memoryIds.length && reached(index, offset)) { index++; offset = 0; }

  const nextCursor = index < memoryIds.length ? `${index}.${offset}` : null;
  const out: NodesPage = { nodes, nextCursor };
  if (cursor.index === 0 && cursor.offset === 0) out.total = await firstPageTotal(read, memoryIds.length, totals, index, nodes.length, nextCursor);
  return out;
}

// The count the view quotes ("Showing N of M"). Only an exact one is given: when the server reports no total for a
// memory it is null, and the view then says nothing about a total rather than quoting a guess. Memories the page
// never reached are counted with a one-row read, and only while every total so far is known.
async function firstPageTotal(
  read: (i: number, want: number, at: number) => Promise<{ findNodes?: Page }>,
  memoryCount: number,
  totals: Map<number, number | null>,
  stoppedAt: number,
  loaded: number,
  nextCursor: string | null,
): Promise<number | null> {
  if (nextCursor === null) return loaded;
  let sum = 0;
  for (let i = 0; i < memoryCount; i++) {
    let t = totals.get(i);
    if (t === undefined && i >= stoppedAt) {
      if ([...totals.values()].some((v) => v == null)) return null;
      t = (await read(i, 1, 0)).findNodes?.total ?? null;
      totals.set(i, t);
    }
    if (t == null) return null;
    sum += t;
  }
  return sum;
}

/**
 * Chatbot Control's list: the system memory only, slim, drained (a system memory is small and bounded).
 *
 * Two reads (#3071), as the conversation editor makes (#874): `findNodes` leaves `system` nodes out of a read that
 * names no type (hrn:node:hadronmemory.com:specs:cor:api:090:02), and conversations, stages and partials are `system`
 * nodes; directly authored ones can be of other types. Either read failing fails the list.
 */
export async function readSystemNodes(client: GraphQLClient, scope: Scope): Promise<NodesPage> {
  if (!scope.systemMemoryId) return { nodes: [], nextCursor: null };
  const memoryMap = new Map(scope.memories.map((m) => [m.id, m]));
  const memoryIds = [scope.systemMemoryId];
  const [defaultNodes, systemNodes] = await Promise.all([
    drainFindNodes<{ node: MemoryNode }>(client, AGENT_SYSTEM_NODES_QUERY, { memoryIds }),
    drainFindNodes<{ node: MemoryNode }>(client, AGENT_SYSTEM_NODES_QUERY, { memoryIds, nodeType: 'system' }),
  ]);
  const byNodeId = new Map([...defaultNodes.findNodes.hits, ...systemNodes.findNodes.hits].map((h) => [h.node.id, h.node]));
  const nodes = [...byNodeId.values()]
    .filter((n) => n.memoryId === scope.systemMemoryId)
    .map((n) => withMemory(memoryMap, n));
  return { nodes, nextCursor: null };
}

export type SystemNodeBody = { id: string; loc: string; data: unknown; content: string | null };

/**
 * The `data` and `content` of one node of the agent's system memory. Null when there is no system memory, no such node,
 * or the node is of another memory: this route never becomes a general node reader.
 */
export async function readSystemNodeBody(client: GraphQLClient, scope: Scope, loc: string): Promise<SystemNodeBody | null> {
  if (!scope.systemMemoryId) return null;
  const r = await client.request<{ node: { id: string; memoryId: string; loc: string; data?: unknown; content?: string | null } | null }>(
    AGENT_SYSTEM_NODE_BODY_QUERY,
    { ref: loc, memoryRef: scope.systemMemoryId },
  );
  const n = r.node;
  if (!n || n.memoryId !== scope.systemMemoryId) return null;
  return { id: n.id, loc: n.loc, data: n.data ?? null, content: n.content ?? null };
}
