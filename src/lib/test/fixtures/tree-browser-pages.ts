/** Minimal tree-page fixtures; every response is fresh and may be consumed once. */
export const segment = (memoryId: string, loc: string) => ({
  id: `segment:${memoryId}:${loc}`, loc, name: loc, description: null,
  nodeType: '', tags: [], memoryId, hasNode: false,
});
export const page = (rows: unknown[], cursor: string | null = null) =>
  new Response(JSON.stringify({ rows, hasMore: cursor !== null, endCursor: cursor, shadows: [] }));
export const failure = () => new Response('unavailable', { status: 503 });
