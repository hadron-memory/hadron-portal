import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { WAITING_QUESTIONS_QUERY } from '$lib/server/queries';
import { answerQuestionAction, retractQuestionAnswerAction } from '$lib/server/questions';
import type { QuestionCardData, QuestionCardView } from '$lib/questions/types';

export { WAITING_QUESTIONS_QUERY };

/** The server serves at most 200 a page (`questions`, hadron-server resolvers.questions.ts); the page shows one page and says so. */
export const WAITING_LIMIT = 200;

/** The App a question's memory belongs to. `appId` set with `app` null is an App the caller may not read, not a memory with none. */
export type WaitingApp = { id: string; name: string | null; urn: string | null };
export type WaitingRow = QuestionCardView & { appId: string | null; app: WaitingApp | null };

/**
 * portal#3091: three outcomes, so the view never reads a refusal or a failure as "nothing is waiting"
 * (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch).
 */
export type WaitingRead = { kind: 'ok'; items: WaitingRow[]; total: number } | { kind: 'too-large' } | { kind: 'failed' };

type Wire = QuestionCardData & { node: { memoryId: string; memory: { id: string; appId: string | null; app: WaitingApp | null } | null } | null };

export async function readWaitingQuestions(
  client: GraphQLClient,
  viewer: { id: string | null; impersonating: boolean },
): Promise<WaitingRead> {
  try {
    const r = await client.request<{ questions: { total: number; items: Wire[] } }>(WAITING_QUESTIONS_QUERY, { limit: WAITING_LIMIT, sort: 'PORTAL_DEFAULT' });
    const items = r.questions.items.map(({ node, ...card }): WaitingRow => ({
      ...card,
      viewerId: viewer.id,
      impersonating: viewer.impersonating,
      appId: node?.memory?.appId ?? null,
      app: node?.memory?.app ?? null,
    }));
    return { kind: 'ok', items, total: r.questions.total };
  } catch (e) {
    if (extractGqlErrorCode(e) === 'QUESTION_LOG_TOO_LARGE_FOR_FILTER') return { kind: 'too-large' };
    console.warn('[waiting-questions] read failed:', e);
    return { kind: 'failed' };
  }
}

type Ctx = Parameters<typeof answerQuestionAction>[0];
const OPTS = { refFromForm: true, returnQuestion: true } as const;
export const answerWaitingQuestion = (ctx: Ctx, client: (token: string) => GraphQLClient) => answerQuestionAction(ctx, client, OPTS);
export const retractWaitingAnswer = (ctx: Ctx, client: (token: string) => GraphQLClient) => retractQuestionAnswerAction(ctx, client, OPTS);
