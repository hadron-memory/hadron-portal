/**
 * Spec 019 — LLM-judge evaluator for the Tester's `llm-judge` assertion mode.
 *
 * portal#2994: the judge runs on the SERVER (`judgeChatReply`, hadron-server#1418) with the chat's own AI config,
 * against the stored assistant message the turn wrote, by its id. The server runs these same instructions and parsing
 * (its `JUDGE_SYSTEM` / `parseJudgeAnswer`); the portal resolves no key and calls no provider. `parseJudgeResponse`
 * stays as the reference the server's parser was copied from.
 *
 * `evaluated: false` (no numeric score), a FAILED / UNKNOWN judge and a refusal are all `{ score: null }`, which
 * `judgeVerdict` maps to `unevaluated`: the judge produced no score, so there is nothing to compare (#808).
 */
import type { Verdict } from '$lib/server/agent-tester/verdict';
import { gqlClient } from '$lib/server/api';
import { JUDGE_CHAT_REPLY_MUTATION } from '$lib/server/queries';
import { newClientKey } from '$lib/server/llm/agentChatTurn.js';
import { publicChatError, returnedTurnCode } from '$lib/server/llm/chatError.js';
import { t } from '$lib/i18n/t';

export interface JudgeResult {
  /** 0..1 inclusive; null if the judge couldn't be reached or returned non-JSON. */
  score: number | null;
  /** One-sentence rationale; "judge unreachable …" if the call failed. */
  rationale: string;
}

/**
 * Find the first balanced top-level `{...}` block in a string. Skips
 * braces inside string literals (so `"contains \\\"{\\\""` doesn't
 * throw off the depth counter). Returns the substring including
 * braces, or null.
 *
 * Replaces a previous greedy `\{[\s\S]*\}` regex that over-captured
 * across multiple JSON-like objects + intervening prose. (Raised in
 * PR #217 review.)
 */
export function extractFirstJsonObject(text: string): string | null {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start !== -1) return text.slice(start, i + 1);
      if (depth < 0) return null;
    }
  }
  return null;
}

/**
 * Parse a model response. The model is instructed to return ONLY JSON,
 * but real models frequently wrap it in fences or add preamble. Strip
 * common wrappers and parse defensively.
 */
export function parseJudgeResponse(raw: string): JudgeResult {
  let text = raw.trim();

  // Strip Markdown code fences (```json ... ``` or ``` ... ```).
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) text = fenceMatch[1].trim();

  // Extract the first balanced JSON object. Falls back to the raw
  // text if no balanced block is found (covers the clean-JSON path).
  const extracted = extractFirstJsonObject(text);
  if (extracted) text = extracted;

  try {
    const parsed = JSON.parse(text) as { score?: unknown; rationale?: unknown };
    const rationale = typeof parsed.rationale === 'string' && parsed.rationale.trim()
      ? parsed.rationale.trim()
      : '';
    if (typeof parsed.score !== 'number' || !Number.isFinite(parsed.score)) {
      return { score: null, rationale: 'judge unreachable (no numeric score)' };
    }
    const score = Math.min(1, Math.max(0, parsed.score));
    return { score, rationale: rationale || '(no rationale)' };
  } catch {
    return { score: null, rationale: 'judge unreachable (non-JSON response)' };
  }
}

export interface JudgeAgentReplyArgs {
  token: string | null;
  /** The chat the judged reply belongs to. */
  chatId: string;
  /** The turn's `assistantMessageId`: the stored reply the server loads and judges. */
  messageId: string | null;
  criterion: string;
}

interface ServerJudge {
  judgeId: string;
  state: string;
  replayed: boolean;
  evaluated: boolean;
  score: number | null;
  rationale: string | null;
  errorCode: string | null;
}

const unreachable = (code: string): JudgeResult => ({
  score: null,
  rationale: t('agent-chat.judge.unreachable', 'judge unreachable ({code})', { code }),
});

/**
 * Judge a stored reply on the server. Never throws: a refusal, a FAILED / UNKNOWN judge and an answer with no numeric
 * score are all `score: null`, named by a fixed portal code (never the server's prose), so the caller renders
 * `unevaluated` rather than a verdict about the reply. One fresh key per judge; a judge is never re-sent.
 */
export async function judgeAgentReply(args: JudgeAgentReplyArgs): Promise<JudgeResult> {
  const { token, chatId, messageId, criterion } = args;
  if (!messageId) return unreachable('no-reply-id');
  try {
    const { judgeChatReply: j } = await gqlClient(token).request<{ judgeChatReply: ServerJudge }>(JUDGE_CHAT_REPLY_MUTATION, {
      chatId,
      messageId,
      criterion,
      clientKey: newClientKey(),
    });
    if (j.state !== 'APPLIED') return unreachable(returnedTurnCode({ state: j.state, errorCode: j.errorCode, assistantMessageId: null }));
    if (!j.evaluated || typeof j.score !== 'number' || !Number.isFinite(j.score)) {
      return { score: null, rationale: t('agent-chat.judge.no-score', 'judge unreachable (no numeric score)') };
    }
    const rationale = typeof j.rationale === 'string' && j.rationale.trim() ? j.rationale.trim() : '(no rationale)';
    return { score: Math.min(1, Math.max(0, j.score)), rationale };
  } catch (e) {
    return unreachable(publicChatError(e).code);
  }
}

/**
 * Apply the user's threshold to a judge score.
 *
 * - `score >= threshold` → pass
 * - `score < threshold` → fail
 * - `score === null` → **unevaluated** (#808). A null score means the judge
 *   never returned a usable answer — unreachable provider, unsupported model,
 *   non-JSON response. There is no score to compare against the threshold, so
 *   there is no verdict about the reply.
 *
 * This used to return `fail`, on the reasoning that a judge failure must not
 * silently pass. That half was right and still holds: `unevaluated` is not a
 * pass and the UI does not render it as one. What was wrong is the other half —
 * `fail` says the reply was judged and fell short, which sends the user to
 * investigate an agent that was never measured.
 */
export function judgeVerdict(
  result: JudgeResult,
  threshold: number,
): { verdict: Verdict; detail: string } {
  if (result.score === null) {
    return { verdict: 'unevaluated', detail: result.rationale };
  }
  const pass = result.score >= threshold;
  return {
    verdict: pass ? 'pass' : 'fail',
    detail: `score=${result.score.toFixed(2)} ${pass ? '≥' : '<'} ${threshold.toFixed(2)} — ${result.rationale}`,
  };
}
