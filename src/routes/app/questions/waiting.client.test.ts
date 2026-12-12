/**
 * portal#3091 — "Waiting on me": the OPEN questions the caller decides, across Apps, answerable in place.
 * Peter's layout: DataTable in the server's order, one card panel under it, the answered row kept for its undo.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { beginEnhanced } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const person = (id: string, name: string) => ({ id, name, handle: name.toLowerCase() });
const OPTIONS = ['A', 'B'].map((key) => ({ key, label: `Option ${key}`, whyChoose: null, whyNot: null, risks: null }));
const row = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', portalUrl: 'https://hadronmemory.com/app/u/hrn:node:acme.com:m:q1', code: 'Q1', title: 'Ship the migration?',
  background: null, whyNow: null, priority: 'URGENT', tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 3,
  viewerIsDecider: true, viewerMayAnswer: true, neededBy: '2026-12-20T10:00:00Z', defaultAction: null, askedAt: '2026-12-10T10:00:00Z', answeredAt: null,
  options: OPTIONS, recommendation: { key: 'B', reason: 'cheapest', by: null }, noRecommendationReason: null, answer: null, answers: [],
  blocks: [], sources: [], specsTouched: [], specsMustChange: [], deciders: [person('u1', 'Ada')], assignee: null, effectiveAssignee: null,
  askedBy: { user: null, worker: { id: 'w1', handle: 'beryl', name: 'Beryl' }, app: null }, withdrawn: null,
  viewerId: 'u1', impersonating: false, appId: 'a1', app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team' },
  ...over,
});
const ok = (items: unknown[], total = items.length) => ({ kind: 'ok', items, total });
const mount = async (waiting: unknown, over: Record<string, unknown> = {}) => {
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data: { waiting, impersonating: null, ...over }, form: null }) as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
};
const text = (m: Mounted<any>) => m.target.textContent!.replace(/\s+/g, ' ');
const bodyRows = (m: Mounted<any>) => [...m.target.querySelectorAll('tbody tr')];
const open = async (m: Mounted<any>, i = 0) => { bodyRows(m)[i].querySelector<HTMLButtonElement>('button[data-testid=waiting-answer]')!.click(); flushSync(); await tick(3); };

describe('rows', () => {
  it('lists the rows in the order the server sent them, with the agreed columns', async () => {
    const m = await mount(ok([row({ id: 'q2', code: 'Q2', title: 'Second' }), row()]));
    const heads = [...m.target.querySelectorAll('thead th')].map((th) => th.textContent!.replace(/[^\p{L} ]/gu, '').trim());
    for (const h of ['Question', 'Priority', 'App', 'Asked by', 'Asked', 'Needed by', 'Recommended']) expect(heads, h).toContain(h);
    expect(bodyRows(m).map((r) => r.textContent!.includes('Second'))).toEqual([true, false]);
  });
  it('names the App, and says "No App" only for a memory that belongs to none', async () => {
    const m = await mount(ok([row(), row({ id: 'q2', app: null, appId: null }), row({ id: 'q3', app: null, appId: 'a9' })]));
    const [a, b, c] = bodyRows(m).map((r) => r.textContent!);
    expect(a).toContain('Team');
    expect(b).toContain('No App');
    expect(c).not.toContain('No App');
  });
  it('marks a question shared with other deciders, never one for the viewer alone', async () => {
    const m = await mount(ok([row({ deciders: [person('u1', 'Ada'), person('u2', 'Bob')] }), row({ id: 'q2' })]));
    expect(bodyRows(m)[0].textContent).toContain('Shared with Bob');
    expect(bodyRows(m)[1].textContent).not.toContain('Shared with');
  });
  it('shows who asked: a person by name and handle only, a worker with its name', async () => {
    const m = await mount(ok([row({ askedBy: { user: person('u-secret-id', 'Cleo'), worker: null, app: null } })]));
    expect(bodyRows(m)[0].textContent).toContain('Cleo');
    expect(bodyRows(m)[0].textContent).not.toContain('u-secret-id');
  });
  it('labels the recommendation and never selects it', async () => {
    const m = await mount(ok([row()]));
    expect(bodyRows(m)[0].textContent).toContain('B: Option B');
    expect(m.target.querySelector('input:checked')).toBeNull();
  });
  it('links the title to the question’s own portalUrl as served', async () => {
    const m = await mount(ok([row()]));
    expect(bodyRows(m)[0].querySelector('a')!.getAttribute('href')).toBe(row().portalUrl);
  });
});

describe('states', () => {
  it('an empty list says nothing is waiting, in a status region that existed before it spoke', async () => {
    const m = await mount(ok([]));
    expect(text(m)).toContain('Nothing is waiting on you.');
    expect(m.target.querySelector('table')).toBeNull();
    expect(m.target.querySelector('[role=status]')!.textContent).toContain('Nothing is waiting on you.');
  });
  it('an impersonated session with no name is never told a user id', async () => {
    const m = await mount(ok([]), { impersonating: 'another user' }); // what the loader sends when it has no name (portal#3131)
    expect(text(m)).toContain('viewing as another user');
  });
  it('a question with no priority says none, not "Normal"', async () => {
    const m = await mount(ok([row({ priority: null })]));
    expect(bodyRows(m)[0].textContent).not.toContain('Normal');
  });
  it('an impersonated session is told why the list is empty', async () => {
    const m = await mount(ok([]), { impersonating: 'Bob' });
    expect(text(m)).toContain('not shown while');
  });
  it('says when there may be more than the 200 the server serves', async () => {
    const items = Array.from({ length: 200 }, (_, i) => row({ id: `q${i}`, code: `Q${i}` }));
    const m = await mount(ok(items, 240));
    expect(text(m)).toContain('Showing the first 200 questions. There may be more.');
    const few = await mount(ok([row()]));
    expect(text(few)).not.toContain('Showing the first 200');
  });
  it('a log too large to filter shows its plain text and no rows, never "nothing is waiting"', async () => {
    const m = await mount({ kind: 'too-large' });
    expect(text(m)).toContain('Too many questions to list');
    expect(text(m)).not.toContain('Nothing is waiting');
    expect(m.target.querySelector('table')).toBeNull();
  });
  it('a failed read is an alert, never an empty list', async () => {
    const m = await mount({ kind: 'failed' });
    expect(m.target.querySelector('[role=alert]')!.textContent).toContain('Couldn’t load');
    expect(text(m)).not.toContain('Nothing is waiting');
  });
});

describe('answering in place', () => {
  it('Answer opens that question’s card in a panel under the table and moves focus to its heading', async () => {
    const m = await mount(ok([row(), row({ id: 'q2', code: 'Q2', title: 'Second' })]));
    expect(m.target.querySelector('[data-testid=question-card]')).toBeNull();
    await open(m, 1);
    const card = m.target.querySelector('[data-testid=question-card]')!;
    expect(card.textContent).toContain('Q2');
    expect(card.closest('section, div')!.compareDocumentPosition(m.target.querySelector('table')!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(document.activeElement).toBe(card.querySelector('#question-card-title'));
  });
  it('every form in the card names the question, since this page has no node route', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const forms = [...m.target.querySelectorAll('[data-testid=question-card] form')];
    expect(forms.length).toBeGreaterThan(1);
    for (const f of forms) expect(f.querySelector<HTMLInputElement>('input[name=ref]')!.value).toBe('hrn:node:acme.com:m:q1');
  });
  it('an answered signed-tier row opens its card to undo, but the card offers no new answer', async () => {
    const m = await mount(ok([row({ tier: 'SIGNED', answered: true, state: 'ANSWERED_UNCONFIRMED' })]));
    await open(m);
    expect(m.target.querySelector('[data-testid=question-options] form')).toBeNull();
    expect(m.target.querySelector('[data-testid=question-text-form]')).toBeNull();
    expect(m.target.querySelector('[data-testid=question-undo-form]')).not.toBeNull();
  });
  it('a signed-tier question offers "Answer on its page" as a link, not an answer control', async () => {
    const m = await mount(ok([row({ tier: 'SIGNED' })]));
    const r = bodyRows(m)[0];
    expect(r.querySelector('button[data-testid=waiting-answer]')).toBeNull();
    const a = [...r.querySelectorAll('a')].find((x) => x.textContent!.includes('Answer on its page'))!;
    expect(a.getAttribute('href')).toBe(row().portalUrl);
  });
  it('the panel offers no Withdraw, even to a decider, and no answer control to a session that cannot answer', async () => {
    const m = await mount(ok([row({ viewerMayAnswer: false })]));
    await open(m);
    expect(m.target.querySelector('[data-testid=question-withdraw]')).toBeNull();
    expect(m.target.querySelector('[data-testid=question-options] form')).toBeNull();
    expect(m.target.querySelector('[data-testid=question-not-allowed]')).not.toBeNull();
  });
  it('a refusal shows on the panel and the row stays', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    m.props.form = { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'Only one of this question’s deciders can do that, acting as themselves.' };
    await tick(3);
    expect(m.target.querySelector('[data-testid=question-error]')!.textContent).toContain('Only one of this question');
    expect(bodyRows(m).length).toBe(1);
  });
  it('an answered row stays on screen, marked answered, with its undo, after a refetch drops it', async () => {
    const m = await mount(ok([row(), row({ id: 'q2', code: 'Q2', title: 'Second' })]));
    await open(m);
    const answered = row({ state: 'DECIDED', answered: true, revSeq: 4, answer: { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-12-12T10:00:00Z', via: 'PORTAL', by: person('u1', 'Ada') } });
    m.props.form = { kind: 'answerQuestion', ok: true, message: 'Answered A', question: answered };
    await tick(3);
    m.props.data = { waiting: ok([row({ id: 'q2', code: 'Q2', title: 'Second' })]), impersonating: null };
    await tick(3);
    expect(bodyRows(m).length).toBe(2);
    expect(bodyRows(m)[0].textContent).toContain('Answered');
    expect(m.target.querySelector('[data-testid=question-undo-form]')).not.toBeNull();
  });
  it('taking the answer back returns the row to the list as an open question', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const answered = row({ state: 'DECIDED', answered: true, revSeq: 4, answer: { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-12-12T10:00:00Z', via: 'PORTAL', by: person('u1', 'Ada') } });
    m.props.form = { kind: 'answerQuestion', ok: true, message: 'Answered A', question: answered };
    await tick(3);
    m.props.data = { waiting: ok([]), impersonating: null };
    await tick(3);
    m.props.form = { kind: 'retractQuestionAnswer', ok: true, message: 'Answer taken back', question: row({ revSeq: 5 }) };
    m.props.data = { waiting: ok([row({ revSeq: 5 })]), impersonating: null };
    await tick(3);
    expect(bodyRows(m).length).toBe(1);
    expect(bodyRows(m)[0].textContent).not.toContain('Answered');
  });
});

/** The order kit really runs a successful post in: `update()` re-reads the page first, and only then applies the result. */
const send = async (m: Mounted<any>, waiting: unknown, result: Record<string, unknown>) => {
  const form = m.target.querySelector<HTMLFormElement>('[data-testid=question-options] form')!;
  form.addEventListener('submit', (e) => e.preventDefault(), { once: true });
  form.requestSubmit();
  const failed = result.ok === false;
  const finish = await beginEnhanced(form, {
    update: async () => {
      if (!failed) { m.props.data = { waiting, impersonating: null }; await tick(3); }
      m.props.form = result;
    },
  });
  return async () => { await finish({ type: failed ? 'failure' : 'success', status: failed ? 409 : 200, data: result }); await tick(4); };
};
const answeredRow = () => row({ state: 'DECIDED', answered: true, revSeq: 4, answer: { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-12-12T10:00:00Z', via: 'PORTAL', by: person('u1', 'Ada') } });
const second = () => row({ id: 'q2', urn: 'hrn:node:acme.com:m:q2', code: 'Q2', title: 'Second' });
const cardText = (m: Mounted<any>) => m.target.querySelector('[data-testid=question-card]')!.textContent!;

describe('the order a real post runs in', () => {
  it('keeps an answered row and its undo when the re-read drops it before the result arrives', async () => {
    const m = await mount(ok([row(), second()]));
    await open(m);
    const finish = await send(m, ok([second()]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() });
    await finish();
    expect(bodyRows(m).length).toBe(2);
    expect(bodyRows(m)[0].textContent).toContain('Answered');
    expect(m.target.querySelector('[data-testid=question-undo-form]')).not.toBeNull();
    expect(text(m)).toContain('1 question');
    // The row itself takes the answered question, not only the mark: its state and its button (QA F8).
    expect(bodyRows(m)[0].textContent).toContain('Decided');
    expect(bodyRows(m)[0].textContent).not.toContain('Pending');
    expect(bodyRows(m)[0].querySelector('[data-testid=waiting-answer]')!.textContent!.trim()).toBe('Open');
  });
  it('says nothing else is waiting, not "0 questions", above the only row once it is answered', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const finish = await send(m, ok([]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() });
    await finish();
    expect(text(m)).toContain('Nothing else is waiting on you.');
    expect(bodyRows(m).length).toBe(1);
  });
  it('keeps the row and shows the refusal when the refused question has left the list', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const finish = await send(m, ok([]), { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'This question was withdrawn.' });
    await finish();
    m.props.data = { waiting: ok([]), impersonating: null };
    await tick(3);
    expect(bodyRows(m).length).toBe(1);
    expect(bodyRows(m)[0].textContent).not.toContain('Answered');
    expect(m.target.querySelector('[data-testid=question-error]')!.textContent).toContain('withdrawn');
  });
  it('never shows a late result on the question opened in the meantime', async () => {
    for (const result of [
      { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'This question changed since you opened it.' },
      { kind: 'answerQuestion', ok: true, ref: row().urn, message: 'Answered A', question: answeredRow() },
    ]) {
      const m = await mount(ok([row(), second()]));
      await open(m, 0);
      const finish = await send(m, ok([second()]), result);
      await open(m, 1);
      await finish();
      expect(cardText(m)).toContain('Q2');
      expect(cardText(m)).not.toContain('changed since');
      expect(cardText(m)).not.toContain('Answered A');
    }
  });
});

describe('one card per question', () => {
  it('never carries text typed for one question to the next', async () => {
    const m = await mount(ok([row(), second()]));
    await open(m, 0);
    const first = m.target.querySelector<HTMLTextAreaElement>('#question-text')!;
    first.value = 'meant only for Q1';
    await open(m, 1);
    expect(m.target.querySelector<HTMLTextAreaElement>('#question-text')!.value).toBe('');
  });
  it('closes from the panel and returns focus to that row’s button, which marks the open row meanwhile', async () => {
    const m = await mount(ok([row(), second()]));
    await open(m, 1);
    expect(bodyRows(m).map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true']);
    m.target.querySelector<HTMLButtonElement>('[data-testid=waiting-close]')!.click();
    flushSync(); await tick(3);
    expect(m.target.querySelector('[data-testid=waiting-panel]')).toBeNull();
    expect(document.activeElement).toBe(bodyRows(m)[1].querySelector('button[data-testid=waiting-answer]'));
  });
  it('a second click on the open row’s button closes the panel, as aria-expanded says', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await open(m);
    expect(m.target.querySelector('[data-testid=waiting-panel]')).toBeNull();
  });
});

/** The same real order for Undo: `update()` re-reads, then the result is applied. `sendFrom` posts whichever card form is named. */
const sendFrom = async (m: Mounted<any>, selector: string, waiting: unknown, result: Record<string, unknown>) => {
  const form = m.target.querySelector<HTMLFormElement>(selector)!;
  form.addEventListener('submit', (e) => e.preventDefault(), { once: true });
  form.querySelector<HTMLButtonElement>('button[type=submit]')!.focus();
  form.requestSubmit();
  const failed = result.ok === false;
  const finish = await beginEnhanced(form, {
    update: async () => {
      if (!failed) { m.props.data = { waiting, impersonating: null }; await tick(3); }
      m.props.form = result;
    },
  });
  return async () => { await finish({ type: failed ? 'failure' : 'success', status: failed ? 409 : 200, data: result }); await tick(4); };
};
/** A refusal as kit runs it: the result is applied first, and a `reload` one then re-reads (`guarded`'s `invalidateAll`). */
const refuse = async (m: Mounted<any>, waiting: unknown, over: Record<string, unknown> = {}) => {
  const finish = await send(m, waiting, { kind: 'answerQuestion', ok: false, ref: row().urn, error: CONFLICT, code: 'NODE_WRITE_CONFLICT', ...over });
  return async () => { await finish(); m.props.data = { waiting, impersonating: null }; await tick(4); };
};
const CONFLICT = 'This question changed since you opened it. It has been reloaded: check it and answer again.';
const rowText = (m: Mounted<any>, i = 0) => bodyRows(m)[i].textContent!.replace(/\s+/g, ' ');
const panelText = (m: Mounted<any>) => m.target.querySelector('[data-testid=waiting-panel]')!.textContent!.replace(/\s+/g, ' ');
const noControls = (m: Mounted<any>) => {
  const panel = m.target.querySelector('[data-testid=waiting-panel]')!;
  expect(panel.querySelector('form')).toBeNull();
  expect(panel.querySelector('textarea, input')).toBeNull();
  expect(panel.querySelector('[data-testid=question-not-allowed]')).toBeNull();
  expect(panel.textContent).not.toContain('Pending');
};

describe('a row that stopped waiting (portal#3109 items 1-2)', () => {
  it('marks a refused row the next read no longer lists, with one notice and no controls', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await (await refuse(m, ok([])))();
    expect(rowText(m)).toContain('No longer waiting');
    expect(rowText(m)).not.toContain('Not saved');
    const button = bodyRows(m)[0].querySelector('[data-testid=waiting-answer]')!;
    expect(button.textContent!.trim()).toBe('Open');
    expect(button.getAttribute('aria-label')).toBe('Open: Ship the migration?');
    expect(panelText(m)).toContain('No longer waiting. Open the question to see what happened.');
    expect(panelText(m)).not.toContain('answer again');
    expect(m.target.querySelector('[data-testid=waiting-panel] a')!.getAttribute('href')).toBe(row().portalUrl);
    noControls(m);
    expect(text(m)).toContain('Nothing else is waiting on you.');
  });
  it('keeps any refusal text other than the conflict, and offers no link the server did not give', async () => {
    const m = await mount(ok([row({ portalUrl: null })]));
    await open(m);
    await (await refuse(m, ok([]), { error: 'This question was withdrawn.', code: 'QUESTION_WITHDRAWN' }))();
    expect(panelText(m)).toContain('This question was withdrawn.');
    // Read with the heading the focus lands on: the notice mounts with its text, so a live region would not announce it.
    const described = m.target.querySelector('#question-card-title')!.getAttribute('aria-describedby')!.split(' ');
    expect(described.map((id) => m.target.querySelector(`#${id}`)!.textContent).join(' ')).toContain('This question was withdrawn.');
    expect(m.target.querySelector('[data-testid=waiting-panel] a')).toBeNull();
    noControls(m);
  });
  it('moves focus to the notice when the card that held it is replaced', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const finish = await refuse(m, ok([]));
    m.target.querySelector<HTMLButtonElement>('[data-testid=question-options] button')!.focus();
    await finish();
    expect(document.activeElement).toBe(m.target.querySelector('#question-card-title'));
  });
  it('marks nothing while the write is in flight', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const finish = await refuse(m, ok([]), { error: 'Only one of its deciders can do that.', code: 'QUESTION_NOT_DECIDER' });
    await finish();
    expect(rowText(m)).toContain('No longer waiting');
    const n = await mount(ok([row()]));
    await open(n);
    await (await refuse(n, ok([row()]), { error: 'Only one of its deciders can do that.', code: 'QUESTION_NOT_DECIDER' }))();
    const second = await refuse(n, ok([]));
    n.props.data = { waiting: ok([]), impersonating: null };
    await tick(3);
    expect(rowText(n)).not.toContain('No longer waiting');
    await second();
    expect(rowText(n)).toContain('No longer waiting');
  });
  it('takes neither a capped nor a failed or too-large read as evidence', async () => {
    for (const read of [ok([], 240), { kind: 'failed' }, { kind: 'too-large' }]) {
      const m = await mount(ok([row()]));
      await open(m);
      await (await refuse(m, read))();
      expect(rowText(m)).not.toContain('No longer waiting');
      expect(rowText(m)).toContain('Not saved');
    }
  });
  it('unmarks a row a later read lists again', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await (await refuse(m, ok([])))();
    m.props.data = { waiting: ok([row({ revSeq: 6 })]), impersonating: null };
    await tick(3);
    expect(rowText(m)).not.toContain('No longer waiting');
    expect(m.target.querySelector('[data-testid=question-card]')).not.toBeNull();
  });
  it('does not mark an accepted answer whose undo is refused', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await (await send(m, ok([]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
    await (await sendFrom(m, '[data-testid=question-undo-form]', ok([]), { kind: 'retractQuestionAnswer', ok: false, ref: row().urn, error: 'There is no answer to take back.' }))();
    expect(rowText(m)).not.toContain('No longer waiting');
    expect(rowText(m)).toContain('Not saved');
  });
});

describe('a refusal that arrives while another question is open (portal#3109 item 3)', () => {
  it('marks its row "Not saved" and still shows the refusal after a second result', async () => {
    const m = await mount(ok([row(), second()]));
    await open(m, 0);
    const finish = await send(m, ok([row(), second()]), { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'Only one of its deciders can do that.' });
    await open(m, 1);
    await finish();
    expect(rowText(m, 0)).toContain('Not saved');
    expect(rowText(m, 1)).not.toContain('Not saved');
    expect(cardText(m)).not.toContain('Only one of its deciders');
    await (await send(m, ok([row()]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: second().urn, question: { ...answeredRow(), id: 'q2', urn: second().urn } }))();
    await open(m, 0);
    expect(m.target.querySelector('[data-testid=question-error]')!.textContent).toContain('Only one of its deciders');
    expect(rowText(m, 0)).toContain('Not saved');
  });
  it('clears the mark and the text when a later write on that question succeeds', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await (await send(m, ok([row()]), { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'Only one of its deciders can do that.' }))();
    expect(rowText(m)).toContain('Not saved');
    await (await send(m, ok([]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
    expect(rowText(m)).not.toContain('Not saved');
    expect(m.target.querySelector('[data-testid=question-error]')!.textContent!.trim()).toBe('');
  });
});

describe('Undo in the order a real post runs (portal#3109 items 4 and 6)', () => {
  const answerFirst = async () => {
    const m = await mount(ok([row(), second()]));
    await open(m);
    await (await send(m, ok([second()]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
    return m;
  };
  const undone = { kind: 'retractQuestionAnswer', ok: true, message: 'Answer taken back', ref: row().urn, question: row({ revSeq: 5 }) };
  it('returns the row to the list as an open question', async () => {
    const m = await answerFirst();
    await (await sendFrom(m, '[data-testid=question-undo-form]', ok([row({ revSeq: 5 }), second()]), undone))();
    expect(bodyRows(m).length).toBe(2);
    expect(rowText(m)).not.toContain('Answered');
    expect(bodyRows(m)[0].querySelector('[data-testid=waiting-answer]')!.textContent!.trim()).toBe('Answer');
  });
  it('drops a row the re-read no longer lists and leaves focus on the page heading', async () => {
    const m = await answerFirst();
    await (await sendFrom(m, '[data-testid=question-undo-form]', ok([second()]), undone))();
    expect(bodyRows(m).length).toBe(1);
    expect(m.target.querySelector('[data-testid=waiting-panel]')).toBeNull();
    expect(document.activeElement).toBe(m.target.querySelector('h1'));
  });
});

describe('a late result (portal#3109 item 6)', () => {
  it('appears when its question is reopened', async () => {
    const m = await mount(ok([row(), second()]));
    await open(m, 0);
    const finish = await send(m, ok([second()]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() });
    await open(m, 1);
    await finish();
    await open(m, 0);
    expect(m.target.querySelector('[data-testid=question-status]')!.textContent).toContain('Answered A');
  });
});

describe('the answered mark (portal#3109 item 7)', () => {
  it('says "Answered" once in the two states whose label already says it, and keeps the state elsewhere', async () => {
    for (const [state, label] of [['ANSWERED_UNCONFIRMED', 'Answered, not confirmed'], ['STALE', 'Answered, approval out of date'], ['DECIDED', 'Decided']]) {
      const m = await mount(ok([row()]));
      await open(m);
      await (await send(m, ok([]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: { ...answeredRow(), state } }))();
      expect(rowText(m)).toContain(label);
      expect(rowText(m).match(/Answered/g)?.length, state).toBe(1);
    }
  });
});

describe('writes still out, and reads that say nothing (portal#3109)', () => {
  const NOT_DECIDER = 'Only one of its deciders can do that.';
  it('does not count a press the card refused as a second write', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const finish = await refuse(m, ok([]));
    await tick(2);
    const form = m.target.querySelector<HTMLFormElement>('[data-testid=question-options] form')!;
    await expect(beginEnhanced(form)).rejects.toThrow('no result handler');
    await finish();
    expect(rowText(m)).toContain('No longer waiting');
  });
  it('shows the refusal after two submits on one card before it re-renders', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    // Nothing is `aria-disabled` yet, so only the card's own `focus.pending` stands between the second submit and a request.
    const forms = [...m.target.querySelectorAll<HTMLFormElement>('[data-testid=question-options] form')];
    for (const f of forms) f.addEventListener('submit', (e) => e.preventDefault(), { once: true });
    forms[0].requestSubmit();
    const first = beginEnhanced(forms[0]);
    forms[1].requestSubmit();
    const second = beginEnhanced(forms[1]);
    await expect(second).rejects.toThrow('no result handler');
    const finish = await first;
    const result = { kind: 'answerQuestion', ok: false, ref: row().urn, error: 'Only one of its deciders can do that.' };
    m.props.form = result;
    await finish({ type: 'failure', status: 403, data: result });
    await tick(4);
    expect(m.target.querySelector('[data-testid=question-error]')!.textContent).toContain('Only one of its deciders');
  });
  it('does not count a submit that starts no request', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const form = m.target.querySelector<HTMLFormElement>('[data-testid=question-options] form')!;
    form.addEventListener('submit', (e) => e.preventDefault(), { once: true });
    form.requestSubmit();
    await (await refuse(m, ok([])))();
    expect(rowText(m)).toContain('No longer waiting');
  });
  it('settles a write that fails in transport, so a retry is judged on its own answer', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const form = m.target.querySelector<HTMLFormElement>('[data-testid=question-options] form')!;
    form.addEventListener('submit', (e) => e.preventDefault(), { once: true });
    form.requestSubmit();
    const lost = await beginEnhanced(form);
    await lost({ type: 'error', error: new Error('offline') } as never);
    await tick(4);
    await (await refuse(m, ok([])))();
    expect(rowText(m)).toContain('No longer waiting');
  });
  it('holds a kept refusal back while the question is sending again, so a repeat is announced', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const said = () => m.target.querySelector('[data-testid=question-error]')!.textContent!.trim();
    const result = { kind: 'answerQuestion', ok: false, ref: row().urn, error: NOT_DECIDER };
    await (await send(m, ok([row()]), result))();
    expect(said()).toBe(NOT_DECIDER);
    const finish = await send(m, ok([row()]), result);
    await tick(2);
    expect(said()).toBe('');
    expect(rowText(m)).toContain('Not saved');
    await finish();
    expect(said()).toBe(NOT_DECIDER);
  });
  it('keeps an undone row a capped re-read leaves out, since it may be past the cap', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    const others = Array.from({ length: 200 }, (_, i) => row({ id: `o${i}`, urn: `hrn:node:acme.com:m:o${i}`, code: `O${i}` }));
    await (await send(m, ok(others, 240), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
    await (await sendFrom(m, '[data-testid=question-undo-form]', ok(others, 240), { kind: 'retractQuestionAnswer', ok: true, message: 'Answer taken back', ref: row().urn, question: row({ revSeq: 5 }) }))();
    expect(bodyRows(m).length).toBe(201);
    expect(m.target.querySelector('[data-testid=waiting-panel]')).not.toBeNull();
    expect(rowText(m)).not.toContain('Answered');
  });
  describe('an undone row that reads cannot yet speak for', () => {
    const others = Array.from({ length: 200 }, (_, i) => row({ id: `o${i}`, urn: `hrn:node:acme.com:m:o${i}`, code: `O${i}` }));
    const reread = async (m: Mounted<any>, waiting: unknown) => { m.props.data = { waiting, impersonating: null }; await tick(4); };
    const mine = (m: Mounted<any>) => m.target.querySelectorAll(`[data-testid=waiting-answer][data-question-id="${row().id}"]`).length;
    const undoneOnCappedRead = async () => {
      const m = await mount(ok([row()]));
      await open(m);
      await (await send(m, ok(others, 240), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
      await (await sendFrom(m, '[data-testid=question-undo-form]', ok(others, 240), { kind: 'retractQuestionAnswer', ok: true, message: 'Answer taken back', ref: row().urn, question: row({ revSeq: 5 }) }))();
      return m;
    };
    it('stays through later capped, failed and too-large reads', async () => {
      const m = await undoneOnCappedRead();
      await reread(m, ok([...others], 240));
      expect(mine(m)).toBe(1);
      for (const read of [{ kind: 'failed' }, { kind: 'too-large' }]) {
        await reread(m, read);
        await reread(m, ok([...others], 240));
        expect(mine(m)).toBe(1);
      }
    });
    it('leaves once a read of the whole list leaves it out', async () => {
      const m = await undoneOnCappedRead();
      await reread(m, ok([...others], 240));
      await reread(m, ok([second()]));
      expect(mine(m)).toBe(0);
      await reread(m, ok([...others], 240));
      expect(mine(m)).toBe(0);
    });
    it('is handed back to the reads once one lists it', async () => {
      const m = await undoneOnCappedRead();
      await reread(m, ok([row({ revSeq: 5 }), ...others], 240));
      expect(mine(m)).toBe(1);
      // Held no longer: like any other row, a capped read that leaves it out takes it off the page.
      await reread(m, ok([...others], 240));
      expect(mine(m)).toBe(0);
    });
    it('is kept and marked like any tried row when a later answer to it is refused', async () => {
      const m = await undoneOnCappedRead();
      await (await refuse(m, ok([])))();
      expect(rowText(m)).toContain('No longer waiting');
    });
  });
  it('keeps an undone row when the re-read failed', async () => {
    const m = await mount(ok([row()]));
    await open(m);
    await (await send(m, ok([]), { kind: 'answerQuestion', ok: true, message: 'Answered A', ref: row().urn, question: answeredRow() }))();
    await (await sendFrom(m, '[data-testid=question-undo-form]', { kind: 'failed' }, { kind: 'retractQuestionAnswer', ok: true, message: 'Answer taken back', ref: row().urn, question: row({ revSeq: 5 }) }))();
    expect(bodyRows(m).length).toBe(1);
  });
});
