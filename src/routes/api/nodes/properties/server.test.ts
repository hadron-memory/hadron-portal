/**
 * portal#2838 — /api/nodes/properties: the node list's property columns for a
 * set of node ids, through `nodeBatch` (cap 200). Only `properties`, which is
 * plaintext at rest (hrn:node:hadronmemory.com:specs:cor:dmo:020:05), never `data`, which is ciphertext on an
 * encrypted memory (hrn:node:hadronmemory.com:specs:cor:sec:040:05).
 */
import { parse, visit, type SelectionSetNode } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

import { NODE_PROPERTIES_QUERY } from '$lib/server/queries';
import { POST } from './+server';

beforeEach(() => {
  mockRequest.mockReset();
});

function ev(body: unknown, token: string | null = 'tok') {
  return { request: { json: async () => body }, locals: { token } } as unknown as Parameters<typeof POST>[0];
}

describe('/api/nodes/properties (#2838)', () => {
  it('401s without a token', async () => {
    expect((await POST(ev({ refs: ['a'] }, null))).status).toBe(401);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('400s on a missing, non-string, empty or oversized refs list without calling the server', async () => {
    for (const body of [{}, { refs: 'a' }, { refs: [1] }, { refs: [''] }, { refs: [] }, { refs: Array.from({ length: 201 }, (_, i) => `n${i}`) }]) {
      expect((await POST(ev(body))).status).toBe(400);
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('asks nodeBatch for the refs and returns each node\'s properties, passing unavailable and omitted through', async () => {
    mockRequest.mockResolvedValue({
      nodeBatch: { nodes: [{ id: 'a', properties: { stage: 'seed', fundingUsd: 5 } }, { id: 'c', properties: null }], unavailable: ['b'], omitted: ['d'], truncated: false },
    });
    const res = await POST(ev({ refs: ['a', 'b', 'c', 'd'] }));
    expect(mockRequest).toHaveBeenCalledWith(NODE_PROPERTIES_QUERY, { refs: ['a', 'b', 'c', 'd'] });
    expect(await res.json()).toEqual({
      rows: [{ id: 'a', properties: { stage: 'seed', fundingUsd: 5 } }, { id: 'c', properties: null }],
      unavailable: ['b'],
      omitted: ['d'],
    });
  });

  it('refuses a properties value that is not a JSON object: it reads as none, never as columns', async () => {
    mockRequest.mockResolvedValue({
      nodeBatch: { nodes: [{ id: 'a', properties: [1, 2] }, { id: 'b', properties: 'x' }, { id: 'c', properties: 3 }], unavailable: [], omitted: [], truncated: false },
    });
    const { rows } = await (await POST(ev({ refs: ['a', 'b', 'c'] }))).json();
    expect(rows).toEqual([{ id: 'a', properties: null }, { id: 'b', properties: null }, { id: 'c', properties: null }]);
  });

  it('500s with a generic message when the server read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Once, not the persistent form: a persistent rejection leaves a floating tracked promise.
    mockRequest.mockRejectedValueOnce(new Error('Cannot query field "x" on type "Node"'));
    const res = await POST(ev({ refs: ['a'] }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('Cannot query field');
  });

  it('selects exactly id and properties on each node: never data, never content', () => {
    let nodeFields: string[] | null = null;
    visit(parse(NODE_PROPERTIES_QUERY), {
      Field(f) {
        if (f.name.value === 'nodes' && f.selectionSet) {
          nodeFields = (f.selectionSet as SelectionSetNode).selections.map((s) => (s.kind === 'Field' ? s.name.value : s.kind));
        }
      },
    });
    expect(nodeFields).toEqual(['id', 'properties']);
  });
});

// Acceptance 1: with no property column on, the list payload is what it was. The
// lists' own reads never select `properties`; only this endpoint does, and only
// while a column is on (pinned in NodeList.property-columns.client.test.ts).
import * as Q from '$lib/server/queries';
describe('the node list reads stay lean (#2838 acceptance 1, #518)', () => {
  const selects = (doc: string, name: string) => {
    let hit = false;
    visit(parse(doc), { Field(f) { if (f.name.value === name) hit = true; } });
    return hit;
  };
  for (const name of ['NODE_FIELDS', 'NODE_FIND_QUERY', 'MEMORY_NODES_QUERY', 'NODES_PAGE_QUERY', 'NODES_SEARCH_PAGE_QUERY'] as const) {
    it(`${name} does not select properties`, () => {
      const doc = (Q as Record<string, string>)[name];
      expect(doc, name).toBeTypeOf('string');
      expect(selects(doc, 'properties')).toBe(false);
    });
  }
});
