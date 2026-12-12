import { describe, expect, it } from 'vitest';
import { inspectSource, validateFindings } from './amber-guard';

describe('amber text guard', () => {
  it('flags new weak text regardless of size inheritance or class order', () => {
    const source = '<div class="text-sm"><span class="font-medium text-amber-600">A</span><p class="dark:text-amber-300 text-amber-700 text-sm">B</p></div>';
    const found = inspectSource('src/example.svelte', source);
    expect(found.filter((x) => x.kind === 'weak')).toHaveLength(2);
    expect(validateFindings(found, [])).toHaveLength(2);
    expect(inspectSource('src/example.svelte', '<p class="text-amber-400">C</p>').some((x) => x.kind === 'weak')).toBe(true);
  });

  it('requires an exact, reasoned exemption even for inherited amber backgrounds', () => {
    const found = inspectSource('src/example.svelte', '<div class="bg-amber-50"><span class="text-amber-700 text-xs">A</span></div>');
    expect(validateFindings(found, [])).toHaveLength(1);
    expect(validateFindings(found, [{ ...found[0], reason: 'Existing tinted badge; contrast is audited separately.' }])).toEqual([]);
    expect(validateFindings(found, [{ ...found[0], reason: '' }])).not.toEqual([]);
    const reordered = inspectSource('src/example.svelte', '<div class="bg-amber-50"><span class="text-xs text-amber-700">A</span></div>');
    expect(validateFindings(reordered, [{ ...found[0], reason: 'Existing tinted badge.' }])).not.toEqual([]);
  });

  it('does not silently accept runtime-composed or otherwise unresolved classes', () => {
    const dynamic = inspectSource('src/example.svelte', '<p class={classesFor(user)}>Hi</p>');
    expect(dynamic.some((x) => x.kind === 'unresolved')).toBe(true);
    expect(validateFindings(dynamic, [])).not.toEqual([]);
    const changed = inspectSource('src/example.svelte', '<p class={otherClasses(user)}>Hi</p>');
    expect(validateFindings(changed, [{ ...dynamic[0], reason: 'Existing unresolved binding.' }])).not.toEqual([]);
    const split = inspectSource('src/example.ts', "export const c = 'text-amber-' + tone;");
    expect(split.some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = 'text' + '-amber-' + tone;").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el.className = classFromServer;").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el.className += classFromServer;").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el['className'] = classFromServer;").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el.setAttribute('class', classFromServer);").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el.setAttribute(attributeName, classFromServer);").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.tsx', '<p className={classFromServer}>Hi</p>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = ['text', 'amber', tone].join('-');").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.svelte', '<div>{@html html}</div>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', 'el.innerHTML = html;').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', 'el.style.color = colorFromServer;').some((x) => x.kind === 'unresolved')).toBe(true);
  });

  it('finds weak colors in script-built classes while ignoring dark variants', () => {
    const found = inspectSource('src/example.ts', "export const chip = 'text-amber-700 dark:text-amber-300 hover:text-amber-600';\nexport const ok = 'dark:hover:text-amber-600';");
    expect(found.filter((x) => x.kind === 'weak')).toHaveLength(2);
    expect(inspectSource('src/example.ts', "const c = ['text', 'amber', '600'].join('-');").some((x) => x.kind === 'weak')).toBe(true);
  });

  it('flags direct amber text colors as well as utility classes', () => {
    expect(inspectSource('src/example.css', '.notice { color: var(--color-amber-600); }').some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.css', '.notice { color: var(--color-amber-600, #123456); }').some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.svelte', '<p style="color: #c46700">notice</p>').some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.ts', "el.style.color = '#c46700';").some((x) => x.kind === 'weak')).toBe(true);
  });

  it('detects encoded class tokens in script and Svelte attributes', () => {
    expect(inspectSource('src/example.ts', String.raw`const c = 'text-\u0061mber-600';`).some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.svelte', '<p class="text-&#97;mber-600">x</p>').some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('static/example.html', '<p class="text-&#97;mber-600">x</p>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = 'te' + 'xt-amber-600';").some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.svelte', "<p class={'te' + 'xt-amber-600'}>x</p>").some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.json', String.raw`{"class":"text-\u0061mber-600"}`).some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.ts', "const c = `${'text'}-${'amber'}-${'600'}`;").some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.svelte', "<p class={`${'text'}-${'amber'}-${'600'}`}>x</p>").some((x) => x.kind === 'unresolved')).toBe(true);
  });

  it('does not let one exception excuse another occurrence or a stale exception', () => {
    const one = inspectSource('src/example.svelte', '<p class="text-amber-600">x</p>');
    const exception = { ...one[0], reason: 'Existing tracked site.' };
    expect(validateFindings([...one, ...one], [exception])).not.toEqual([]);
    expect(validateFindings([], [exception])).not.toEqual([]);
  });

  it('fails on unparseable Svelte and script input', () => {
    expect(() => inspectSource('src/example.svelte', '<p class={broken>')).toThrow();
    expect(() => inspectSource('src/example.ts', 'const color = ;')).toThrow('Unparseable script');
    expect(() => inspectSource('src/example.json', '{"class":')).toThrow();
  });
});
