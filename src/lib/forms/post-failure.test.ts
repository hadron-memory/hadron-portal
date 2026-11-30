/**
 * portal#2751: one shared answer for a form POST that fails before any ActionResult comes back.
 * Superforms' default `onError` rethrows it before the submit completes (the form stays "submitting",
 * nothing is shown), so every form names its own `onError`; this is the shared one.
 */
import { describe, expect, it } from 'vitest';
import { postFailureOnError, postFailureText } from './post-failure';

const transport = { result: { type: 'error', error: new TypeError('Failed to fetch: https://edge.example/x') } };

describe('postFailureText', () => {
  it('a create names the outcome as unknown and sends the person to check, never an invitation to retry', () => {
    const text = postFailureText({ kind: 'create', what: 'the organization', checkIn: 'your organizations list' });
    expect(text).toContain('confirm');
    expect(text).toContain('your organizations list');
    expect(text).toMatch(/before you try again/i);
    expect(text).not.toMatch(/^please try again|try again\.$/i);
    expect(text).not.toMatch(/failed|could not create|couldn't create/i);
  });

  it('a change may be retried, and still does not claim it failed', () => {
    const text = postFailureText({ kind: 'change', what: 'the link' });
    expect(text).toMatch(/try again/i);
    expect(text).toContain('confirm');
    expect(text).not.toMatch(/failed/i);
  });
});

describe('postFailureOnError', () => {
  it('sets the form message to the form\u2019s own copy and rethrows nothing', () => {
    const seen: unknown[] = [];
    const onError = postFailureOnError({ message: { set: (m) => seen.push(m) }, text: 'Own copy.' });
    expect(() => onError(transport as never)).not.toThrow();
    expect(seen).toEqual([{ type: 'error', text: 'Own copy.' }]);
  });

  it('never shows the transport error\u2019s text', () => {
    const seen: { text: string }[] = [];
    postFailureOnError({ message: { set: (m) => seen.push(m) }, text: 'Own copy.' })(transport as never);
    expect(JSON.stringify(seen)).not.toContain('Failed to fetch');
    expect(JSON.stringify(seen)).not.toContain('edge.example');
  });
});
