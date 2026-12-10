import { randomUUID } from 'node:crypto';
import { gqlClient } from '$lib/server/api';
import { RUN_CHAT_TURN_MUTATION } from '$lib/server/queries';
import { ChatError, CHAT_ERROR, returnedTurnCode, type ChatErrorCode } from './chatError.js';

/** Result of a single chat turn surfaced to the frontend. */
export interface ChatTurnResult {
  assistantMessage: string;
  /** portal#2994: the assistant message the turn wrote; the judge's `messageId`. */
  assistantMessageId: string | null;
  /** portal#2994: this answer is the stored turn for a key already used; no model call was made for it. */
  replayed: boolean;
  stageTransitioned: boolean;
  newStageName: string | null;
  conversationHandoff: string | null;
  chatEnded: boolean;
  onTrack: boolean;
  offTrackReason: string | null;
  /** portal#2065: the conversation this turn completed (explicit goal_reached), or null. */
  conversationCompleted: string | null;
  /** portal#2065: this turn returned from a detour. */
  detourReturned: boolean;
  /** portal#2065: the stage name the model asked for that is not one of the conversation's stages; the chat did not move. */
  rejectedNextStage: string | null;
  /** portal#2065: the server dropped this turn's routing edits because a concurrent turn moved the chat. */
  routingSkipped: boolean;
}

/**
 * portal#2994: a turn the server stored the user message for but returned without an applied reply (FAILED, UNKNOWN,
 * still in flight, or an APPLIED replay whose response is gone after encryption). The caller reloads the chat and never
 * re-sends: UNKNOWN may have been answered, and a new send is a new turn and a new spend (hadron-server#1418).
 */
export type ChatTurnOutcome =
  | { kind: 'applied'; turn: ChatTurnResult }
  | { kind: 'saved'; code: ChatErrorCode; message: string; state: string; replayed: boolean };

interface ServerTurn {
  turnId: string;
  state: 'PENDING' | 'RUNNING' | 'APPLIED' | 'FAILED' | 'UNKNOWN';
  replayed: boolean;
  errorCode: string | null;
  assistantMessageId: string | null;
  response: {
    displayMessage: string;
    stageTransitioned: boolean;
    newStageName: string | null;
    conversationHandoff: string | null;
    chatEnded: boolean;
    onTrack: boolean;
    offTrackReason: string | null;
    conversationCompleted: string | null;
    detourReturned: boolean;
    rejectedNextStage: string | null;
    routingSkipped: boolean;
  } | null;
}

/** The server's `clientKey` bounds (hadron-server#1418): 1 to 200 characters. */
export const CLIENT_KEY_MAX = 200;

export function isClientKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= CLIENT_KEY_MAX;
}

/** A fresh key for a turn or a judge the portal itself starts (the Tester). One per call: a new key is a new spend. */
export function newClientKey(): string {
  return randomUUID();
}

/**
 * Run one chat turn on the server (hadron-server#1418, hrn:node:hadronmemory.com:specs:cor:cht:020:01): `runChatTurn`
 * writes the user message, makes the one model call with the chat's own stored-key config and applies the reply. The
 * portal resolves no AI config and calls no provider.
 *
 * Thrown refusals (busy, rate limit, quota, no config, missing chat, bad input) come before the user message is
 * written; they are rethrown for `publicChatError`. A returned FAILED / UNKNOWN is a `saved` outcome, never a throw.
 * The portal sends each key once: a lost answer is recovered by the CALLER sending the same key again.
 */
export async function runChatTurn(args: {
  token: string | null;
  chatId: string;
  userMessage: string;
  clientKey: string;
}): Promise<ChatTurnOutcome> {
  const { token, chatId, userMessage, clientKey } = args;
  const { runChatTurn: t } = await gqlClient(token).request<{ runChatTurn: ServerTurn }>(RUN_CHAT_TURN_MUTATION, {
    chatId,
    userMessage,
    clientKey,
  });

  if (t.state !== 'APPLIED' || t.response === null) {
    const code = returnedTurnCode(t);
    return { kind: 'saved', code, message: CHAT_ERROR[code], state: t.state, replayed: t.replayed === true };
  }

  const r = t.response;
  // portal#2065 B5: routingSkipped is for the log only, never for the reader. Chat id and the flag, no content.
  if (r.routingSkipped === true) {
    console.info('[agent-chat] routingSkipped', JSON.stringify({ chatId, routingSkipped: true }));
  }
  return {
    kind: 'applied',
    turn: {
      assistantMessage: r.displayMessage,
      assistantMessageId: t.assistantMessageId ?? null,
      replayed: t.replayed === true,
      stageTransitioned: r.stageTransitioned,
      newStageName: r.newStageName,
      conversationHandoff: r.conversationHandoff,
      chatEnded: r.chatEnded,
      onTrack: r.onTrack,
      offTrackReason: r.offTrackReason,
      conversationCompleted: r.conversationCompleted ?? null,
      detourReturned: r.detourReturned === true,
      rejectedNextStage: r.rejectedNextStage ?? null,
      routingSkipped: r.routingSkipped === true,
    },
  };
}

/**
 * The Tester's form: a turn it starts itself, with a fresh key, that must apply. A `saved` outcome becomes a
 * `ChatError` with the outcome's own fixed copy, so a run reports why it has no reply.
 */
export async function runTesterTurn(token: string | null, chatId: string, userMessage: string): Promise<ChatTurnResult> {
  const outcome = await runChatTurn({ token, chatId, userMessage, clientKey: newClientKey() });
  if (outcome.kind === 'saved') throw new ChatError(outcome.code);
  return outcome.turn;
}
