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

/** Class tokens of the element that renders `{actionError}`. */
function bannerClasses(): string[] {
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
    const classes = bannerClasses();
    expect(classes.some((c) => WRAPPING.includes(c))).toBe(true);
  });

  it('is not width-pinned or clipped', () => {
    const classes = bannerClasses();
    expect(clipping(classes)).toEqual([]);
  });
});

describe('clipping() sees variant and important forms of a non-wrapping class', () => {
  it.each(['truncate', 'max-sm:truncate', 'sm:whitespace-nowrap', '!truncate', 'md:!shrink-0'])(
    'flags %s',
    (token) => {
      expect(clipping(['break-words', token])).toEqual([token]);
    },
  );

  it('leaves wrapping and unrelated classes alone', () => {
    expect(clipping(['break-words', 'sm:px-4', 'whitespace-pre-wrap', 'text-sm'])).toEqual([]);
  });
});
