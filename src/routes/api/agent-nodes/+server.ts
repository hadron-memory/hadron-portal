import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { AGENT_NODES_PAGE, parseCursor, readAgentNodeScope, readNodesPage, readSystemNodeBody, readSystemNodes } from '$lib/server/agent-nodes';
import type { RequestHandler } from './$types';

// portal#3064: the Agent page's Nodes tab and Chatbot Control read through here when the tab is first opened, so the
// page load reads no nodes at all.
//
//   GET ?agent=<ref>&scope=nodes[&cursor=<i.o>][&limit=<n>]   a page of slim nodes, one memory at a time
//   GET ?agent=<ref>&scope=system                              the system memory's nodes, slim (no body field)
//   GET ?agent=<ref>&scope=node&loc=<loc>                      { node: { id, loc, data, content } } of one system-memory node
//
//   200 { nodes, nextCursor, total? }  nextCursor is null at the end; `total` is on the first page only, and only exact
//   401 / 400 / 404 { error }          no session, a malformed request, an agent the caller cannot read
//   502 { error }                      the read failed. Never an empty list.
//
// Every read is made with the signed-in caller's own token, so the memory gate is the caller's (hrn:node:hadronmemory.com:specs:cor:acl:010:01).
export const GET: RequestHandler = async ({ url, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized' }, { status: 401 });
  const agent = url.searchParams.get('agent')?.trim();
  if (!agent) return json({ error: 'agent is required' }, { status: 400 });
  const scopeParam = url.searchParams.get('scope') ?? 'nodes';
  if (scopeParam !== 'nodes' && scopeParam !== 'system' && scopeParam !== 'node') return json({ error: 'scope must be nodes, system or node' }, { status: 400 });
  const loc = url.searchParams.get('loc')?.trim();
  if (scopeParam === 'node' && !loc) return json({ error: 'loc is required' }, { status: 400 });
  const cursor = parseCursor(url.searchParams.get('cursor'));
  if (!cursor) return json({ error: 'cursor is malformed' }, { status: 400 });
  const rawLimit = Number(url.searchParams.get('limit') ?? AGENT_NODES_PAGE);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, AGENT_NODES_PAGE) : AGENT_NODES_PAGE;

  try {
    const client = gqlClient(locals.token);
    const scope = await readAgentNodeScope(client, agent);
    if (!scope) return json({ error: 'Agent not found' }, { status: 404 });
    if (scopeParam === 'node') {
      const node = await readSystemNodeBody(client, scope, loc!);
      if (!node) return json({ error: 'Node not found' }, { status: 404 });
      return json({ node }, { headers: { 'cache-control': 'no-store' } });
    }
    const page = scopeParam === 'system' ? await readSystemNodes(client, scope) : await readNodesPage(client, scope, cursor, limit);
    return json(page, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.warn('[agent-nodes] read failed:', err);
    return json({ error: 'Could not read the nodes' }, { status: 502 });
  }
};
