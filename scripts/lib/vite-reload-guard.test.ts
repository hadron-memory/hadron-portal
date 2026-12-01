import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper shared with the layout script
import { ViteReloadError, watchViteReloads } from './vite-reload-guard.mjs';

// portal#2818. The real wiring (Vite's optimizer reaching this `send`) is what
// `pnpm test:members-panel-urn-layout` runs on a cold cache; these pin the helper's rules.
function fakeServer() {
  const sent: unknown[][] = [];
  const hot = {
    send(this: unknown, ...args: unknown[]) {
      expect(this).toBe(hot);
      sent.push(args);
    },
  };
  return { server: { environments: { client: { hot } } }, hot, sent };
}

describe('watchViteReloads', () => {
  it('forwards every message to the real send, unchanged', () => {
    const { server, hot, sent } = fakeServer();
    watchViteReloads(server);
    hot.send({ type: 'full-reload', path: '*' });
    hot.send('custom:event', { a: 1 });
    expect(sent).toEqual([[{ type: 'full-reload', path: '*' }], ['custom:event', { a: 1 }]]);
  });

  it('leaves a leg alone when no full reload was sent', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'update', updates: [] });
    hot.send('custom:event', { type: 'full-reload' });
    const failure = new Error('a real failure');
    expect(reloads.explain(mark, 'leg')).toBeUndefined();
    expect(reloads.explain(mark, 'leg', failure)).toBe(failure);
  });

  it('refuses a leg that passed across a full reload', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'full-reload', path: '*' });
    const error = reloads.explain(mark, '390px light roles');
    expect(error).toBeInstanceOf(ViteReloadError);
    expect(error.message).toContain('390px light roles: Vite sent 1 full reload(s) under the mounted fixture');
    expect(error.message).toContain('optimizeDeps.include');
    expect(error.cause).toBeUndefined();
  });

  it("names the reload over the leg's own failure, and keeps that failure as the cause", () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'full-reload', path: '*' });
    hot.send({ type: 'full-reload', path: '*' });
    const failure = new Error('lifecycle_outside_component');
    const error = reloads.explain(mark, 'leg', failure);
    expect(error).toBeInstanceOf(ViteReloadError);
    expect(error.message).toContain('Vite sent 2 full reload(s)');
    expect(error.cause).toBe(failure);
    // Thrown by the success path and caught by the same leg: not wrapped a second time.
    expect(reloads.explain(mark, 'leg', error)).toBe(error);
  });

  it('does not blame a later leg for an earlier reload', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    hot.send({ type: 'full-reload', path: '*' });
    expect(reloads.explain(reloads.mark(), 'next leg')).toBeUndefined();
  });
});
