import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { createRequire } from 'node:module';
import AiConfigTestFeedback from './AiConfigTestFeedback.svelte';
import { testResultView, type AiConfigTestResult } from '$lib/ai-config-test';

const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: { document: Document } };
};

const base: AiConfigTestResult = {
  ok: true, provider: 'p', model: 'm', endpoint: 'https://e.example', apiStyle: null,
  used: { provider: 'SAVED', model: 'SAVED', endpoint: 'SAVED', apiStyle: 'SAVED', key: 'SAVED' },
  latencyMs: 1, reply: null, error: null,
};
const html = (r: AiConfigTestResult) => render(AiConfigTestFeedback, { props: { result: testResultView(r) } }).body;
const RUN_SENTENCE = 'Run checks that Hadron can call the provider with these settings.';
const CHAT_SENTENCE = 'Chat checks that the model replies by calling a tool, which chat needs.';
const SPLIT_SENTENCE = 'One can pass while the other does not.';
// The overall box only: the heading and explanation must sit in it, not merely somewhere on the page.
const overallCard = (h: string) => {
  const card = new JSDOM(h).window.document.querySelector('[data-testid="ai-config-test-overall"]');
  expect(card).not.toBeNull();
  return card!.textContent ?? '';
};
const runCard = (h: string) => {
  const card = new JSDOM(h).window.document.querySelector('[data-testid="ai-config-test-run"]');
  expect(card).not.toBeNull();
  return card!;
};
const expectRunLabel = (h: string) => {
  expect(Array.from(runCard(h).querySelectorAll('p')).some((p) => p.textContent?.trim() === 'Run')).toBe(true);
};
const chatCard = (h: string) => h.slice(h.indexOf('data-testid="ai-config-test-chat"'));

describe('#2217 chat card headline carries the same × as a failed Run card', () => {
  it('a failed chat leg is prefixed, a passed one is not', () => {
    expect(chatCard(html({ ...base, chat: { status: 'FAIL_TEXT_ONLY' } }))).toContain('× Failed: the model answered in text');
    expect(chatCard(html({ ...base, chat: { status: 'PASS' } }))).not.toContain('×');
  });

  it('no chat outcome renders no chat card', () => {
    expect(html({ ...base, chat: null })).not.toContain('ai-config-test-chat');
  });

  it('duplicate detail strings render both', () => {
    const { body } = render(AiConfigTestFeedback, { props: { result: { ok: true, headline: 'h', details: ['same', 'same'] } } });
    expect(body.match(/>same</g)).toHaveLength(2);
  });
});

describe('#2835 a single test explains both Run and Chat checks', () => {
  it('Run passes and Chat fails: reports the overall result and retains both named legs', () => {
    const h = html({ ...base, chat: { status: 'FAIL_MALFORMED' } });
    expect(h).toContain('data-testid="ai-config-test-overall"');
    const o = overallCard(h);
    expect(o).toContain('Test did not fully pass');
    expect(o).toContain(RUN_SENTENCE);
    expect(o).toContain(CHAT_SENTENCE);
    expect(o).toContain(SPLIT_SENTENCE);
    expect(h).toContain('data-testid="ai-config-test-run"');
    expect(h).toContain('data-testid="ai-config-test-chat"');
    expectRunLabel(h);
    expect(h).toContain('>Chat</p>');
    expect(h).toContain('Works: p / m');
    expect(h).toContain('Failed: the model returned an invalid response.');
  });

  it('both fail: reports one overall result and retains each failure without provider error text', () => {
    const h = html({ ...base, ok: false, error: { code: 'LLM_CALL_FAILED', message: 'SECRET_PROVIDER_TEXT', transient: false }, chat: { status: 'FAIL_TEXT_ONLY' } });
    expect(h).toContain('data-testid="ai-config-test-overall"');
    const o = overallCard(h);
    expect(o).toContain('Test failed');
    expect(o).not.toContain('Test did not fully pass');
    expect(o).toContain(RUN_SENTENCE);
    expect(o).toContain(CHAT_SENTENCE);
    expect(o).not.toContain('One can pass while the other does not');
    expect(h).toContain('data-testid="ai-config-test-run"');
    expect(h).toContain('data-testid="ai-config-test-chat"');
    expect(h).toContain('The provider call failed.');
    expect(h).toContain('Failed: the model answered in text instead of using its response tool.');
    expect(h).not.toContain('SECRET_PROVIDER_TEXT');
  });

  it('Run fails and Chat passes: still reports an incomplete test and preserves both outcomes', () => {
    const h = html({ ...base, ok: false, error: { code: 'NO_API_KEY', message: 'SECRET', transient: false }, chat: { status: 'PASS' } });
    const o = overallCard(h);
    expect(o).toContain('Test did not fully pass');
    expect(o).toContain(RUN_SENTENCE);
    expect(o).toContain(CHAT_SENTENCE);
    expect(o).toContain(SPLIT_SENTENCE);
    expect(h).toContain('This configuration has no key stored.');
    expect(h).toContain('Passed: the model returned one valid response.');
    expect(h).not.toContain('SECRET');
  });

  it('a failed Run without Chat retains its single-leg result without the two-leg summary', () => {
    const h = html({ ...base, ok: false, error: { code: 'NO_API_KEY', message: 'SECRET_PROVIDER_TEXT', transient: false }, chat: null });
    expect(h).not.toContain('ai-config-test-overall');
    expect(h).not.toContain('ai-config-test-chat');
    expect(h).toContain('data-testid="ai-config-test-run"');
    expectRunLabel(h);
    expect(Array.from(runCard(h).classList)).toEqual(expect.arrayContaining([
      'border-red-300', 'bg-red-50', 'text-red-700',
      'dark:border-red-900', 'dark:bg-red-950/40', 'dark:text-red-300',
    ]));
    expect(h).toContain('× This configuration has no key stored. Enter one to test it.');
    expect(h).not.toContain('SECRET_PROVIDER_TEXT');
  });

  it('both pass and single-leg tests do not acquire a failure summary', () => {
    expect(html({ ...base, chat: { status: 'PASS' } })).not.toContain('ai-config-test-overall');
    expect(html({ ...base, chat: null })).not.toContain('ai-config-test-overall');
  });
});
