/**
 * portal#2751: one shared answer for a form POST that fails before any ActionResult comes back.
 * Superforms' default `onError` rethrows it before the submit completes (the form stays "submitting",
 * nothing is shown), so every form names its own `onError`; this is the shared one.
 */
import { describe, expect, it } from 'vitest';
import { postFailureOnError, postFailureText, unconfirmedPostText } from './post-failure';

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
    const text = postFailureText({ kind: 'change', what: 'the link was removed' });
    expect(text).toMatch(/try again/i);
    expect(text).toContain('confirm');
    expect(text).not.toMatch(/failed/i);
  });
});

describe('postFailureText for a send', () => {
  it('says the outcome is unknown and warns a second send may be delivered twice, with no invitation to retry', () => {
    const text = postFailureText({ kind: 'send', what: 'your message was sent' });
    expect(text).toContain("We couldn't confirm that your message was sent.");
    expect(text).toContain('Sending it again may deliver it twice.');
    expect(text).not.toMatch(/try again/i);
  });
});

describe('postFailureOnError', () => {
  it('sets the form message to the form\u2019s own copy and rethrows nothing', () => {
    const seen: unknown[] = [];
    const onError = postFailureOnError(() => ({ set: (m) => seen.push(m) }), 'Own copy.');
    expect(() => onError(transport as never)).not.toThrow();
    expect(seen).toEqual([{ type: 'error', text: 'Own copy.', unconfirmed: true }]);
  });

  it('never shows the transport error\u2019s text', () => {
    const seen: { text: string }[] = [];
    postFailureOnError(() => ({ set: (m) => seen.push(m) }), 'Own copy.')(transport as never);
    expect(JSON.stringify(seen)).not.toContain('Failed to fetch');
    expect(JSON.stringify(seen)).not.toContain('edge.example');
  });
});

describe('unconfirmedPostText', () => {
  it('returns the text of an unconfirmed message', () => {
    expect(unconfirmedPostText({ type: 'error', text: 'Own copy.', unconfirmed: true })).toBe('Own copy.');
  });

  it('is null for an answered failure, a success and an empty message, so scopedActionError keeps those', () => {
    expect(unconfirmedPostText({ type: 'error', text: 'The server said no.' })).toBeNull();
    expect(unconfirmedPostText({ type: 'success', text: 'Saved.', unconfirmed: true } as never)).toBeNull();
    expect(unconfirmedPostText(null)).toBeNull();
  });
});
