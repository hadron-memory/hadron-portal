import { redirect } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { signinRedirectFor } from '$lib/server/session-action-guard';
import { answerWaitingQuestion, readWaitingQuestions, retractWaitingAnswer } from '$lib/server/waiting-questions';
import type { Actions, PageServerLoad } from './$types';

/**
 * portal#3091 — "Waiting on me": the OPEN questions the caller decides, across Apps. One read, as the caller; the server decides
 * which questions that is and returns none to an impersonated session, so the page adds no gate of its own and holds no cache.
 * Answer and undo post here with the question's ref in the form (there is no node route), and hand the updated question back
 * so the page can keep an answered row on screen. Withdraw and approve are not offered here.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.token) throw redirect(303, signinRedirectFor(url));
  const waiting = await readWaitingQuestions(gqlClient(locals.token), { id: locals.user?.id ?? null, impersonating: !!locals.impersonation });
  return {
    waiting,
    // Empty when the session carries neither: the page then says "another user", never an id.
    impersonating: locals.impersonation ? (locals.user?.name ?? locals.user?.email ?? '') : null,
  };
};

export const actions: Actions = {
  answerQuestion: (ev) => answerWaitingQuestion(ev, gqlClient),
  retractQuestionAnswer: (ev) => retractWaitingAnswer(ev, gqlClient),
};
