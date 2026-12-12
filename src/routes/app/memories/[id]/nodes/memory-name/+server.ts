import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { MEMORY_NAME_QUERY } from '$lib/server/queries';
import type { RequestHandler } from './$types';

// The existing memory-record read gate decides whether this viewer can see a
// name. A null record or failed read is deliberately the same fallback.
const headers = { 'cache-control': 'no-store' };
export const GET: RequestHandler = async ({ url, locals }) => {
  if (!locals.token) return json({ name: null }, { status: 401, headers });
  const refs = url.searchParams.getAll('ref');
  if (refs.length !== 1 || !refs[0] || refs[0].length > 512) return json({ name: null }, { status: 400, headers });
  try {
    const { memory } = await gqlClient(locals.token).request<{ memory: { name: string | null } | null }>(MEMORY_NAME_QUERY, { ref: refs[0] });
    return json({ name: typeof memory?.name === 'string' ? memory.name : null }, { headers });
  } catch {
    return json({ name: null }, { headers });
  }
};
