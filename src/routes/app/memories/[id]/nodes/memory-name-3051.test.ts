import { beforeEach, expect, it, vi } from 'vitest';
const request = vi.fn();
const gqlClient = vi.fn(() => ({ request }));
vi.mock('$lib/server/api', () => ({ gqlClient }));

async function call(ref: string, token: string | null = 'viewer-token') {
  const { GET } = await import('./memory-name/+server');
  const url = new URL('http://localhost/app/memories/own/nodes/memory-name');
  url.searchParams.set('ref', ref);
  const res = await GET({ url, locals: { token }, params: { id: 'own' } } as never);
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
}
beforeEach(() => { request.mockReset(); gqlClient.mockClear(); });

it('uses the viewer token and the gated memory field to return only a readable name', async () => {
  request.mockResolvedValue({ memory: { name: 'Atlas', id: 'do-not-return' } });
  expect(await call('base')).toEqual({ status: 200, body: { name: 'Atlas' }, cache: 'no-store' });
  expect(gqlClient).toHaveBeenCalledWith('viewer-token');
  expect(request.mock.calls[0][1]).toEqual({ ref: 'base' });
});
it('returns the same null fallback for unreadable and failed lookups, without leaking errors', async () => {
  request.mockResolvedValueOnce({ memory: null }).mockRejectedValueOnce(new Error('private data'));
  expect((await call('hidden')).body).toEqual({ name: null });
  expect((await call('hidden')).body).toEqual({ name: null });
});
it('refuses missing authentication or malformed references without a query', async () => {
  expect((await call('base', null)).status).toBe(401);
  expect((await call('')).status).toBe(400);
  expect((await call('x'.repeat(513))).status).toBe(400);
  expect(request).not.toHaveBeenCalled();
});
