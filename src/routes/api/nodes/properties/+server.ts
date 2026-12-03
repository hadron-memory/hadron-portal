import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { NODE_PROPERTIES_QUERY } from '$lib/server/queries';
import { COLUMN_BATCH } from '$lib/node-columns';
import type { NodePropertiesRow } from '$lib/node-properties';
import { readJsonObject } from '$lib/server/json-object-body';
import type { RequestHandler } from './$types';

// portal#2838: the node list's property columns for a batch of node ids.
// Browser → this endpoint → hadron-server's `nodeBatch`, the same shape as
// /api/nodes/columns (#1174). The caller pages its ids in batches of at most
// COLUMN_BATCH, the server's own cap, and asks only while a property column is on.

type BatchResp = {
  nodeBatch: { nodes: Array<{ id: string; properties: unknown }>; unavailable: string[]; omitted: string[]; truncated: boolean };
};

// `properties` is a JSON object by contract. Anything else is refused here and
// reads as "no properties", never as values to spread into columns.
const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized' }, { status: 401 });

  const read = await readJsonObject(request);
  if ('refusal' in read) return read.refusal;
  const { refs } = read.body;
  if (
    !Array.isArray(refs) ||
    refs.length === 0 ||
    refs.length > COLUMN_BATCH ||
    !refs.every((r) => typeof r === 'string' && r !== '')
  ) {
    return json({ error: `refs must be 1 to ${COLUMN_BATCH} node ids` }, { status: 400 });
  }

  try {
    const { nodeBatch } = await gqlClient(locals.token).request<BatchResp>(NODE_PROPERTIES_QUERY, { refs });
    const rows: NodePropertiesRow[] = (nodeBatch?.nodes ?? []).map((n) => ({ id: n.id, properties: asRecord(n.properties) }));
    return json({ rows, unavailable: nodeBatch?.unavailable ?? [], omitted: nodeBatch?.omitted ?? [] });
  } catch (e: unknown) {
    // Detail stays in the server log; the client gets a generic message (the /api/nodes/columns rule).
    console.error('[/api/nodes/properties] failed:', e);
    return json({ error: 'Could not load the property columns' }, { status: 500 });
  }
};
