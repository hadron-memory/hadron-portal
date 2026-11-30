/**
 * portal#2755 — the error banner must WRAP its text.
 *
 * `actionError` can carry an unbroken `/app/agents/<id>` path or a long URN (the
 * #2740 partial-creation message does), and at 390px an unwrapped banner pushes
 * the page into horizontal scroll. The rule is the same one the scan-signature
 * guard pins: unrestricted text must wrap, never overflow its container.
 *
 * Hardened by #2771: classes are compared as whole tokens (a `\b` regex could
 * not match the bracketed `[overflow-wrap:anywhere]` and matched a suffix such
 * as `no-break-words`), and the file is found from this test's own location,
 * not the CWD.
 *
 * Hardened again by #2785:
 * - The lists cover more spellings, including Tailwind v4.1's `wrap-*` names
 *   and bracketed properties.
 * - The important marker is stripped from either end.
 * - Variants split only on colons outside brackets.
 * - The banner element is read from the Svelte AST, not scraped from text.
 *   Anything that makes its classes dynamic is refused loudly instead of read
 *   past.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'svelte/compiler';

const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

/** Utilities that set `overflow-wrap` so an unbroken string breaks. */
const WRAPPING = [
  'break-words',
  'break-all',
  'wrap-anywhere',
  'wrap-break-word',
  '[overflow-wrap:anywhere]',
  '[overflow-wrap:break-word]',
  '[word-break:break-all]',
];
/**
 * Utilities that stop text wrapping, clip its end, or pin its width.
 *
 * `overflow-hidden` is not on the list. It hides only what does not fit, and
 * beside a wrapping class everything fits. Without a wrapping class, `wraps()`
 * already fails the banner.
 */
const NON_WRAPPING = [
  'whitespace-nowrap',
  'whitespace-pre',
  'text-nowrap',
  'truncate',
  'text-ellipsis',
  'shrink-0',
  '[white-space:nowrap]',
  '[white-space:pre]',
  '[text-wrap:nowrap]',
  '[text-overflow:ellipsis]',
];

/** A line clamp (`line-clamp-3`, `line-clamp-[2]`) hides every line past its count. */
const LINE_CLAMP = /^line-clamp-(?:\d+|\[[^\]]+\])$/;

/**
 * Split one class token into its variants and its utility.
 *
 * Only a colon outside `[...]` separates variants. That keeps `[&:hover]:`
 * and `[@media(min-width:640px)]:` whole as variants, and `[white-space:nowrap]`
 * whole as a utility. The important marker is dropped from either end of the
 * utility: Tailwind v4 writes it trailing (`truncate!`) and still accepts the
 * leading form (`!truncate`).
 */
function splitToken(token: string): { variants: string[]; utility: string } {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '[') depth++;
    else if (c === ']') depth = Math.max(0, depth - 1);
    else if (c === ':' && depth === 0) {
      parts.push(token.slice(from, i));
      from = i + 1;
    }
  }
  const utility = token.slice(from).replace(/^!/, '').replace(/!$/, '');
  return { variants: parts, utility };
}

/**
 * The classes that would stop the banner wrapping.
 *
 * Variants are ignored here: `max-sm:truncate` clips at exactly 390px.
 */
function clipping(classes: string[]): string[] {
  return classes.filter((c) => {
    const { utility } = splitToken(c);
    return NON_WRAPPING.includes(utility) || LINE_CLAMP.test(utility);
  });
}

/**
 * Whether the class list wraps unbroken text at every width.
 *
 * Only a class with no variant counts: `sm:break-words` does not wrap at 390px.
 */
function wraps(classes: string[]): boolean {
  return classes.some((c) => {
    const { variants, utility } = splitToken(c);
    return variants.length === 0 && WRAPPING.includes(utility);
  });
}

type AstNode = { type: string; [k: string]: unknown };

function refuse(why: string): never {
  throw new Error(`cannot read the banner's classes statically: ${why}`);
}

/**
 * Class tokens of the element that renders `{actionError}`, read from the
 * parsed component.
 *
 * The element is the nearest enclosing element of the one rendered
 * `{actionError}` tag, whatever its tag name. An `{actionError}` inside an
 * attribute is not rendered text, so it is not counted.
 *
 * Some cases cannot be judged from the source, so they are refused rather
 * than skipped:
 * - the nearest parent is a component or `<svelte:element>`, whose markup is
 *   decided elsewhere;
 * - a `{...}` class value;
 * - a `class:` directive;
 * - a spread.
 */
function bannerClasses(componentSource: string): string[] {
  const hits: AstNode[] = [];
  const path: AstNode[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const n = node as AstNode;
    const expression = n.expression as AstNode | undefined;
    if (n.type === 'ExpressionTag' && expression?.type === 'Identifier' && expression.name === 'actionError') {
      const owner = path.at(-1);
      if (owner) hits.push(owner);
      return;
    }
    // Anything with attributes is element-like: a plain element, a component,
    // <svelte:element> and the other special elements. Blocks such as {#if}
    // have none, so the banner may sit inside one.
    const elementLike = Array.isArray(n.attributes);
    if (elementLike) path.push(n);
    for (const [key, value] of Object.entries(n)) {
      if (key !== 'parent' && key !== 'metadata' && key !== 'attributes') walk(value);
    }
    if (elementLike) path.pop();
  };
  walk((parse(componentSource, { modern: true }) as unknown as { fragment: unknown }).fragment);
  if (hits.length !== 1) throw new Error(`expected exactly one {actionError} inside an element, found ${hits.length}`);

  if (hits[0].type !== 'RegularElement') refuse(`its parent is a ${hits[0].type}, not a plain element`);
  const attributes = hits[0].attributes as AstNode[];
  if (attributes.some((a) => a.type === 'SpreadAttribute')) refuse('a spread can set class');
  if (attributes.some((a) => a.type === 'ClassDirective')) refuse('a class: directive');
  const cls = attributes.find((a) => a.type === 'Attribute' && a.name === 'class');
  if (!cls) refuse('the element has no class attribute');
  const value = cls.value;
  if (!Array.isArray(value) || value.some((v: AstNode) => v.type !== 'Text')) refuse('the class value holds an expression');
  return (value as Array<{ data: string }>)
    .map((v) => v.data)
    .join('')
    .split(/\s+/)
    .filter(Boolean);
}

describe('create-chatbot error banner wraps long text', () => {
  it('breaks unbroken strings instead of overflowing', () => {
    const classes = bannerClasses(source);
    expect(wraps(classes)).toBe(true);
  });

  it('is not width-pinned or clipped', () => {
    const classes = bannerClasses(source);
    expect(clipping(classes)).toEqual([]);
  });
});

describe('clipping() sees variant and important forms of a non-wrapping class', () => {
  it.each([
    'truncate',
    'max-sm:truncate',
    'sm:whitespace-nowrap',
    '!truncate',
    'md:!shrink-0',
    // portal#2785 item 1: more spellings of "do not wrap" or "clip the end".
    'text-nowrap',
    'whitespace-pre',
    'text-ellipsis',
    // item 2: Tailwind v4's trailing important marker.
    'truncate!',
    'max-sm:truncate!',
    // item 3: colons inside brackets are not variant separators, so a bracketed
    // property is one utility (split on every colon, it read as `nowrap]`), and a
    // bracketed variant strips whole.
    '[white-space:nowrap]',
    'sm:[white-space:nowrap]',
    '[text-overflow:ellipsis]',
    '[&:hover]:truncate',
    '[@media(min-width:640px)]:whitespace-nowrap',
    // #2796 blind F4: a line clamp hides every line past the count.
    'line-clamp-3',
    'sm:line-clamp-[2]',
    // #2796 blind F7: a stray `]` must not hide the variant colon after it.
    'a]:truncate',
  ])(
    'flags %s',
    (token) => {
      expect(clipping(['break-words', token])).toEqual([token]);
    },
  );

  it('leaves wrapping and unrelated classes alone', () => {
    expect(clipping(['break-words', 'sm:px-4', 'whitespace-pre-wrap', 'text-sm'])).toEqual([]);
  });

  // item 1: `overflow-hidden` only hides what does not fit, and beside a wrapping
  // class everything fits; without one, wraps() already fails the banner. So it is
  // not on the deny list.
  it('leaves overflow-hidden alone', () => {
    expect(clipping(['break-words', 'overflow-hidden'])).toEqual([]);
  });

  it('does not read a bracketed arbitrary property as a variant', () => {
    expect(clipping(['[overflow-wrap:anywhere]', '[white-space:normal]'])).toEqual([]);
  });
});

describe('wraps() accepts every unconditional spelling of overflow-wrap', () => {
  it.each([
    'break-words',
    'break-all',
    '[overflow-wrap:anywhere]',
    // portal#2785 item 1: Tailwind v4.1+ names and the arbitrary break-word form.
    'wrap-anywhere',
    'wrap-break-word',
    '[overflow-wrap:break-word]',
    // item 2: the important marker either side.
    '!break-words',
    'break-words!',
  ])('accepts %s', (token) => {
    expect(wraps(['text-sm', token])).toBe(true);
  });

  it.each(['sm:break-words', 'max-sm:wrap-anywhere', '[&:hover]:break-words', 'wrap-normal', 'text-sm'])(
    'rejects %s, which does not wrap at 390px on its own',
    (token) => {
      expect(wraps(['text-sm', token])).toBe(false);
    },
  );
});

describe('bannerClasses() reads the element that renders {actionError}', () => {
  it('reads the nearest enclosing element, whatever its tag', () => {
    const fixture = '<div class="break-words"><p class="truncate">{actionError}</p></div>';
    expect(bannerClasses(fixture)).toEqual(['truncate']);
  });

  it('reads a class attribute that follows an arrow function', () => {
    const fixture = '<div onclick={() => go()} class="truncate">{actionError}</div>';
    expect(bannerClasses(fixture)).toEqual(['truncate']);
  });

  it('reads a class attribute that follows a comparison', () => {
    const fixture = '<div data-wide={n > 3} class="truncate px-4">{actionError}</div>';
    expect(bannerClasses(fixture)).toEqual(['truncate', 'px-4']);
  });

  it.each([
    ['a dynamic class', '<div class={cls}>{actionError}</div>'],
    ['an interpolated class', '<div class="px-4 {cls}">{actionError}</div>'],
    ['a class directive', '<div class="break-words" class:truncate={x}>{actionError}</div>'],
    ['a spread', '<div class="break-words" {...rest}>{actionError}</div>'],
  ])('refuses %s, which it cannot read statically', (_, fixture) => {
    expect(() => bannerClasses(fixture)).toThrow(/cannot read the banner's classes statically/);
  });

  // #2796 blind F1: a component or <svelte:element> parent decides its own markup,
  // so reading a plain element further out would judge the wrong box.
  it.each([
    ['a component', '<div class="truncate"><Alert class="break-words">{actionError}</Alert></div>'],
    ['a svelte:element', '<div class="truncate"><svelte:element this="p" class="break-words">{actionError}</svelte:element></div>'],
  ])('refuses %s as the parent', (_, fixture) => {
    expect(() => bannerClasses(fixture)).toThrow(/cannot read the banner's classes statically/);
  });

  // #2796 blind F2: only a rendered {actionError} is the banner's text.
  it('ignores {actionError} in an attribute', () => {
    const fixture = '<div class="break-words" title={actionError}>{actionError}</div>';
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('refuses a second {actionError}, which would make the target ambiguous', () => {
    const fixture = '<div class="break-words">{actionError}</div><p>{actionError}</p>';
    expect(() => bannerClasses(fixture)).toThrow(/exactly one \{actionError\}/);
  });
});

describe('bannerClasses() finds the banner however it renders actionError', () => {
  it.each([
    ['a member read', '<div class="break-words">{actionError.message}</div>'],
    ['a fallback', "<div class=\"break-words\">{actionError ?? ''}</div>"],
    ['an @html tag', '<div class="break-words">{@html actionError}</div>'],
    ['a call', '<div class="break-words">{format(actionError)}</div>'],
  ])('reads %s', (_, fixture) => {
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('does not count a property that is only named actionError', () => {
    const fixture = '<div class="truncate">{form.actionError}</div><p class="break-words">{actionError}</p>';
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('says how the banner is found when it finds none', () => {
    expect(() => bannerClasses('<div class="break-words">{message}</div>')).toThrow(
      /found 0: the banner is the element around the one tag that reads actionError/,
    );
  });
});

describe('bannerClasses() on the shapes a page can take', () => {
  it('refuses an element with no class attribute', () => {
    expect(() => bannerClasses('<div>{actionError}</div>')).toThrow(/has no class attribute/);
  });

  it('refuses a class attribute with no value', () => {
    expect(() => bannerClasses('<div class>{actionError}</div>')).toThrow(/a class attribute with no value/);
  });

  it('reads the element inside an {#if} block', () => {
    const fixture = '<section class="truncate">{#if actionError}<p class="break-words">{actionError}</p>{/if}</section>';
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('reads the element around an {#if} block', () => {
    const fixture = '<p class="break-words">{#if actionError}{actionError}{/if}</p>';
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('reads the element inside an {#each} block', () => {
    const fixture = '{#each errors as actionError}<p class="break-words px-2">{actionError}</p>{/each}';
    expect(bannerClasses(fixture)).toEqual(['break-words', 'px-2']);
  });

  it('reads a component with a TypeScript script block', () => {
    const fixture = [
      '<script lang="ts">',
      '  let { actionError }: { actionError: string | null } = $props();',
      '  const width: number = 390;',
      '</script>',
      '<div class="break-words" data-width={width}>{actionError}</div>',
    ].join('\n');
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });
});

describe('clipping() sees a reset beside a wrap class and a clipped end', () => {
  it.each(['break-normal', 'wrap-normal', 'max-sm:break-normal', '[overflow-wrap:normal]', 'text-clip', '[text-overflow:clip]'])(
    'flags %s',
    (token) => {
      expect(clipping(['break-words', token])).toEqual([token]);
    },
  );
});

describe('bannerClasses() reads the banner classes in the component style block', () => {
  it('adds the utilities a rule applies with @apply', () => {
    const fixture = '<div class="banner">{actionError}</div><style>.banner { @apply break-words truncate; }</style>';
    const classes = bannerClasses(fixture);
    expect(wraps(classes)).toBe(true);
    expect(clipping(classes)).toEqual(['truncate']);
  });

  it('adds a declaration as its bracketed property', () => {
    const fixture = '<div class="break-words banner">{actionError}</div><style>.banner { white-space: nowrap; }</style>';
    expect(clipping(bannerClasses(fixture))).toEqual(['[white-space:nowrap]']);
  });

  it('treats a rule behind a pseudo-class or an at-rule as conditional', () => {
    const fixture = [
      '<div class="banner">{actionError}</div>',
      '<style>',
      '  .banner:hover { @apply break-words; }',
      '  @media (max-width: 640px) { .banner { @apply truncate; } }',
      '</style>',
    ].join('\n');
    const classes = bannerClasses(fixture);
    expect(wraps(classes)).toBe(false);
    expect(clipping(classes)).toHaveLength(1);
  });

  it('ignores a rule for another class', () => {
    const fixture = '<div class="break-words banner">{actionError}</div><style>.other { @apply truncate; }</style>';
    expect(bannerClasses(fixture)).toEqual(['break-words', 'banner']);
  });
});

describe('inheritedClipping() sees an ancestor that stops the banner wrapping', () => {
  it('passes for the create-chatbot page', () => {
    expect(inheritedClipping(source)).toEqual([]);
  });

  it.each([
    ['whitespace-nowrap', '<div class="whitespace-nowrap"><p class="break-words">{actionError}</p></div>'],
    ['truncate', '<div class="truncate">{#if x}<section><p class="break-words">{actionError}</p></section>{/if}</div>'],
    ['sm:line-clamp-2', '<div class="sm:line-clamp-2"><p class="break-words">{actionError}</p></div>'],
  ])('flags %s on an ancestor', (token, fixture) => {
    expect(inheritedClipping(fixture)).toEqual([token]);
  });

  it('flags a style rule on an ancestor', () => {
    const fixture = '<div class="wrap"><p class="break-words">{actionError}</p></div><style>.wrap { white-space: nowrap; }</style>';
    expect(inheritedClipping(fixture)).toEqual(['[white-space:nowrap]']);
  });

  it('reads the static part of an ancestor class that also holds an expression', () => {
    const fixture = '<div class="whitespace-nowrap {extra}"><p class="break-words">{actionError}</p></div>';
    expect(inheritedClipping(fixture)).toEqual(['whitespace-nowrap']);
  });

  it('leaves ancestor classes whose effect is not inherited alone', () => {
    const fixture = '<div class="shrink-0 text-ellipsis overflow-hidden"><p class="break-words">{actionError}</p></div>';
    expect(inheritedClipping(fixture)).toEqual([]);
  });
});
