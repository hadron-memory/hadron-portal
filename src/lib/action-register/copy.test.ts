/**
 * portal#2654 — the register of these entries is the "event code register"
 * (hadron-server#3669). The t() ids stay; only the text changed. Read from the
 * sources because one of the titles is a section of the App page, far from any
 * component small enough to render here.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sources = (readdirSync('src', { recursive: true }) as string[])
  .filter((f) => /\.(svelte|ts)$/.test(f) && !/\.test\.ts$/.test(f))
  .map((f) => readFileSync(join('src', f), 'utf8'));
const defaults = (id: string) =>
  sources.flatMap((s) => [...s.matchAll(new RegExp(`\\bt\\(\\s*'${id.replaceAll('.', '\\.')}',\\s*'([^']*)'`, 'g'))].map((m) => m[1]));

describe('event code register copy', () => {
  it.each([
    ['app.tabs.register', 'Event code register'],
    ['action-register.load-failed', 'Couldn’t load the event code register.'],
    ['action-register.section.unavailable', 'The event code register isn’t available for this Agent.'],
  ])('%s says "%s" at every call site', (id, text) => {
    const found = defaults(id);
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found)).toEqual(new Set([text]));
  });

  it('no t() text says "action register" or "action URN"', () => {
    const stale = sources.flatMap((s) => [...s.matchAll(/\bt\(\s*'[^']*',\s*'([^']*\baction (?:register|URN)[^']*)'/gi)].map((m) => m[1]));
    expect(stale).toEqual([]);
  });
});
