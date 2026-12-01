import { json } from '@sveltejs/kit';

/** The fixed refusal: it echoes nothing from the request. */
export const NOT_A_JSON_OBJECT = 'The request body must be a JSON object';

/**
 * portal#2871: a request body as a JSON object, or the 400 to answer with. A body that is not
 * valid JSON, or is valid JSON but not an object (`null`, an array, a scalar), is the caller's
 * error, never a 500. Authenticate before calling: an unauthenticated body is never read.
 */
export async function readJsonObject(request: Request): Promise<{ body: Record<string, unknown> } | { refusal: Response }> {
  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { refusal: json({ error: NOT_A_JSON_OBJECT }, { status: 400 }) };
  }
  return { body: body as Record<string, unknown> };
}
