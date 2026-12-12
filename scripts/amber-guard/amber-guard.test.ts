import { describe, expect, it } from 'vitest';
import { inspectSource, validateFindings } from './amber-guard';

describe('amber text guard', () => {
  it('catches review cases for composed classes, inline writes and styles', () => {
    for (const source of ["<p class={'text-amber' + (x ? '-600' : '')}>x</p>", '<button onclick={(e) => e.currentTarget.className = cls}>x</button>', '<button onclick={() => el.classList.add(cls)}>x</button>', '<p style="color: {c}">x</p>', '<p style={s}>x</p>', '<p style:color={c}>x</p>']) {
      expect(inspectSource('src/example.svelte', source).some((x) => x.kind === 'unresolved'), source).toBe(true);
    }
    for (const source of ['el.style.cssText = x;', "el.style.setProperty('color', x);"]) {
      expect(inspectSource('src/example.ts', source).some((x) => x.kind === 'unresolved'), source).toBe(true);
    }
    for (const source of ['<p class="text-[#c46700]">x</p>', '<p class="text-[var(--color-amber-600)]">x</p>', '<p class="text-(--color-amber-600)">x</p>', '<p style:color="#c46700">x</p>', '<p style:color="var(--color-amber-600)">x</p>', '<svg><text fill="#c46700">x</text></svg>']) {
      expect(inspectSource('src/example.svelte', source).some((x) => x.kind === 'weak'), source).toBe(true);
    }
    expect(inspectSource('src/example.css', '.x { background-color: #c46700; border-color: #c46700; }')).toEqual([]);
    expect(inspectSource('src/example.ts', "const styles = { color: '#c46700' };").some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.ts', "el.style.setProperty('color', '#c46700');").some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.json', '{"class":"text-amber-600"}').filter((x) => x.kind === 'weak')).toHaveLength(1);
  });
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
    expect(inspectSource('src/example.ts', 'el.classList.add(classFromServer);').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.ts', "el.insertAdjacentHTML('beforeend', html);").some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('src/example.tsx', '<p {...props}>Hi</p>').some((x) => x.kind === 'unresolved')).toBe(true);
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
    expect(inspectSource('src/example.ts', String.raw`const c = 'dark:text-amber-600 text-\u0061mber-600';`).filter((x) => x.kind === 'weak')).toHaveLength(1);
    expect(inspectSource('src/example.ts', String.raw`const c = 'text-\u0061mber-600';`).some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('src/example.svelte', '<p class="text-&#97;mber-600">x</p>').some((x) => x.kind === 'weak')).toBe(true);
    expect(inspectSource('static/example.html', '<p class="text-&#97;mber-600">x</p>').filter((x) => x.kind === 'weak')).toHaveLength(1);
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
    expect(validateFindings(one, [{ ...exception, count: 0 }])).not.toEqual([]);
  });

  it('fails on unparseable Svelte and script input', () => {
    expect(() => inspectSource('src/example.svelte', '<p class={broken>')).toThrow();
    expect(() => inspectSource('src/example.ts', 'const color = ;')).toThrow('Unparseable script');
    expect(() => inspectSource('src/example.json', '{"class":')).toThrow();
  });
});
