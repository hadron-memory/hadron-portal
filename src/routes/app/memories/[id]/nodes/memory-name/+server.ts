import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { MEMORY_NAME_QUERY } from '$lib/server/queries';
import type { RequestHandler } from './$types';

// The existing memory-record read gate decides whether this viewer can see a
// name. An unreadable or missing record is `200 {name:null}`, the same for both
// (Query.memory returns null without an error). A thrown call is a different
// thing, an operational failure: 502, so the client may retry it (portal#3081).
const headers = { 'cache-control': 'no-store' };
// Only fixed categories reach the log: an error's name and a server code are strings someone else chose, and
// either could carry a ref or a name, so anything outside these lists is logged as a constant.
const ERROR_CLASSES = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'ClientError']);
// A code's shape proves nothing about what it says (SECRET_ATLAS has the shape of a code), so only known codes pass.
const KNOWN_CODES = new Set(['RATE_LIMITED', 'INTERNAL_SERVER_ERROR', 'INTERNAL_ERROR', 'SERVICE_UNAVAILABLE', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'BAD_USER_INPUT', 'GRAPHQL_VALIDATION_FAILED', 'GRAPHQL_PARSE_FAILED']);
function failureCategory(e: unknown) {
  const name = e instanceof Error ? e.name : '';
  const code = extractGqlErrorCode(e);
  return { error: ERROR_CLASSES.has(name) ? name : 'other', code: code !== null && KNOWN_CODES.has(code) ? code : null };
}
export const GET: RequestHandler = async ({ url, locals }) => {
  if (!locals.token) return json({ name: null }, { status: 401, headers });
  const refs = url.searchParams.getAll('ref');
  if (refs.length !== 1 || !refs[0] || refs[0].length > 512) return json({ name: null }, { status: 400, headers });
  try {
    const { memory } = await gqlClient(locals.token).request<{ memory: { name: string | null } | null }>(MEMORY_NAME_QUERY, { ref: refs[0] });
    return json({ name: typeof memory?.name === 'string' ? memory.name : null }, { headers });
  } catch (e) {
    // A fixed category only: a message can echo the ref, and the client never learns the cause.
    console.warn('[nodes-tab] memory-name lookup failed', failureCategory(e));
    return json({ name: null, failed: true }, { status: 502, headers });
  }
};
