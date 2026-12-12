import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';

const unresolved = (source: string) => inspectSource('src/example.svelte', source).filter((x) => x.kind === 'unresolved');

describe('same-file class constants', () => {
  it('resolves immutable local literals, concatenation and templates', () => {
    const source = `<script>const base = 'text-zinc-900'; const extra = base + ' font-medium'; const both = \`${'${extra}'} rounded\`;</script><p class={both}>x</p>`;
    expect(unresolved(source)).toEqual([]);
  });
  it('resolves closed conditional and logical branches', () => {
    const source = `<script>const ok = 'text-zinc-900'; const bad = 'text-red-700'; let flag = false;</script><p class={flag ? ok : bad}>x</p><p class={flag && ok}>x</p>`;
    expect(unresolved(source)).toEqual([]);
  });
  it('keeps mutable, reassigned, shadowed, imported and prop values unresolved', () => {
    for (const source of [
      `<script>let a = 'text-zinc-900';</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; a = other;</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; function f(a) { return a; }</script><p class={a}>x</p>`,
      `<script>import { a } from './other';</script><p class={a}>x</p>`,
      `<script>let { a } = $props();</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; let { outside, flag } = $props();</script><p class={flag ? a : outside}>x</p>`,
    ]) expect(unresolved(source).length, source).toBeGreaterThan(0);
  });
  it('still rejects weak amber text including tokens assembled from constants', () => {
    for (const source of [
      `<script>const a = 'text-amber-600';</script><p class={a}>x</p>`,
      `<script>const a = 'text-'; const b = 'amber-600'; const c = a + b;</script><p class={c}>x</p>`,
    ]) expect(inspectSource('src/example.svelte', source).some((x) => x.kind === 'weak'), source).toBe(true);
  });
});
