/** portal#2234 — what the question card OFFERS: forms and their hidden values, per state. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { applyAction, beginEnhanced, submitEnhanced } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import QuestionCard from './QuestionCard.svelte';
import type { QuestionCardView } from '$lib/questions/types';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetNavigationCalls(); });

const person = (n: string) => ({ id: `id-${n}`, handle: n, name: n.toUpperCase() });
const OPTIONS = ['A', 'B', 'C'].map((key) => ({ key, label: `Option ${key}`, whyChoose: `choose ${key}`, whyNot: key === 'B' ? 'because B' : null, risks: null }));
const base: QuestionCardView = {
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which one?', background: null, whyNow: null,
  priority: 'NORMAL', tier: 'ANSWERED', authorizes: false, state: 'OPEN', answered: false, revSeq: 7, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: null, options: OPTIONS,
  recommendation: { key: 'B', reason: 'B is cheapest', by: { user: null, worker: person('marco'), app: null } }, noRecommendationReason: null,
  answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  viewerId: null, impersonating: false, deciders: [person('holger')], assignee: null, effectiveAssignee: null, askedBy: { user: null, worker: person('marco'), app: null }, withdrawn: null,
};
function mountCard(q: Partial<QuestionCardView>, canAct = true, result: unknown = null, approval: unknown = null) {
  const m = mountComponent(QuestionCard as never, { question: { ...base, ...q }, canAct, result, approval } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}
const forms = (el: HTMLElement) => [...el.querySelectorAll('form')];
const hidden = (f: HTMLFormElement, n: string) => f.querySelector<HTMLInputElement>(`input[type=hidden][name=${n}]`)?.value;

describe('question card', () => {
  it('7: an open question has one form per option, none pre-selected, recommendation shown', () => {
    const el = mountCard({});
    const optionForms = forms(el).filter((f) => f.getAttribute('action') === '?/answerQuestion' && hidden(f, 'optionKey') && !f.querySelector('textarea'));
    expect(optionForms.map((f) => hidden(f, 'optionKey'))).toEqual(['A', 'B', 'C']);
    for (const f of optionForms) {
      expect(hidden(f, 'revision')).toBe('7');
      expect(f.querySelector('button')!.disabled).toBe(false);
    }
    expect(el.querySelector('input:checked, option[selected]')).toBeNull();
    const select = el.querySelector<HTMLSelectElement>('#question-text-option')!;
    expect(select.value).toBe('');
    expect(el.textContent).toContain('Recommended');
    expect(el.textContent).toContain('B is cheapest');
    expect(el.textContent).toContain('Why not');
  });
  it('shows "No recommendation: <reason>" when there is none', () => {
    const el = mountCard({ recommendation: null, noRecommendationReason: 'a genuine toss-up' });
    expect(el.textContent).toContain('No recommendation: a genuine toss-up');
    expect(el.textContent).not.toContain('Recommended');
  });
  it('8: canAct false renders no forms and names the deciders', () => {
    const el = mountCard({ viewerIsDecider: false, viewerMayAnswer: false }, false);
    expect(forms(el)).toHaveLength(0);
    expect(el.querySelector('[data-testid=question-not-allowed]')!.textContent).toContain('HOLGER (@holger)');
  });
  it('8b: a decider who may not act is told why in general terms', () => {
    const el = mountCard({ viewerIsDecider: true, viewerMayAnswer: false }, false);
    expect(el.querySelector('[data-testid=question-not-allowed]')!.textContent).toContain('this session cannot answer');
  });
  it('9: an answered question shows the answer, disables its button, offers undo, lists a retraction', () => {
    const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: person('holger') };
    const retraction = { kind: 'RETRACTION', key: null, text: null, reason: 'misclick', at: '2026-11-18T10:30:00Z', via: 'PORTAL', by: person('holger') };
    const el = mountCard({ state: 'DECIDED', answered: true, answer, answers: [answer, retraction] });
    expect(el.querySelector('[data-testid=question-state]')!.textContent).toBe('Decided');
    expect(el.querySelector('[data-testid=question-answer]')!.textContent).toContain('A: Option A');
    expect(el.querySelector('[data-key=A] button')!.getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('[data-key=B] button')!.getAttribute('aria-disabled')).toBeNull();
    const undo = el.querySelector<HTMLFormElement>('[data-testid=question-undo-form]')!;
    expect(undo.getAttribute('action')).toBe('?/retractQuestionAnswer');
    expect(hidden(undo, 'revision')).toBe('7');
    expect(undo.querySelector<HTMLInputElement>('input[name=reason]')).not.toBeNull();
    const earlier = el.querySelector('[data-testid=question-earlier]')!;
    expect(earlier.textContent).toContain('Earlier entries (1)');
    expect(earlier.textContent).toContain('Taken back');
    expect(earlier.textContent).toContain('misclick');
  });
  it('9b: free text on an answered question offers the change-reason field; on a pending one it does not', () => {
    expect(mountCard({}).querySelector('#question-text-reason')).toBeNull();
    const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: 'x', via: null, by: null };
    expect(mountCard({ state: 'DECIDED', answered: true, answer, answers: [answer] }).querySelector('#question-text-reason')).not.toBeNull();
  });
  it('10: a question with no options has only the free-text form, with no option select', () => {
    const el = mountCard({ options: [], recommendation: null });
    expect(forms(el).filter((f) => f.querySelector('textarea'))).toHaveLength(1);
    expect(el.querySelector('select')).toBeNull();
    expect(el.querySelector('[data-testid=question-options]')).toBeNull();
  });
  it('11: withdrawn and tampered show a notice and no answer forms', () => {
    const w = mountCard({ state: 'WITHDRAWN', withdrawn: { at: '2026-11-18T12:00:00Z', reason: 'moot' } });
    expect(forms(w)).toHaveLength(0);
    expect(w.querySelector('[data-testid=question-withdrawn]')!.textContent).toContain('moot');
    const t = mountCard({ state: 'TAMPERED' });
    expect(forms(t)).toHaveLength(0);
    expect(t.querySelector('[data-testid=question-problem]')).not.toBeNull();
    expect(mountCard({ state: 'UNVERIFIABLE' }).querySelector('[data-testid=question-problem]')).not.toBeNull();
  });
  it('12: background renders as text, never markup', () => {
    const el = mountCard({ background: '<script>alert(1)</script> **bold** <b>x</b>' });
    expect(el.querySelector('script')).toBeNull();
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toContain('<script>alert(1)</script> **bold**');
  });
  it('13: the status and alert regions are in the DOM before any action', () => {
    const el = mountCard({});
    const status = el.querySelector('[role=status]')!;
    const alert = el.querySelector('[role=alert]')!;
    expect(status.textContent).toBe('');
    expect(alert.textContent).toBe('');
  });
  it('shows an action result in the right region', () => {
    expect(mountCard({}, true, { kind: 'answerQuestion', ok: true, message: 'Answered A' }).querySelector('[role=status]')!.textContent).toBe('Answered A');
    expect(mountCard({}, true, { kind: 'answerQuestion', ok: false, error: 'No.' }).querySelector('[role=alert]')!.textContent).toBe('No.');
  });
  it('labels each state once', () => {
    const labels: Record<string, string> = { OPEN: 'Pending', ANSWERED_UNCONFIRMED: 'Answered, not confirmed', STALE: 'Answered, approval out of date', WITHDRAWN: 'Withdrawn', TAMPERED: 'Changed outside Hadron', UNVERIFIABLE: 'Cannot be verified' };
    for (const [state, label] of Object.entries(labels)) {
      expect(mountCard({ state: state as never }).querySelector('[data-testid=question-state]')!.textContent).toBe(label);
    }
  });
  it('no assignee reads "For: any decider"', () => {
    expect(mountCard({}).textContent).toContain('For: any decider');
  });

  const answeredBy = (id: string) => ({ kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: { id, handle: 'x', name: 'X' } });
  it('P2: "Your answer" marks only an answer the viewer gave; another decider\'s says Answered', () => {
    const mine = answeredBy('me');
    const el = mountCard({ viewerId: 'me', answered: true, state: 'DECIDED', answer: mine, answers: [mine] });
    expect(el.querySelector('[data-testid=question-option][data-key=A]')!.textContent).toContain('Your answer');
    const theirs = answeredBy('someone-else');
    const el2 = mountCard({ viewerId: 'me', answered: true, state: 'DECIDED', answer: theirs, answers: [theirs] });
    const a = el2.querySelectorAll('[data-testid=question-option][data-key=A]');
    expect(a[a.length - 1]!.textContent).not.toContain('Your answer');
  });
  it('P2: an asker who is not a decider can withdraw; a stranger cannot; nobody can while impersonating', () => {
    const asker = { user: person('ask'), worker: null, app: null };
    const open = (q: Partial<QuestionCardView>) => mountCard({ viewerIsDecider: false, viewerMayAnswer: false, askedBy: asker, ...q }, false).querySelector('[data-testid=question-withdraw]');
    expect(open({ viewerId: 'id-ask' })).not.toBeNull();
    expect(open({ viewerId: 'id-stranger' })).toBeNull();
    expect(open({ viewerId: 'id-ask', impersonating: true })).toBeNull();
  });
  it('P2: Undo follows the decider, not the answer capability, and is gone while impersonating', () => {
    const a = answeredBy('me');
    const full = { answered: true, state: 'DECIDED' as const, answer: a, answers: [a], viewerId: 'me', viewerMayAnswer: false };
    expect(mountCard(full, false).querySelector('[data-testid=question-undo-form]')).not.toBeNull();
    expect(mountCard({ ...full, impersonating: true }, false).querySelector('[data-testid=question-undo-form]')).toBeNull();
  });
  it('P2: authorizes renders as a plain badge, never the literal value', () => {
    const el = mountCard({ authorizes: true });
    expect(el.textContent).toContain('Authorizes work');
    expect(el.textContent).not.toMatch(/authorizes: true/i);
  });
  it('the heading is "Question <code>" in the card, and names the section', () => {
    const el = mountCard({ code: 'Q7' });
    const h = el.querySelector('#question-card-title')!;
    expect(h.textContent!.trim()).toBe('Question Q7');
    expect(el.querySelector('section')!.getAttribute('aria-labelledby')).toBe('question-card-title');
  });
  it('P2: the priority chip says Urgent, High priority or Low priority, and NORMAL earns none (never the raw enum)', () => {
    const chip = (priority: string) => mountCard({ priority }).querySelector('[data-testid=question-priority]')?.textContent?.trim() ?? null;
    expect(chip('URGENT')).toBe('Urgent');
    expect(chip('HIGH')).toBe('High priority');
    expect(chip('LOW')).toBe('Low priority');
    expect(chip('NORMAL')).toBeNull();
  });
  it('P2: the status and alert regions are always in the DOM and never display:none, so a first message is announced', () => {
    const el = mountCard({});
    for (const id of ['question-status', 'question-error']) {
      const r = el.querySelector(`[data-testid=${id}]`)!;
      expect(r).not.toBeNull();
      expect(r.className).not.toMatch(/(^|\s)(empty:)?hidden(\s|$)/);
    }
    expect(el.querySelector('[data-testid=question-status]')!.getAttribute('role')).toBe('status');
    expect(el.querySelector('[data-testid=question-error]')!.getAttribute('role')).toBe('alert');
  });
  describe('guarded(): one request in flight, and a reload after a stale refusal', () => {
    const optionForm = (el: HTMLElement) => forms(el).find((f) => hidden(f, 'optionKey') === 'A' && !f.querySelector('textarea'))!;
    const flush = () => new Promise((r) => setTimeout(r, 0));
    it('locks every answer button while the request is in flight and frees them after', async () => {
      const el = mountCard({});
      const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('form button[type=submit]')];
      const locked = () => buttons().map((b) => b.getAttribute('aria-disabled') === 'true');
      expect(locked()).not.toContain(true);
      const finish = await beginEnhanced(optionForm(el));
      flushSync();
      expect(locked()).not.toContain(false);
      await finish({ type: 'success', status: 200, data: { kind: 'answerQuestion', ok: true } });
      await flush(); flushSync();
      expect(locked()).not.toContain(true);
    });
    it('a refusal that asks for a reload invalidates the page; one that does not leaves it alone', async () => {
      resetNavigationCalls();
      const el = mountCard({});
      let finish = await beginEnhanced(optionForm(el));
      await finish({ type: 'failure', status: 409, data: { kind: 'answerQuestion', ok: false, error: 'x', reload: true } });
      await flush();
      expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
      finish = await beginEnhanced(optionForm(el));
      await finish({ type: 'failure', status: 403, data: { kind: 'answerQuestion', ok: false, error: 'x', reload: false } });
      await flush();
      expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    });
  });

  describe('approval block (portal#2236)', () => {
    const view = (state: string, canApprove: boolean) => ({ view: { state, tone: 'neutral', approval: null, canApprove }, submitting: false, enhance: () => ({}) });
    const answered = { state: 'ANSWERED_UNCONFIRMED' as const, answered: true, tier: 'APPROVED' };
    const approvalForm = (el: HTMLElement) => forms(el).find((f) => f.getAttribute('action') === '?/approveNode');
    it('shows the Approve form with revision = revSeq and the requirement line', () => {
      const el = mountCard(answered, true, null, view('NOT_APPROVED', true));
      const f = approvalForm(el)!;
      expect(hidden(f, 'revision')).toBe('7');
      expect(hidden(f, '_kind')).toBe('approveNode');
      expect(el.querySelector('[data-testid=question-approval-note]')!.textContent).toBe('The asker requires your approval before it relies on this answer.');
    });
    it('a non-decider sees the badge and no form', () => {
      const el = mountCard({ ...answered, viewerIsDecider: false, viewerMayAnswer: false }, false, null, view('NOT_APPROVED', true));
      expect(el.querySelector('[data-testid=approval-state]')).not.toBeNull();
      expect(approvalForm(el)).toBeUndefined();
    });
    it('an impersonating decider is offered no Approve', () => {
      const el = mountCard({ ...answered, impersonating: true }, true, null, view('NOT_APPROVED', true));
      expect(approvalForm(el)).toBeUndefined();
      expect(el.querySelector('[data-testid=approval-state]')).not.toBeNull();
    });
    it('a non-decider who may answer is offered no Approve', () => {
      const el = mountCard({ ...answered, viewerIsDecider: false, viewerMayAnswer: true }, true, null, view('NOT_APPROVED', true));
      expect(approvalForm(el)).toBeUndefined();
    });
    it('a decider whose answer history is full (viewerMayAnswer false) still gets Approve', () => {
      const el = mountCard({ ...answered, viewerMayAnswer: false }, false, null, view('NOT_APPROVED', true));
      expect(approvalForm(el)).toBeDefined();
    });
    it('no approval prop hides the block in an approvable state', () => {
      const el = mountCard(answered, true, null, null);
      expect(el.querySelector('[data-testid=question-approval]')).toBeNull();
    });
    it('a submitting approval is aria-disabled, never disabled, so the button keeps focus (portal#3134)', () => {
      const el = mountCard(answered, true, null, { ...view('NOT_APPROVED', true), submitting: true });
      const b = el.querySelector<HTMLButtonElement>('[data-testid=approve-revision]')!;
      expect(b.disabled).toBe(false);
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(mountCard(answered, true, null, view('NOT_APPROVED', true)).querySelector('[data-testid=approve-revision]')!.getAttribute('aria-disabled')).toBeNull();
    });
    it('an open question has no approval block', () => {
      const el = mountCard({ tier: 'APPROVED' }, true, null, view('NOT_APPROVED', true));
      expect(el.querySelector('[data-testid=question-approval]')).toBeNull();
    });
    it('a decided question whose revision is approved shows the badge and no button', () => {
      const el = mountCard({ state: 'DECIDED', answered: true, tier: 'APPROVED' }, true, null, view('APPROVED', false));
      expect(el.querySelector('[data-testid=approval-state]')).not.toBeNull();
      expect(el.querySelector('[data-testid=approve-revision]')).toBeNull();
    });
    it('a stale question offers Approve again', () => {
      const el = mountCard({ ...answered, state: 'STALE' }, true, null, view('SUPERSEDED', true));
      expect(approvalForm(el)).toBeDefined();
    });
    it('explains each tier', () => {
      const note = (tier: string) => mountCard({ ...answered, tier }, true, null, view('NOT_APPROVED', true)).querySelector('[data-testid=question-approval-note]')!.textContent;
      expect(note('ANSWERED')).toBe('Optional. The answer already settles this question.');
      expect(note('SIGNED')).toContain('needs a signature');
    });
    describe('portal#2665: the tier pill follows the worked-out state', () => {
      const pillOrNull = (q: Partial<QuestionCardView>) => mountCard(q, true, null, null).querySelector<HTMLElement>('[data-testid=question-tier]');
      // A missing pill fails with a readable assertion, not a TypeError on `null.textContent`.
      const pill = (q: Partial<QuestionCardView>): HTMLElement => {
        const el = pillOrNull(q);
        expect(el, `no tier pill rendered for state=${q.state} tier=${q.tier}`).not.toBeNull();
        return el!;
      };
      it('approved tier: "needs approval" only while ANSWERED_UNCONFIRMED or STALE', () => {
        for (const state of ['ANSWERED_UNCONFIRMED', 'STALE'] as const) {
          const p = pill({ state, answered: true, tier: 'APPROVED' });
          expect(p.textContent).toBe('needs approval');
          expect(p.dataset.needed).toBe('true');
        }
      });
      it('approved tier: DECIDED shows no claim that approval is needed, only the neutral tier', () => {
        const el = mountCard({ state: 'DECIDED', answered: true, tier: 'APPROVED' });
        expect(el.textContent).not.toContain('needs approval');
        const p = el.querySelector<HTMLElement>('[data-testid=question-tier]')!;
        expect(p.dataset.needed).toBe('false');
        expect(el.querySelector('[data-testid=question-state]')!.textContent).toMatch(/decided/i);
      });
      it('the pill returns when an edit makes the decided question stale', () => {
        expect(pill({ state: 'DECIDED', answered: true, tier: 'APPROVED' }).dataset.needed).toBe('false');
        expect(pill({ state: 'STALE', answered: true, tier: 'APPROVED' }).dataset.needed).toBe('true');
      });
      it('approved tier, OPEN: nothing is claimed needed', () => {
        expect(pill({ state: 'OPEN', tier: 'APPROVED' }).dataset.needed).toBe('false');
      });
      it('signed tier: "needs signature" stays until DECIDED, and an approval on the page does not clear it', () => {
        for (const state of ['OPEN', 'ANSWERED_UNCONFIRMED', 'STALE'] as const) {
          const el = mountCard({ state, answered: state !== 'OPEN', tier: 'SIGNED' }, true, null, { view: { state: 'APPROVED', tone: 'neutral', approval: null, canApprove: false }, submitting: false, enhance: () => ({}) });
          expect(el.querySelector('[data-testid=question-tier]')!.textContent).toBe('needs signature');
        }
        expect(pill({ state: 'DECIDED', answered: true, tier: 'SIGNED' }).dataset.needed).toBe('false');
      });
      it('signed tier: a withdrawn, tampered or unverifiable question owes no signature', () => {
        for (const state of ['WITHDRAWN', 'TAMPERED', 'UNVERIFIABLE'] as const) {
          expect(pill({ state, answered: true, tier: 'SIGNED' }).dataset.needed, state).toBe('false');
        }
      });
      it('the answered tier has no pill', () => {
        expect(pillOrNull({ state: 'ANSWERED_UNCONFIRMED', answered: true, tier: 'ANSWERED' })).toBeNull();
      });
    });
    describe('portal#2665: the approve result renders in the card', () => {
      const withResult = (extra: { error?: string; success?: string }) => ({ ...view('NOT_APPROVED', true), ...extra });
      it('shows a refusal inside the approval block, as an alert', () => {
        const el = mountCard(answered, true, null, withResult({ error: 'Only a decider can approve.' }));
        const err = el.querySelector('[data-testid=question-approval]')!.querySelector('[data-testid=question-approval-error]')!;
        expect(err.getAttribute('role')).toBe('alert');
        expect(err.textContent).toBe('Only a decider can approve.');
        expect(el.querySelector('[data-testid=question-approval-success]')!.textContent).toBe('');
      });
      it('shows the success line, without claiming decided', () => {
        const el = mountCard(answered, true, null, withResult({ success: 'Revision 7 approved.' }));
        const ok = el.querySelector('[data-testid=question-approval-success]')!;
        expect(ok.textContent).toBe('Revision 7 approved.');
        expect(ok.textContent).not.toMatch(/decided/i);
        expect(el.querySelector('[data-testid=question-approval-error]')!.textContent).toBe('');
      });
      it('keeps both live regions mounted and empty with no result', () => {
        const el = mountCard(answered, true, null, view('NOT_APPROVED', true));
        expect(el.querySelector('[data-testid=question-approval-error]')!.textContent).toBe('');
        expect(el.querySelector('[data-testid=question-approval-success]')!.textContent).toBe('');
      });
    });
    it('no Sign control exists in any state', () => {
      for (const state of ['OPEN', 'ANSWERED_UNCONFIRMED', 'STALE', 'DECIDED', 'WITHDRAWN'] as const) {
        for (const tier of ['ANSWERED', 'APPROVED', 'SIGNED']) {
          const el = mountCard({ state, tier, answered: state !== 'OPEN' }, true, null, view('NOT_APPROVED', true));
          const controls = [...el.querySelectorAll('button, a, input[type=submit]')].map((c) => (c.textContent ?? '') + ((c as HTMLInputElement).value ?? ''));
          expect(controls.filter((c) => /\bsign/i.test(c))).toEqual([]);
          expect(el.querySelector('form[action*=Signature]')).toBeNull();
        }
      }
    });
  });
});

// portal#3091: the "Waiting on me" page has no node route to name the question, so each form carries its ref.
describe('question card on a page with no node route (portal#3091)', () => {
  it('every form carries the question ref when the page names one, and none when it does not', () => {
    const withRef = mount_({ answered: true, state: 'DECIDED', answer: { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-19T10:00:00Z', via: 'PORTAL', by: { id: 'u', handle: 'h', name: 'H' } } }, 'hrn:node:acme.com:m:q');
    const all = [...withRef.querySelectorAll('form')];
    expect(all.length).toBeGreaterThan(3);
    for (const f of all) expect(f.querySelector<HTMLInputElement>('input[type=hidden][name=ref]')?.value, f.getAttribute('action')!).toBe('hrn:node:acme.com:m:q');
    const without = mount_({}, undefined);
    expect(without.querySelector('input[name=ref]')).toBeNull();
  });
  it('the heading can take focus, so a panel can move it there', () => {
    expect(mount_({}, undefined).querySelector('#question-card-title')!.getAttribute('tabindex')).toBe('-1');
  });
});
function mount_(q: Partial<QuestionCardView>, actionRef: string | undefined) {
  const m = mountComponent(QuestionCard as never, { question: { ...base, ...q }, canAct: true, result: null, approval: null, actionRef } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}

// portal#3111: the card keeps keyboard focus across its own writes. Two things take it: a `disabled` button (the browser
// blurs it) and kit's reset to <body> when a successful action is applied, which the stub's `applyAction` reproduces.
describe('question card keeps keyboard focus across a write (portal#3111)', () => {
  const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: person('holger') };
  const answered: Partial<QuestionCardView> = { state: 'DECIDED', answered: true, revSeq: 8, answer, answers: [answer] };
  const flush = async () => { await new Promise((r) => setTimeout(r, 0)); flushSync(); };
  function mountLive(q: Partial<QuestionCardView> = {}) {
    const props = reactiveProps<Record<string, unknown>>({ question: { ...base, ...q }, canAct: true, result: null, approval: null });
    const m = mountComponent(QuestionCard as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    flushSync();
    return m;
  }
  type M = ReturnType<typeof mountLive>;
  const $ = <T extends HTMLElement = HTMLElement>(m: M, sel: string) => m.target.querySelector<T>(sel)!;
  const heading = (m: M) => $(m, '#question-card-title');
  /** Press the form's button as a keyboard user does, then answer it: a success re-reads and then resets focus, as kit does. */
  async function press(m: M, form: string, outcome: { next?: Partial<QuestionCardView>; failure?: boolean; meanwhile?: () => void; during?: () => void; afterKit?: () => void; from?: string } = {}) {
    const f = $<HTMLFormElement>(m, form);
    const button = f.querySelector<HTMLButtonElement>('button[type=submit]')!;
    (outcome.from ? $<HTMLElement>(m, outcome.from) : button).focus();
    const after = () => { if (outcome.next) m.props.question = { ...base, ...outcome.next }; flushSync(); };
    const finish = await beginEnhanced(f, {
      update: async () => {
        if (outcome.failure) return;
        after();
        outcome.during?.();
        await applyAction({ type: 'success', status: 200, data: {} });
        outcome.afterKit?.();
      },
    });
    flushSync();
    const inFlight = { focused: document.activeElement === button, disabled: button.disabled, ariaDisabled: button.getAttribute('aria-disabled') };
    outcome.meanwhile?.();
    if (outcome.failure) {
      // A refused write that asks for a reload changes the card after the result; `invalidateAll` is recorded, not run.
      await finish({ type: 'failure', status: 409, data: { kind: 'answerQuestion', ok: false, error: 'x', reload: !!outcome.next } });
      after();
    } else await finish({ type: 'success', status: 200, data: { kind: 'answerQuestion', ok: true } });
    await flush();
    return { button, inFlight };
  }
  const OPTION_A = '[data-testid=question-option][data-key=A] form';
  const TEXT = '[data-testid=question-text-form]';
  const UNDO = '[data-testid=question-undo-form]';

  it('once mounted the standing answer\'s button is `aria-disabled` only, so it can hold focus', () => {
    const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: 'x', via: null, by: null };
    const button = mountCard({ state: 'DECIDED', answered: true, answer, answers: [answer] }).querySelector<HTMLButtonElement>('[data-key=A] button')!;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
  });
  it('Answer: the pressed button stays focusable while in flight, and focused once answered', async () => {
    const m = mountLive();
    const { button, inFlight } = await press(m, OPTION_A, { next: answered });
    expect(inFlight).toEqual({ focused: true, disabled: false, ariaDisabled: 'true' });
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
  });
  it('Send answer: focus stays on the button', async () => {
    const m = mountLive();
    const { button, inFlight } = await press(m, TEXT, { next: answered });
    expect(inFlight).toEqual({ focused: true, disabled: false, ariaDisabled: 'true' });
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBeNull();
  });
  it('Undo: its form goes away, so focus moves to the card heading', async () => {
    const m = mountLive(answered);
    const { inFlight } = await press(m, UNDO, { next: { revSeq: 9 } });
    expect(inFlight).toEqual({ focused: true, disabled: false, ariaDisabled: 'true' });
    expect(m.target.querySelector(UNDO)).toBeNull();
    expect(document.activeElement).toBe(heading(m));
  });
  it('Withdraw: its form goes away, so focus moves to the card heading', async () => {
    const m = mountLive();
    $<HTMLDetailsElement>(m, '[data-testid=question-withdraw]').open = true;
    const { inFlight } = await press(m, '[data-testid=question-withdraw] form', { next: { state: 'WITHDRAWN', revSeq: 8 } });
    expect(inFlight).toEqual({ focused: true, disabled: false, ariaDisabled: 'true' });
    expect(document.activeElement).toBe(heading(m));
  });
  it('a refused write keeps focus on the button and the typed text', async () => {
    const m = mountLive();
    const box = $<HTMLTextAreaElement>(m, '#question-text');
    box.value = 'my words';
    const { button, inFlight } = await press(m, TEXT, { failure: true });
    expect(inFlight).toEqual({ focused: true, disabled: false, ariaDisabled: 'true' });
    expect(document.activeElement).toBe(button);
    expect(box.value).toBe('my words');
  });
  it('a refusal whose reload removes the control moves focus to the heading', async () => {
    const m = mountLive();
    await press(m, OPTION_A, { failure: true, next: { state: 'WITHDRAWN', revSeq: 8 } });
    expect(document.activeElement).toBe(heading(m));
  });
  it('leaves focus the reader moved while the write ran, though kit reset it to <body> (portal#3134)', async () => {
    const m = mountLive();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    try {
      await press(m, OPTION_A, { next: answered, meanwhile: () => elsewhere.focus() });
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });
  it('the element the reader moved to is gone after the write: focus goes to the card heading, never <body>', async () => {
    const m = mountLive();
    const doomed = document.body.appendChild(document.createElement('button'));
    try {
      await press(m, OPTION_A, { next: answered, meanwhile: () => doomed.focus(), during: () => doomed.remove() });
      expect(document.activeElement).toBe(heading(m));
    } finally {
      doomed.remove();
    }
  });
  it('the element the reader moved to is disabled after the write: focus goes to the card heading', async () => {
    const m = mountLive();
    const other = document.body.appendChild(document.createElement('button'));
    try {
      await press(m, OPTION_A, { next: answered, meanwhile: () => other.focus(), during: () => { other.disabled = true; } });
      expect(document.activeElement).toBe(heading(m));
    } finally {
      other.remove();
    }
  });
  it('the reader tabbed from Undo to Withdraw: Withdraw keeps focus after Undo succeeds, and nothing is submitted by it', async () => {
    const m = mountLive(answered);
    const withdraw = $<HTMLButtonElement>(m, '[data-testid=question-withdraw] form button[type=submit]');
    $<HTMLDetailsElement>(m, '[data-testid=question-withdraw]').open = true;
    const submits: string[] = [];
    m.target.addEventListener('submit', (e) => submits.push((e.target as HTMLFormElement).getAttribute('action') ?? ''), true);
    await press(m, UNDO, { next: { revSeq: 9 }, meanwhile: () => withdraw.focus() });
    expect(document.activeElement).toBe(withdraw);
    expect(submits).toEqual([]);
    expect(withdraw.getAttribute('aria-pressed')).toBeNull();
  });
  it('a completed press on plain text is the reader leaving: focus stays where they put it (the body)', async () => {
    const m = mountLive();
    await press(m, OPTION_A, { next: answered, meanwhile: () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.body.dispatchEvent(new Event('pointerup', { bubbles: true }));
    } });
    expect(document.activeElement).toBe(document.body);
  });
  it('a touch scroll (pointerdown, then pointercancel) is not the reader leaving: focus returns to the pressed button', async () => {
    const m = mountLive();
    const { button } = await press(m, OPTION_A, { next: answered, meanwhile: () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.body.dispatchEvent(new Event('pointercancel', { bubbles: true }));
    } });
    expect(document.activeElement).toBe(button);
  });
  it('a press that travelled past the slop is a drag, not the reader leaving', async () => {
    const m = mountLive();
    const at = (type: string, x: number) => document.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId: 1, clientX: x, clientY: 0 }));
    const { button } = await press(m, OPTION_A, { next: answered, meanwhile: () => { at('pointerdown', 0); at('pointerup', 80); } });
    expect(document.activeElement).toBe(button);
  });
  it('a tap on the pressed control is not leaving either', async () => {
    const m = mountLive();
    const { button } = await press(m, OPTION_A, { next: answered, meanwhile: () => {
      const b = $(m, `${OPTION_A} button`);
      b.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      b.dispatchEvent(new Event('pointerup', { bubbles: true }));
    } });
    expect(document.activeElement).toBe(button);
  });
  it('Enter in a reason field submits only its own form; focus then lands on the heading when that form is gone', async () => {
    const m = mountLive(answered);
    const submits: string[] = [];
    m.target.addEventListener('submit', (e) => submits.push((e.target as HTMLFormElement).getAttribute('action') ?? ''), true);
    $<HTMLInputElement>(m, '#question-undo-reason').form!.requestSubmit();
    expect(submits).toEqual(['?/retractQuestionAnswer']);
    const { inFlight } = await press(m, UNDO, { next: { revSeq: 9 }, from: '#question-undo-reason' });
    expect(inFlight.disabled).toBe(false);
    expect(document.activeElement).toBe(heading(m));
  });
  it('Enter in a reason field of a form that stays: focus lands on that form\'s button', async () => {
    const m = mountLive(answered);
    const { button } = await press(m, TEXT, { next: { revSeq: 9 }, from: '#question-text-reason' });
    expect(document.activeElement).toBe(button);
  });
  it('the fragment: a stale #id does not take focus after the write, and a deliberate move to it does', async () => {
    const target = document.body.appendChild(document.createElement('div'));
    target.id = 'stale-target'; target.tabIndex = -1;
    history.replaceState(null, '', '#stale-target');
    try {
      const m = mountLive();
      // Kit queues this when it applies the result.
      const stolen = { afterKit: () => { setTimeout(() => target.focus(), 0); } };
      const { button } = await press(m, OPTION_A, { next: answered, ...stolen });
      // The handoff waits one timer tick for kit's, and a press resolves before it.
      await flush(); await flush();
      expect(document.activeElement).toBe(button);
      // The reader followed the in-page link during the write: that move is theirs.
      const m2 = mountLive();
      await press(m2, OPTION_A, { next: answered, meanwhile: () => { window.dispatchEvent(new Event('hashchange')); target.focus(); }, ...stolen });
      await flush(); await flush();
      expect(document.activeElement).toBe(target);
    } finally {
      history.replaceState(null, '', location.pathname);
      target.remove();
    }
  });
  it('a refused write leaves focus where the reader moved it', async () => {
    // Refused only: after a successful action kit itself resets focus to <body>, wherever the reader was.
    const m = mountLive();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    try {
      await press(m, OPTION_A, { failure: true, meanwhile: () => elsewhere.focus() });
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });
  it('a second submit in the same tick, before the buttons say so, is cancelled too', async () => {
    const m = mountLive();
    const first = beginEnhanced($<HTMLFormElement>(m, OPTION_A));
    const second = submitEnhanced($<HTMLFormElement>(m, TEXT));
    expect((await second).cancelled).toBe(true);
    await (await first)({ type: 'success', status: 200, data: {} });
  });
  it('one click sends one request: a second activation while in flight, or of the standing answer, is cancelled', async () => {
    const m = mountLive();
    const first = await beginEnhanced($<HTMLFormElement>(m, OPTION_A));
    flushSync();
    for (const form of [OPTION_A, '[data-testid=question-option][data-key=B] form', TEXT]) {
      expect((await submitEnhanced($<HTMLFormElement>(m, form))).cancelled, form).toBe(true);
    }
    await first({ type: 'success', status: 200, data: {} });
    await flush();
    m.props.question = { ...base, ...answered };
    flushSync();
    expect((await submitEnhanced($<HTMLFormElement>(m, OPTION_A))).cancelled).toBe(true);
    expect((await submitEnhanced($<HTMLFormElement>(m, TEXT))).cancelled).toBe(false);
  });
});
