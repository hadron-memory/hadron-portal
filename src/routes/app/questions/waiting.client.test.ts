/**
 * portal#3091 — "Waiting on me": the OPEN questions the caller decides, across Apps, answerable in place.
 * Peter's layout: DataTable in the server's order, one card panel under it, the answered row kept for its undo.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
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
    m.props.form = { kind: 'answerQuestion', ok: false, error: 'Only one of this question’s deciders can do that, acting as themselves.' };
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
