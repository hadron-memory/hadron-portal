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
 *
 * And by #2805:
 * - The banner is found by any tag that reads `actionError`, not only a bare
 *   `{actionError}`.
 * - A reset beside the wrap class (`break-normal`) and a clipped end
 *   (`text-clip`) are flagged.
 * - Rules in the component's own `<style>` block count: `@apply` adds its
 *   utilities, and a declaration counts as its bracketed property.
 * - Ancestors in the component are checked for what they pass down: an
 *   inherited `white-space`, or a line clamp over everything inside.
 *
 * What this cannot see. The classes are a proxy for the rendered box, not a
 * 390px render. It does not read styles from outside this component (layouts,
 * `app.css`, the markup of a component the banner sits in), an inline `style`
 * attribute, CSS rules nested
 * inside another rule, a rule that selects the banner by anything but one of
 * its classes (a tag, an id, an attribute, `:global(...)`), or the expression
 * part of an ancestor's class.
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
 * Utilities that stop text wrapping, clip its end, pin its width, or reset the
 * wrap class beside them.
 *
 * `overflow-hidden` is not on the list. It hides only what does not fit, and
 * beside a wrapping class everything fits. Without a wrapping class, `wraps()`
 * already fails the banner.
 */
const NON_WRAPPING = [
  // Stop wrapping.
  'whitespace-nowrap',
  'whitespace-pre',
  'text-nowrap',
  '[white-space:nowrap]',
  '[white-space:pre]',
  '[text-wrap:nowrap]',
  '[text-wrap-mode:nowrap]',
  // Clip the end of a line.
  'truncate',
  'text-ellipsis',
  'text-clip',
  '[text-overflow:ellipsis]',
  '[text-overflow:clip]',
  // Pin the width.
  'shrink-0',
  '[flex-shrink:0]',
  // Reset overflow-wrap, which undoes a wrap class beside it.
  'break-normal',
  'wrap-normal',
  '[overflow-wrap:normal]',
];

/**
 * Utilities that reach the banner from an ancestor. `white-space` and
 * `text-wrap` are inherited, and `truncate` sets `white-space: nowrap`. The
 * others on `NON_WRAPPING` act on the ancestor's own box only.
 */
const INHERITED_NON_WRAPPING = [
  'whitespace-nowrap',
  'whitespace-pre',
  'text-nowrap',
  'truncate',
  '[white-space:nowrap]',
  '[white-space:pre]',
  '[text-wrap:nowrap]',
  '[text-wrap-mode:nowrap]',
];

/** A line clamp (`line-clamp-3`, `line-clamp-[2]`) hides every line past its count, its own and those inside it. */
const LINE_CLAMP = /^(?:line-clamp-(?:\d+|\[[^\]]+\])|\[(?:-webkit-)?line-clamp:(?!none\])[^\]]+\])$/;

/**
 * The variant given to a style-block utility that applies only sometimes
 * (behind a pseudo-class, a combinator or an at-rule). Like any variant, it
 * keeps the utility out of `wraps()` and in `clipping()`.
 */
const CONDITIONAL_STYLE = 'style-conditional';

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
 * Whether an expression reads the `actionError` variable. A property that is
 * only named `actionError` (`form.actionError`, `{ actionError: x }`) is not a
 * read of it.
 */
function readsActionError(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(readsActionError);
  const node = value as AstNode;
  if (node.type === 'Identifier') return node.name === 'actionError';
  if (node.type === 'MemberExpression' && !node.computed) return readsActionError(node.object);
  if (node.type === 'Property' && !node.computed) return readsActionError(node.value);
  return Object.entries(node).some(([key, child]) => key !== 'metadata' && readsActionError(child));
}

type Banner = {
  /** The nearest element-like node around the tag that reads `actionError`. */
  element: AstNode;
  /** The element-like nodes around it, outermost first. */
  ancestors: AstNode[];
  /** The component's `<style>` block, or null. */
  css: AstNode | null;
  /** Whether the tag sits in a `{#snippet}`, whose ancestors are decided where it is rendered. */
  inSnippet: boolean;
};

/**
 * Find the banner: the element around the one rendered tag
 * (`{...}` or `{@html ...}`) that reads `actionError`. A read inside an
 * attribute is not rendered text, so it is not counted.
 */
function findBanner(componentSource: string): Banner {
  const ast = parse(componentSource, { modern: true }) as unknown as { fragment: AstNode; css: AstNode | null };
  const hits: Array<{ path: AstNode[]; inSnippet: boolean }> = [];
  let outsideElements = 0;
  const openElements: AstNode[] = [];
  let snippetDepth = 0;
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const node = value as AstNode;
    if ((node.type === 'ExpressionTag' || node.type === 'HtmlTag') && readsActionError(node.expression)) {
      if (openElements.length === 0) outsideElements++;
      else hits.push({ path: [...openElements], inSnippet: snippetDepth > 0 });
      return;
    }
    // Anything with attributes is element-like: a plain element, a component,
    // <svelte:element> and the other special elements. Blocks such as {#if}
    // have none, so the banner may sit inside one.
    const elementLike = Array.isArray(node.attributes);
    const snippet = node.type === 'SnippetBlock';
    if (elementLike) openElements.push(node);
    if (snippet) snippetDepth++;
    for (const [key, child] of Object.entries(node)) {
      if (key !== 'parent' && key !== 'metadata' && key !== 'attributes') visit(child);
    }
    if (snippet) snippetDepth--;
    if (elementLike) openElements.pop();
  };
  visit(ast.fragment);
  if (outsideElements > 0) refuse('actionError is rendered outside any element, where no class can wrap it');
  if (hits.length !== 1) {
    throw new Error(
      `expected exactly one tag that reads actionError inside an element, found ${hits.length}: ` +
        'the banner is the element around the one tag that reads actionError ' +
        '(such as {actionError}, {actionError.message} or {@html actionError}); ' +
        'if the page renamed the variable, update this test',
    );
  }
  const { path, inSnippet } = hits[0];
  return { element: path[path.length - 1], ancestors: path.slice(0, -1), css: ast.css, inSnippet };
}

/**
 * The CSS AST here is Svelte's own (`parse(..., { modern: true }).css`, checked
 * on svelte 5.56.4), not css-tree's: a ComplexSelector's children are
 * RelativeSelectors that each hold `selectors`, an Atrule's `prelude` and a
 * Declaration's `value` are plain strings, and a `@keyframes` frame is a Rule
 * whose subject is a TypeSelector (`from`) or a Percentage, so it never
 * matches a banner class. The style-block pins below fail if that changes.
 *
 * The utilities that rules in the component's `<style>` block give an element
 * with these classes. `@apply` gives its utilities. A declaration gives its
 * bracketed property (`white-space: nowrap` is `[white-space:nowrap]`). A rule
 * that applies only sometimes gives them under the `style-conditional` variant.
 * A rule nested inside another rule is not read.
 */
function styleClasses(css: AstNode | null, classNames: string[]): string[] {
  const found: string[] = [];
  const readRules = (nodes: AstNode[], underAtRule: boolean) => {
    for (const node of nodes) {
      if (node.type === 'Atrule') {
        const block = node.block as AstNode | null;
        // A cascade layer always applies; any other at-rule (@media, @supports,
        // @container) applies only sometimes.
        if (block) readRules(block.children as AstNode[], underAtRule || node.name !== 'layer');
        continue;
      }
      if (node.type !== 'Rule') continue;
      let matched: 'always' | 'sometimes' | null = null;
      for (const selector of (node.prelude as AstNode).children as AstNode[]) {
        const compounds = selector.children as AstNode[];
        const subject = compounds[compounds.length - 1].selectors as AstNode[];
        if (!subject.some((s) => s.type === 'ClassSelector' && classNames.includes(s.name as string))) continue;
        const always = !underAtRule && compounds.length === 1 && subject.length === 1;
        if (always) matched = 'always';
        else matched ??= 'sometimes';
      }
      if (!matched) continue;
      const prefix = matched === 'always' ? '' : `${CONDITIONAL_STYLE}:`;
      for (const item of (node.block as AstNode).children as AstNode[]) {
        if (item.type === 'Atrule' && item.name === 'apply') {
          for (const utility of String(item.prelude).split(/\s+/).filter(Boolean)) found.push(prefix + utility);
        } else if (item.type === 'Declaration') {
          // CSS property names and keywords are case-insensitive.
          const property = String(item.property).toLowerCase();
          const value = String(item.value).toLowerCase().replace(/\s*!important$/, '').trim().replace(/\s+/g, '_');
          found.push(`${prefix}[${property}:${value}]`);
        }
      }
    }
  };
  if (css) readRules(css.children as AstNode[], false);
  return found;
}

/**
 * The static class tokens of the banner element, then what its classes get
 * from the component's `<style>` block.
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
  const { element, css } = findBanner(componentSource);
  if (element.type !== 'RegularElement') refuse(`its parent is a ${element.type}, not a plain element`);
  const attributes = element.attributes as AstNode[];
  if (attributes.some((a) => a.type === 'SpreadAttribute')) refuse('a spread can set class');
  if (attributes.some((a) => a.type === 'ClassDirective')) refuse('a class: directive');
  const classAttribute = attributes.find((a) => a.type === 'Attribute' && a.name === 'class');
  if (!classAttribute) refuse('the element has no class attribute');
  const value = classAttribute.value;
  if (value === true) refuse('a class attribute with no value');
  if (!Array.isArray(value) || value.some((v: AstNode) => v.type !== 'Text')) refuse('the class value holds an expression');
  const classes = tokens(value as AstNode[]);
  return [...classes, ...styleClasses(css, classes)];
}

/**
 * The whole class tokens in the static text parts of a class value. A fragment
 * glued to an expression (`whitespace-{mode}`) is not a whole class, so it is
 * dropped rather than read as one.
 */
function tokens(parts: AstNode[]): string[] {
  const EXPRESSION = '\u0000';
  return parts
    .map((part) => (part.type === 'Text' ? (part.data as string) : EXPRESSION))
    .join('')
    .split(/\s+/)
    .filter((token) => token && !token.includes(EXPRESSION));
}

/**
 * The classes on the banner's ancestors in this component that would stop it
 * wrapping: an inherited `white-space` or a line clamp, with any variant.
 *
 * Plain elements and `<svelte:element>` are read: the static text of the class
 * attribute, and the class a `class:` directive may add. A spread on one is
 * refused, as is a banner in a `{#snippet}`, whose ancestors are wherever it
 * is rendered. A component ancestor is not read (see the file header).
 */
function inheritedClipping(componentSource: string): string[] {
  const { ancestors, css, inSnippet } = findBanner(componentSource);
  if (inSnippet) refuse('it sits in a {#snippet}, so its ancestors are wherever the snippet is rendered');
  return ancestors
    .filter((ancestor) => ancestor.type === 'RegularElement' || ancestor.type === 'SvelteElement')
    .flatMap((ancestor) => {
      const attributes = ancestor.attributes as AstNode[];
      if (attributes.some((a) => a.type === 'SpreadAttribute')) refuse('a spread on an ancestor can set class');
      const classAttribute = attributes.find((a) => a.type === 'Attribute' && a.name === 'class');
      const value = classAttribute?.value;
      const classes = [
        ...(Array.isArray(value) ? tokens(value as AstNode[]) : []),
        ...attributes.filter((a) => a.type === 'ClassDirective').map((a) => a.name as string),
      ];
      return [...classes, ...styleClasses(css, classes)];
    })
    .filter((c) => {
      const { utility } = splitToken(c);
      return INHERITED_NON_WRAPPING.includes(utility) || LINE_CLAMP.test(utility);
    });
}

describe('create-chatbot error banner wraps long text', () => {
  it('breaks unbroken strings instead of overflowing', () => {
    const classes = bannerClasses(source);
    expect(wraps(classes)).toBe(true);
  });

  it('has no class that stops it wrapping, clips its end, pins its width or resets the wrap', () => {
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
    // More spellings of "do not wrap" or "clip the end".
    'text-nowrap',
    'whitespace-pre',
    'text-ellipsis',
    // Tailwind v4's trailing important marker.
    'truncate!',
    'max-sm:truncate!',
    // Colons inside brackets are not variant separators, so a bracketed
    // property is one utility (split on every colon, it read as `nowrap]`), and a
    // bracketed variant strips whole.
    '[white-space:nowrap]',
    'sm:[white-space:nowrap]',
    '[text-overflow:ellipsis]',
    '[&:hover]:truncate',
    '[@media(min-width:640px)]:whitespace-nowrap',
    // A line clamp hides every line past the count.
    'line-clamp-3',
    'sm:line-clamp-[2]',
    // A stray `]` must not hide the variant colon after it.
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

  // `overflow-hidden` only hides what does not fit, and beside a wrapping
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
    // Tailwind v4.1+ names and the arbitrary break-word form.
    'wrap-anywhere',
    'wrap-break-word',
    '[overflow-wrap:break-word]',
    // The important marker either side.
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

  // A component or <svelte:element> parent decides its own markup,
  // so reading a plain element further out would judge the wrong box.
  it.each([
    ['a component', '<div class="truncate"><Alert class="break-words">{actionError}</Alert></div>'],
    ['a svelte:element', '<div class="truncate"><svelte:element this="p" class="break-words">{actionError}</svelte:element></div>'],
  ])('refuses %s as the parent', (_, fixture) => {
    expect(() => bannerClasses(fixture)).toThrow(/cannot read the banner's classes statically/);
  });

  // Only a rendered {actionError} is the banner's text.
  it('ignores {actionError} in an attribute', () => {
    const fixture = '<div class="break-words" title={actionError}>{actionError}</div>';
    expect(bannerClasses(fixture)).toEqual(['break-words']);
  });

  it('refuses a second {actionError}, which would make the target ambiguous', () => {
    const fixture = '<div class="break-words">{actionError}</div><p>{actionError}</p>';
    expect(() => bannerClasses(fixture)).toThrow(/exactly one tag that reads actionError/);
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

  it.each([
    ['a pseudo-class', '.banner:hover { @apply break-words; }'],
    ['a combinator', '.card .banner { @apply break-words; }'],
    ['a second class', '.banner.open { @apply break-words; }'],
    ['an at-rule', '@media (min-width: 640px) { .banner { @apply break-words; } }'],
  ])('does not count a wrap applied behind %s', (_, rule) => {
    const fixture = `<div class="banner">{actionError}</div><style>${rule}</style>`;
    expect(wraps(bannerClasses(fixture))).toBe(false);
  });

  it('flags a clip applied behind an at-rule, under the conditional variant', () => {
    const fixture = '<div class="break-words banner">{actionError}</div><style>@media (max-width: 640px) { .banner { @apply truncate; } }</style>';
    expect(clipping(bannerClasses(fixture))).toEqual(['style-conditional:truncate']);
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

describe('the pin reads what a style block or an ancestor can do to the banner', () => {
  it.each([
    ['a webkit clamp', '.banner { -webkit-line-clamp: 2; }', '[-webkit-line-clamp:2]'],
    ['a text-wrap-mode', '.banner { text-wrap-mode: nowrap; }', '[text-wrap-mode:nowrap]'],
    ['a flex-shrink pin', '.banner { flex-shrink: 0; }', '[flex-shrink:0]'],
    ['an upper-case declaration', '.banner { WHITE-SPACE: NoWrap; }', '[white-space:nowrap]'],
  ])('flags %s declared on the banner', (_, rule, token) => {
    const fixture = `<div class="break-words banner">{actionError}</div><style>${rule}</style>`;
    expect(clipping(bannerClasses(fixture))).toEqual([token]);
  });

  it('leaves -webkit-line-clamp: none alone', () => {
    const fixture = '<div class="break-words banner">{actionError}</div><style>.banner { -webkit-line-clamp: none; }</style>';
    expect(clipping(bannerClasses(fixture))).toEqual([]);
  });

  it('counts a wrap applied in a cascade layer, which always applies', () => {
    const fixture = '<div class="banner">{actionError}</div><style>@layer components { .banner { @apply break-words; } }</style>';
    expect(wraps(bannerClasses(fixture))).toBe(true);
  });

  it('drops a class fragment glued to an expression instead of reading it as a class', () => {
    const fixture = '<div class="truncate{suffix} whitespace-{mode} px-2"><p class="break-words">{actionError}</p></div>';
    expect(inheritedClipping(fixture)).toEqual([]);
  });

  it('reads a svelte:element ancestor', () => {
    const fixture = '<svelte:element this="div" class="whitespace-nowrap"><p class="break-words">{actionError}</p></svelte:element>';
    expect(inheritedClipping(fixture)).toEqual(['whitespace-nowrap']);
  });

  it('flags a class: directive on an ancestor', () => {
    const fixture = '<div class:truncate={compact}><p class="break-words">{actionError}</p></div>';
    expect(inheritedClipping(fixture)).toEqual(['truncate']);
  });

  it('refuses a spread on an ancestor', () => {
    const fixture = '<div {...rest}><p class="break-words">{actionError}</p></div>';
    expect(() => inheritedClipping(fixture)).toThrow(/a spread on an ancestor/);
  });

  it('refuses a banner in a snippet, whose ancestors are where it renders', () => {
    const fixture = '{#snippet err()}<p class="break-words">{actionError}</p>{/snippet}<div class="truncate">{@render err()}</div>';
    expect(() => inheritedClipping(fixture)).toThrow(/sits in a \{#snippet\}/);
  });
});

describe('the pin on a keyframes block and a banner outside any element', () => {
  it('skips the frames of a @keyframes block, which are not selectors', () => {
    const fixture = [
      '<div class="break-words banner">{actionError}</div>',
      '<style>@keyframes spin { from { opacity: 0; } 50% { opacity: 1; } to { white-space: nowrap; } }</style>',
    ].join('\n');
    expect(clipping(bannerClasses(fixture))).toEqual([]);
  });

  it('refuses an {actionError} rendered outside any element', () => {
    const fixture = '{actionError}<div class="break-words">{actionError}</div>';
    expect(() => bannerClasses(fixture)).toThrow(/outside any element/);
  });
});
