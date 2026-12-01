import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { NODE_OUTGOING_EDGES_QUERY } from '$lib/server/queries';
import type { NodeEdge } from '$lib/types';
import type { RequestHandler } from './$types';

// portal#2909: after a failed save the Edges editor reads this one node's outgoing edges again. A read of its own,
// not a reload of the page: a page load that fails during the same outage replaces the page, and the person's
// unsaved changes with it.
//
//   200 { edges }   what the node holds now
//   404 { error }   the server answered no node
//   502 { error }   the read failed. Neither error is ever an empty list.
export const GET: RequestHandler = async ({ url, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized' }, { status: 401 });
  const nodeId = url.searchParams.get('nodeId')?.trim();
  if (!nodeId) return json({ error: 'nodeId is required' }, { status: 400 });
  try {
    const d = await gqlClient(locals.token).request<{ node: { outgoingEdges: NodeEdge[] } | null }>(
      NODE_OUTGOING_EDGES_QUERY,
      { ref: nodeId },
    );
    if (!d.node) return json({ error: 'Node not found' }, { status: 404 });
    return json({ edges: d.node.outgoingEdges }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.warn('[node-edges] read failed:', err);
    return json({ error: 'Could not read the edges' }, { status: 502 });
  }
};
