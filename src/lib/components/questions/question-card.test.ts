/** portal#3111 — what the server renders, before the card's script runs. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import QuestionCard from './QuestionCard.svelte';
import type { QuestionCardView } from '$lib/questions/types';

const answer = { kind: 'ANSWER', key: 'A', text: null, reason: null, at: '2026-11-18T11:00:00Z', via: 'PORTAL', by: null };
const question: QuestionCardView = {
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which one?', background: null, whyNow: null,
  priority: 'NORMAL', tier: 'ANSWERED', authorizes: false, state: 'DECIDED', answered: true, revSeq: 7, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: null, answeredAt: null,
  options: ['A', 'B'].map((key) => ({ key, label: `Option ${key}`, whyChoose: null, whyNot: null, risks: null })),
  recommendation: null, noRecommendationReason: null, answer, answers: [answer], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  viewerId: null, impersonating: false, deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null,
};

/** The opening tag of the submit button in one option's row of the server's HTML. */
const optionButton = (html: string, key: string) =>
  html.slice(html.indexOf(`data-key="${key}"`)).match(/<button type="submit"[^>]*>/)![0];

describe('question card, server render', () => {
  it('the standing answer cannot be posted again before hydration: its button is `disabled` in the HTML', () => {
    const { body } = render(QuestionCard, { props: { question, canAct: true } });
    // `aria-disabled` does not stop a native form post, and the submit's own check is not running yet.
    expect(optionButton(body, 'A')).toMatch(/\sdisabled(=""|\s|>)/);
    expect(optionButton(body, 'B')).not.toMatch(/\sdisabled(=""|\s|>)/);
  });
});
