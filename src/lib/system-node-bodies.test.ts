import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SystemNodeBodies } from './system-node-bodies.svelte';

type Pending = { url: URL; resolve: (r: Response) => void };
let pending: Pending[];
const reply = (node: unknown, ok = true) => new Response(JSON.stringify({ node }), { status: ok ? 200 : 503 });
const locOf = (p: Pending) => p.url.searchParams.get('loc');

beforeEach(() => {
  pending = [];
  vi.stubGlobal('fetch', vi.fn((input: string) => new Promise<Response>((resolve) => {
    pending.push({ url: new URL(input, 'http://x'), resolve });
  })));
});
afterEach(() => vi.unstubAllGlobals());

it('reopening a sub-tab reads once: load is idempotent while loading and after ready', async () => {
  const s = new SystemNodeBodies('agent-a');
  const first = s.load('conv:one');
  void s.load('conv:one'); // reopened while still loading
  expect(pending).toHaveLength(1);
  pending[0].resolve(reply({ data: { k: 1 }, content: 'body' }));
  await first;
  await s.load('conv:one'); // reopened after ready
  expect(pending).toHaveLength(1);
  expect(s.get('conv:one')).toEqual({ status: 'ready', data: { k: 1 }, content: 'body' });
});

it('two nodes read at once do not mix, whichever answers first', async () => {
  const s = new SystemNodeBodies('agent-a');
  const a = s.load('conv:a');
  const b = s.load('partial:b');
  expect(pending.map(locOf)).toEqual(['conv:a', 'partial:b']);
  pending[1].resolve(reply({ data: null, content: 'B body' }));
  await b;
  expect(s.get('conv:a')?.status).toBe('loading');
  pending[0].resolve(reply({ data: { a: true }, content: null }));
  await a;
  expect(s.get('conv:a')).toEqual({ status: 'ready', data: { a: true }, content: null });
  expect(s.get('partial:b')).toEqual({ status: 'ready', data: null, content: 'B body' });
});

it('a late answer after an agent change lands in the discarded store, not the new one', async () => {
  const old = new SystemNodeBodies('agent-old');
  const late = old.load('conv:x');
  const next = new SystemNodeBodies('agent-new'); // the page swapped stores
  expect(next.get('conv:x')).toBeUndefined();
  const fresh = next.load('conv:x');
  expect(pending.map((p) => p.url.searchParams.get('agent'))).toEqual(['agent-old', 'agent-new']);
  pending[0].resolve(reply({ data: null, content: 'OLD' }));
  await late;
  expect(next.get('conv:x')?.status).toBe('loading');
  pending[1].resolve(reply({ data: null, content: 'NEW' }));
  await fresh;
  expect(next.get('conv:x')?.content).toBe('NEW');
  expect(old.get('conv:x')?.content).toBe('OLD');
});

it('repeated Retry makes one request and only retries an error', async () => {
  const s = new SystemNodeBodies('agent-a');
  const first = s.load('conv:x');
  pending[0].resolve(reply({}, false));
  await first;
  expect(s.get('conv:x')?.status).toBe('error');
  const r1 = s.retry('conv:x');
  const r2 = s.retry('conv:x');
  const r3 = s.retry('conv:x');
  expect(pending).toHaveLength(2); // initial + exactly one retry
  expect(s.get('conv:x')?.status).toBe('loading');
  pending[1].resolve(reply({ data: null, content: 'ok' }));
  await Promise.all([r1, r2, r3]);
  expect(s.get('conv:x')?.status).toBe('ready');
  await s.retry('conv:x'); // ready: not retried
  expect(pending).toHaveLength(2);
});
