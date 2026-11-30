/**
 * portal#2755 — the error banner must WRAP its text.
 *
 * `actionError` can carry an unbroken `/app/agents/<id>` path or a long URN (the
 * #2740 partial-creation message does), and at 390px an unwrapped banner pushes
 * the page into horizontal scroll. The rule is the same one the scan-signature
 * guard pins: unrestricted text must wrap, never overflow its container.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/routes/app/orgs/[id]/create-chatbot/+page.svelte', 'utf8');

/** Class list of the element that renders `{actionError}`. */
function bannerClasses(): string {
  const at = source.indexOf('{actionError}');
  expect(at).toBeGreaterThan(-1);
  const openTag = source.lastIndexOf('<div', at);
  const tag = source.slice(openTag, source.indexOf('>', openTag));
  const match = /class="([^"]*)"/.exec(tag);
  expect(match).not.toBeNull();
  return match![1];
}

describe('create-chatbot error banner wraps long text', () => {
  it('breaks unbroken strings instead of overflowing', () => {
    expect(bannerClasses()).toMatch(/\b(break-words|break-all|\[overflow-wrap:anywhere\])\b/);
  });

  it('is not width-pinned or clipped', () => {
    expect(bannerClasses()).not.toMatch(/\b(whitespace-nowrap|truncate|shrink-0)\b/);
  });
});
