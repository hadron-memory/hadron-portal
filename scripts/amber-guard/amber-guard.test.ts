import { describe, expect, it } from 'vitest';
import { inspectSource, validateFindings } from './amber-guard';

describe('amber text guard', () => {
  it('flags new weak text regardless of size inheritance or class order', () => {
    const source = '<div class="text-sm"><span class="font-medium text-amber-600">A</span><p class="dark:text-amber-300 text-amber-700 text-sm">B</p></div>';
    const found = inspectSource('src/example.svelte', source);
    expect(found.filter((x) => x.kind === 'weak')).toHaveLength(2);
    expect(validateFindings(found, [])).toHaveLength(2);
  });

  it('requires an exact, reasoned exemption even for inherited amber backgrounds', () => {
    const found = inspectSource('src/example.svelte', '<div class="bg-amber-50"><span class="text-amber-700 text-xs">A</span></div>');
    expect(validateFindings(found, [])).toHaveLength(1);
    expect(validateFindings(found, [{ ...found[0], reason: 'Existing tinted badge; contrast is audited separately.' }])).toEqual([]);
    expect(validateFindings(found, [{ ...found[0], reason: '' }])).not.toEqual([]);
  });

  it('does not silently accept runtime-composed or otherwise unresolved classes', () => {
    const dynamic = inspectSource('src/example.svelte', '<p class={classesFor(user)}>Hi</p>');
    expect(dynamic.some((x) => x.kind === 'unresolved')).toBe(true);
    expect(validateFindings(dynamic, [])).not.toEqual([]);
    const split = inspectSource('src/example.ts', "export const c = 'text-amber-' + tone;");
    expect(split.some((x) => x.kind === 'unresolved')).toBe(true);
  });

  it('finds weak colors in script-built classes while ignoring dark variants', () => {
    const found = inspectSource('src/example.ts', "export const chip = 'text-amber-700 dark:text-amber-300';\nexport const ok = 'dark:text-amber-600';");
    expect(found.filter((x) => x.kind === 'weak')).toHaveLength(1);
  });

  it('does not let one exception excuse another occurrence or a stale exception', () => {
    const one = inspectSource('src/example.svelte', '<p class="text-amber-600">x</p>');
    const exception = { ...one[0], reason: 'Existing tracked site.' };
    expect(validateFindings([...one, ...one], [exception])).not.toEqual([]);
    expect(validateFindings([], [exception])).not.toEqual([]);
  });
});
