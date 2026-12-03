import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { JSDOM } from 'jsdom';
import AiConfigTestFeedback from './AiConfigTestFeedback.svelte';
import { testResultView, type AiConfigTestResult } from '$lib/ai-config-test';

const base: AiConfigTestResult = {
  ok: true, provider: 'p', model: 'm', endpoint: 'https://e.example', apiStyle: null,
  used: { provider: 'SAVED', model: 'SAVED', endpoint: 'SAVED', apiStyle: 'SAVED', key: 'SAVED' },
  latencyMs: 1, reply: null, error: null,
};
const html = (r: AiConfigTestResult) => render(AiConfigTestFeedback, { props: { result: testResultView(r) } }).body;
const RUN_SENTENCE = 'Run checks that Hadron can call the provider with these settings.';
const CHAT_SENTENCE = 'Chat checks that the model replies by calling a tool, which chat needs.';
const SPLIT_SENTENCE = 'One can pass while the other does not.';

// portal#2868: one parse per rendered result, and every window it opens is
// closed after the test, whether the test passed or failed.
const openWindows: JSDOM['window'][] = [];
// Every close failure afterEach reported, so a test can check which it was.
const closeFailures: AggregateError[] = [];
afterEach(() => {
  // Close every window even if one close throws, then report the failures.
  const errors: unknown[] = [];
  for (const window of openWindows.splice(0)) {
    try { window.close(); } catch (error) { errors.push(error); }
  }
  if (errors.length > 0) {
    const failure = new AggregateError(errors, 'closing a parsed window failed');
    closeFailures.push(failure);
    throw failure;
  }
});
const parse = (h: string) => {
  const dom = new JSDOM(h);
  openWindows.push(dom.window);
  return dom.window;

};
// The overall heading and explanation must occur inside the overall card.
const overallCard = (doc: Document) => {
  const el = doc.querySelector('[data-testid="ai-config-test-overall"]');
  expect(el).not.toBeNull();
  return el!.textContent ?? '';
};
const card = (doc: Document, leg: 'run' | 'chat') => {
  const el = doc.querySelector(`[data-testid="ai-config-test-${leg}"]`);
  expect(el).not.toBeNull();
  return el!;
};
// Any element in the card whose trimmed text is exactly the given text, so a
// wrapper or a p → div change does not break it, but text outside the card does
// not count. #2868 items 4-5 ask for exactly this; it does not require a heading.
const hasExactDescendantText = (el: Element, label: string) =>
  Array.from(el.querySelectorAll('*')).some((child) => child.textContent?.trim() === label);
const SUCCESS_PALETTE = [
  'border-green-300', 'bg-green-50', 'text-green-700',
  'dark:border-green-900', 'dark:bg-green-950/40', 'dark:text-green-300',
];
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
    const document = parse(h).document;
    const o = overallCard(document);
    expect(o).toContain('Test did not fully pass');
    expect(o).toContain(RUN_SENTENCE);
    expect(o).toContain(CHAT_SENTENCE);
    expect(o).toContain(SPLIT_SENTENCE);
    expect(h).toContain('data-testid="ai-config-test-run"');
    expect(h).toContain('data-testid="ai-config-test-chat"');
    expect(hasExactDescendantText(card(document, 'run'), 'Run')).toBe(true);
    expect(hasExactDescendantText(card(document, 'chat'), 'Chat')).toBe(true);
    expect(h).toContain('Works: p / m');
    expect(h).toContain('Failed: the model returned an invalid response.');
  });

  it('both fail: reports one overall result and retains each failure without provider error text', () => {
    const h = html({ ...base, ok: false, error: { code: 'LLM_CALL_FAILED', message: 'SECRET_PROVIDER_TEXT', transient: false }, chat: { status: 'FAIL_TEXT_ONLY' } });
    expect(h).toContain('data-testid="ai-config-test-overall"');
    const document = parse(h).document;
    const o = overallCard(document);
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
    const document = parse(h).document;
    const o = overallCard(document);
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
    const run = card(parse(h).document, 'run');
    expect(hasExactDescendantText(run, 'Run')).toBe(true);
    const classes = Array.from(run.classList);
    expect(classes).toEqual(expect.arrayContaining([
      'border-red-300', 'bg-red-50', 'text-red-700',
      'dark:border-red-900', 'dark:bg-red-950/40', 'dark:text-red-300',
    ]));
    for (const success of SUCCESS_PALETTE) expect(classes).not.toContain(success);
    expect(h).toContain('× This configuration has no key stored. Enter one to test it.');
    expect(h).not.toContain('SECRET_PROVIDER_TEXT');
  });

  it('both pass and single-leg tests do not acquire a failure summary', () => {
    expect(html({ ...base, chat: { status: 'PASS' } })).not.toContain('ai-config-test-overall');
    expect(html({ ...base, chat: null })).not.toContain('ai-config-test-overall');
  });
});

describe('#2868 each parsed window is closed after its test', () => {
  // Each test records the windows it opens; the check runs in afterAll, after
  // the file-level afterEach of whichever tests ran, so any one test can run
  // alone, by name or in a shuffled order.
  const tracked: { closes: number }[] = [];
  let failingTestRan = false;
  let plantedFailure: string | undefined;
  let closeThrowsRecords: { closes: number }[] | undefined;
  const parseTracked = (h: string, closeThrows = false) => {
    const window = parse(h);
    const record = { closes: 0 };
    const close = window.close.bind(window);
    window.close = () => {
      record.closes += 1;
      close();
      if (closeThrows) throw new Error('planted close failure');
    };
    tracked.push(record);
    return record;
  };
  afterAll(() => {
    expect(tracked.map((r) => r.closes)).toEqual(tracked.map(() => 1));
    if (failingTestRan) expect(plantedFailure).toContain('this test is expected to fail');
    if (closeThrowsRecords) {
      // Both windows were opened and closed, and the failure afterEach
      // reported is the planted close, not an unrelated error.
      expect(closeThrowsRecords.map((r) => r.closes)).toEqual([1, 1]);
      expect(closeFailures).toHaveLength(1);
      expect(closeFailures[0].errors.map((e) => (e as Error).message)).toEqual(['planted close failure']);
    }
  });

  it('a passing test opens two windows, still open during the test', () => {
    parseTracked(html(base));
    parseTracked(html({ ...base, chat: { status: 'PASS' } }));
    expect(tracked.slice(-2).map((r) => r.closes)).toEqual([0, 0]);
  });

  // it.fails would also accept an unrelated exception (and would invert a
  // failing check inside the test), so the test records the error it reached
  // and afterAll confirms it was the planted one.
  it.fails('a failing test opens one window', () => {
    failingTestRan = true;
    parseTracked(html(base));
    try {
      expect('planted failure').toBe('this test is expected to fail');
    } catch (error) {
      plantedFailure = (error as Error).message;
      throw error;
    }
  });

  // The first window's close throws; afterEach still closes the second and
  // then fails the test, which it.fails expects. The records live outside the
  // inverted body, so afterAll can check that this test opened both windows
  // and that the planted close is the failure afterEach reported.
  it.fails('a window whose close throws does not stop the others closing', () => {
    closeThrowsRecords = [];
    closeThrowsRecords.push(parseTracked(html(base), true));
    closeThrowsRecords.push(parseTracked(html({ ...base, chat: { status: 'PASS' } })));
  });
});
