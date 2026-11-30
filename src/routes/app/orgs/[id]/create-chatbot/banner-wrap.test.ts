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
 * as `no-break-words`), the interpolation must be unique so the scrape cannot
 * retarget, and the file is found from this test's own location, not the CWD.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');

const WRAPPING = ['break-words', 'break-all', '[overflow-wrap:anywhere]'];
const NON_WRAPPING = ['whitespace-nowrap', 'truncate', 'shrink-0'];

/**
 * The utility a class applies, without its variant prefixes (`max-sm:`, `sm:`)
 * or important marker (`!`). The deny list compares this form: `max-sm:truncate`
 * clips at exactly 390px. The wrap side keeps exact tokens, since `sm:break-words`
 * alone does not wrap at 390px.
 */
function baseUtility(token: string): string {
  return token.replace(/^!/, '').split(':').pop()!.replace(/^!/, '');
}

/** The classes that would stop the banner wrapping. */
function clipping(classes: string[]): string[] {
  return classes.filter((c) => NON_WRAPPING.includes(baseUtility(c)));
}

/** Whether the class list wraps unbroken text at every width. */
function wraps(classes: string[]): boolean {
  return classes.some((c) => WRAPPING.includes(c));
}

/** Class tokens of the element that renders `{actionError}`. */
function bannerClasses(source: string): string[] {
  const first = source.indexOf('{actionError}');
  expect(first).toBeGreaterThan(-1);
  // One interpolation only: with two, the scrape below could read the wrong element.
  expect(source.indexOf('{actionError}', first + 1)).toBe(-1);
  const openTag = source.lastIndexOf('<div', first);
  const tag = source.slice(openTag, source.indexOf('>', openTag));
  const match = /class="([^"]*)"/.exec(tag);
  expect(match).not.toBeNull();
  return match![1].split(/\s+/).filter(Boolean);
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

  it('refuses a second {actionError}, which would make the target ambiguous', () => {
    const fixture = '<div class="break-words">{actionError}</div><p>{actionError}</p>';
    expect(() => bannerClasses(fixture)).toThrow(/exactly one \{actionError\}/);
  });
});
