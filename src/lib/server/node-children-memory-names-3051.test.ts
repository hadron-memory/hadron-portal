import { expect, it, vi } from 'vitest';
import { readSegmentsPage } from './node-children';
import { NODE_LOCS_QUERY } from './queries';

it('takes a node-backed inherited memory name only from the gated Node.memory field', async () => {
  const request = vi.fn(async (_query: string, vars: Record<string, unknown>) => {
    if ('parentLoc' in vars) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [
      { segment: 'a', hasNode: true, memoryId: 'base' },
      { segment: 'b', hasNode: true, memoryId: 'hidden' },
    ] } };
    if ('locs' in vars) return { findNodes: { hits: [
      { node: { id: 'a', loc: 'a', name: 'A', memoryId: 'base', memory: { name: 'Atlas' }, commentSummary: null } },
      { node: { id: 'b', loc: 'b', name: 'B', memoryId: 'hidden', memory: null, commentSummary: null } },
    ] } };
    throw new Error('unexpected read');
  });
  const result = await readSegmentsPage({ request } as never, 'own', '', null);
  expect(result.rows.map((r) => r.sourceMemoryName)).toEqual(['Atlas', null]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(NODE_LOCS_QUERY).toMatch(/memory\s*\{\s*name\s*\}/);
});
