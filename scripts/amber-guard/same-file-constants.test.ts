import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';

const unresolved = (source: string) => inspectSource('src/example.svelte', source).filter((x) => x.kind === 'unresolved');

describe('same-file class constants', () => {
  it('resolves immutable local literals, concatenation and templates', () => {
    const source = `<script>const base = 'text-zinc-900'; const extra = base + ' font-medium'; const both = \`${'${extra}'} rounded\`;</script><p class={both}>x</p>`;
    expect(unresolved(source)).toEqual([]);
    expect(unresolved(`<script>const a = 'text-' + 'zinc-900';</script><p class={a}>x</p>`)).toEqual([]);
  });
  it('resolves closed conditional and logical branches', () => {
    const source = `<script>const ok = 'text-zinc-900'; const bad = 'text-red-700'; let flag = false;</script><p class={flag ? ok : bad}>x</p><p class={flag && ok}>x</p><p class={ok || bad}>x</p>`;
    expect(unresolved(source)).toEqual([]);
  });
  it('keeps mutable, reassigned, shadowed, imported and prop values unresolved', () => {
    for (const source of [
      `<script>let a = 'text-zinc-900';</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; a = other;</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; function f(a) { return a; }</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; let xs = [];</script>{#each xs as a}<p class={a}>x</p>{/each}`,
      `<script>const a = 'text-zinc-900';</script><input bind:value={a} class={a}>`,
      `<script>const a = 'text-zinc-900';</script><button onclick={() => a = other}>x</button><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900';</script>{#snippet item(a)}<p class={a}>x</p>{/snippet}`,
      `<script>const a = 'text-zinc-900';</script><Thing let:a><p class={a}>x</p></Thing>`,
      `<script>import { a } from './other';</script><p class={a}>x</p>`,
      `<script>let { a } = $props();</script><p class={a}>x</p>`,
      `<script>const a = 'text-zinc-900'; let { outside, flag } = $props();</script><p class={flag ? a : outside}>x</p>`,
      `<script>const a = 'text-zinc-900'; let { outside } = $props();</script><p class={outside || a}>x</p>`,
      `<script>const a = 'text-zinc-900'; let { outside } = $props();</script><p class={a && outside}>x</p>`,
      `<script>const a = b; const b = a;</script><p class={a}>x</p>`,
      `<script>const prefix = 'text-amber-'; const suffix = 100 + 500;</script><p class={prefix + suffix}>x</p>`,
      `<script>const prefix = 'text-amber-5'; const suffix = false + false;</script><p class={prefix + suffix}>x</p>`,
    ]) expect(unresolved(source).length, source).toBeGreaterThan(0);
    expect(inspectSource('src/example.ts', "const c = `${'text-' + 'amber'}${tone}`;").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = ['text-' + 'amber-', tone].join('');").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = build('text-' + 'amber-', tone);").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = 'text-' + 'amber-';").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = 'text-' + 'amber-6';").some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it('does not classify a fully assembled dark-only token as light text', () => {
    const source = `<script>const prefix = 'text-'; const suffix = 'amber-600';</script><p class={'dark:' + prefix + suffix}>x</p>`;
    expect(inspectSource('src/example.svelte', source).filter((x) => x.kind === 'weak')).toEqual([]);
  });
  it('counts repeated resolved weak tokens independently', () => {
    const source = `<script>const prefix = 'text-'; const suffix = 'amber-600'; const a = prefix + suffix;</script><p class="{a} {a}">x</p>`;
    const resolved = inspectSource('src/example.svelte', source).filter((x) => x.signature.startsWith('resolved text-amber-600 @'));
    expect(resolved).toHaveLength(2);
  });
  it('fails closed when branch combinations exceed the bound', () => {
    const parts = Array.from({ length: 8 }, (_, i) => `(x${i} ? a : b)`).join(' + ');
    const source = `<script>const a = 'a'; const b = 'b';</script><p class={${parts}}>x</p>`;
    expect(unresolved(source).some((x) => x.signature.startsWith('dynamic class @'))).toBe(true);
  });
  it('still rejects weak amber text including tokens assembled from constants', () => {
    for (const source of [
      `<script>const a = 'text-amber-600';</script><p class={a}>x</p>`,
      `<script>const a = 'text-'; const b = 'amber-600'; const c = a + b;</script><p class={c}>x</p>`,
      `<script>const a = 'text-'; const b = 'amber-600';</script><p class="{a}{b}">x</p>`,
    ]) expect(inspectSource('src/example.svelte', source).some((x) => x.kind === 'weak'), source).toBe(true);
  });
});
