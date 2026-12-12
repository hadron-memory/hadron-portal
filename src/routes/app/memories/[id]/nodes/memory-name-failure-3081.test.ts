// portal#3081 (F4): a thrown lookup is a failure, not an unreadable memory.
// Mutants: answer a thrown call 200 {name:null}; log the ref, the name or the error message.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

const REF = 'distinctive-ref-7f3a';
async function call(ref = REF) {
  const { GET } = await import('./memory-name/+server');
  const url = new URL('http://localhost/app/memories/own/nodes/memory-name');
  url.searchParams.set('ref', ref);
  const res = await GET({ url, locals: { token: 'viewer-token' }, params: { id: 'own' } } as never);
  return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
}
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { request.mockReset(); warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => warn.mockRestore());

it('a thrown call answers 502 with failed:true and a null name, uncached', async () => {
  request.mockRejectedValue(new Error('connect ECONNREFUSED'));
  expect(await call()).toEqual({ status: 502, body: { name: null, failed: true }, cache: 'no-store' });
});
it('an unreadable or missing memory still answers 200 {name:null}, and a readable one its name', async () => {
  request.mockResolvedValueOnce({ memory: null });
  expect(await call()).toEqual({ status: 200, body: { name: null }, cache: 'no-store' });
  request.mockResolvedValueOnce({ memory: { name: 'Atlas' } });
  expect((await call()).body).toEqual({ name: 'Atlas' });
});
it('logs the failure without the ref, the name or the error message', async () => {
  const err = Object.assign(new TypeError(`cannot read ${REF}: Secret Atlas`), { response: { errors: [{ message: `no ${REF}`, extensions: { code: 'RATE_LIMITED' } }] } });
  request.mockRejectedValue(err);
  await call();
  expect(warn).toHaveBeenCalledTimes(1);
  const logged = JSON.stringify(warn.mock.calls[0].map((a: unknown) => (a instanceof Error ? { n: a.name, m: a.message } : a)));
  expect(logged).not.toContain(REF);
  expect(logged).not.toContain('Atlas');
  expect(logged).not.toContain('cannot read');
  expect(logged).toContain('TypeError');
  expect(logged).toContain('RATE_LIMITED');
});
it('a mutable error name or an odd code is logged as a constant, never as given', async () => {
  const err = Object.assign(new Error('x'), { name: `Err ${REF} Atlas`, response: { errors: [{ extensions: { code: `code ${REF}` } }] } });
  request.mockRejectedValue(err);
  await call();
  const logged = JSON.stringify(warn.mock.calls[0]);
  expect(logged).not.toContain(REF);
  expect(logged).not.toContain('Atlas');
  expect(logged).toContain('other');
});
it('a code that merely has the shape of a code is not logged: only known codes are', async () => {
  for (const code of ['SECRET_ATLAS', `${REF.toUpperCase().replace(/-/g, '_')}`]) {
    warn.mockClear();
    request.mockRejectedValue(Object.assign(new Error('x'), { response: { errors: [{ extensions: { code } }] } }));
    await call();
    const logged = JSON.stringify(warn.mock.calls[0]);
    expect(logged).not.toContain(code);
    expect(logged).toContain('"code":null');
  }
});
