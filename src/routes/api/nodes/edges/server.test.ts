/**
 * portal#2909: the Edges editor's re-read of one node's outgoing edges, used after a save that failed. A failed read
 * must never look like a node with no edges.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_OUTGOING_EDGES_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

// Braces: a returned vi.fn would be run by vitest as the teardown hook.
beforeEach(() => {
  mockRequest.mockReset();
});

async function get(qs: string, token: string | null = 'tok') {
  const { GET } = await import('./+server');
  return GET({ url: new URL(`http://localhost/api/nodes/edges${qs}`), locals: { token } } as never);
}

describe('GET /api/nodes/edges', () => {
  it('returns the outgoing edges as the server holds them, uncached', async () => {
    const edges = [{ id: 'e1', name: null, loc: 'a:e1', isRunnable: false, target: null }];
    mockRequest.mockResolvedValue({ node: { id: 'n1', outgoingEdges: edges } });
    const res = await get('?nodeId=n1');
    expect(await res.json()).toEqual({ edges });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mockRequest.mock.calls[0]).toEqual([NODE_OUTGOING_EDGES_QUERY, { ref: 'n1' }]);
  });

  it('no such node is a 404, not an empty list', async () => {
    mockRequest.mockResolvedValue({ node: null });
    const res = await get('?nodeId=n1');
    expect(res.status).toBe(404);
    expect(await res.json()).not.toHaveProperty('edges');
  });

  it('a failed read is a 502, not an empty list', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequest.mockRejectedValue(new Error('boom'));
    const res = await get('?nodeId=n1');
    expect(res.status).toBe(502);
    expect(await res.json()).not.toHaveProperty('edges');
  });

  it('refuses without a session and without a node id, before any read', async () => {
    expect((await get('?nodeId=n1', null)).status).toBe(401);
    expect((await get('')).status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // The page lists an edge by these fields, and its own node read is raw, as this one is.
  it('selects what the page lists an edge by', () => {
    expect(NODE_OUTGOING_EDGES_QUERY).toMatch(/node\(ref: \$ref, raw: true\)/);
    expect(NODE_OUTGOING_EDGES_QUERY).toMatch(/outgoingEdges\s*\{\s*id\s+name\s+loc\s+isRunnable\s+target\s*\{\s*id loc name description tags memory \{ id urn \}/);
  });
});
