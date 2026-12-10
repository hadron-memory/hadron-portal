/**
 * portal#916 partial-turn slice, on the server-owned turn (portal#2994, hadron-server#1418).
 *
 * The turn is not atomic on the server: when the authoring gate refuses the extraction, the assistant message was
 * saved and the stage did not advance. Before #2994 the portal read that from a thrown `extensions.partialTurn`
 * marker. `runChatTurn` instead RETURNS the turn as FAILED with the refusal as `errorCode` and the saved reply as
 * `assistantMessageId` (hrn:node:hadronmemory.com:specs:cor:cht:020:01). The saved-reply copy is earned only when the
 * server names that message: the code alone is not evidence a reply was saved.
 *
 * The expected copy is restated here on purpose, independent of chatError.ts.
 */
import { describe, expect, it } from 'vitest';
import { CHAT_ERROR, publicChatError, returnedTurnCode } from './chatError';

const MISSING_COPY =
  "Your message was sent and the reply was saved, but the chat couldn't save the information it collected: this memory accepts that data only from a task-assigned author, and a chat turn doesn't name one. Ask whoever manages the memory. You don't need to send it again.";
const BROKEN_COPY =
  "Your message was sent and the reply was saved, but the information it collected wasn't: the task this memory requires for that data is unavailable. It stays that way until whoever manages the memory repairs it. You don't need to send it again.";

const failed = (errorCode: string | null, assistantMessageId: string | null = 'msg-1', state = 'FAILED') => ({ state, errorCode, assistantMessageId });

describe('returnedTurnCode: a refused reply the server names selects the fixed saved-reply copy', () => {
  it.each([
    ['AUTHORING_ATTESTATION_MISSING', 'partialTurnAttestationMissing', MISSING_COPY],
    ['AUTHOR_TASK_BROKEN', 'partialTurnAuthorTaskBroken', BROKEN_COPY],
  ] as const)('%s with assistantMessageId -> %s, fixed message', (code, portalCode, message) => {
    expect(returnedTurnCode(failed(code))).toBe(portalCode);
    expect(CHAT_ERROR[portalCode]).toBe(message);
  });

  it('EDGE_CONDITION_FAILED with assistantMessageId -> partialTurnEdgeConditionFailed', () => {
    expect(returnedTurnCode(failed('EDGE_CONDITION_FAILED'))).toBe('partialTurnEdgeConditionFailed');
  });
});

describe('returnedTurnCode: nothing else claims a saved reply', () => {
  it.each(['AUTHORING_ATTESTATION_MISSING', 'AUTHOR_TASK_BROKEN', 'EDGE_CONDITION_FAILED'])(
    '%s without assistantMessageId is not-applied, not the saved-reply copy',
    (code) => {
      expect(returnedTurnCode(failed(code, null))).toBe('turnNotApplied');
      expect(returnedTurnCode(failed(code, ''))).toBe('turnNotApplied');
    },
  );

  it.each(['AUTHORING_ATTESTATION_WRONG_TASK', 'AUTHORING_ATTESTATION_STALE', 'SOMETHING_NEW', 'INTERNAL_SERVER_ERROR'])(
    '%s is never a partial turn, even with a saved message',
    (code) => {
      expect(returnedTurnCode(failed(code))).toBe('turnNotApplied');
    },
  );

  it('an UNKNOWN turn with no mapped code may still have been answered', () => {
    expect(returnedTurnCode(failed(null, null, 'UNKNOWN'))).toBe('turnOutcomeUnknown');
  });

  it('a code is matched by own key only, never a prototype name', () => {
    expect(returnedTurnCode(failed('toString'))).toBe('turnNotApplied');
    expect(returnedTurnCode(failed('__proto__'))).toBe('turnNotApplied');
  });

  it('a THROWN refusal carrying the old marker is the generic failed 500: only a returned turn is partial', () => {
    const err = {
      response: { errors: [{ message: 'resolver prose sentinel', extensions: {
        code: 'AUTHORING_ATTESTATION_MISSING',
        partialTurn: { persisted: ['ASSISTANT_MESSAGE'], refused: [{ component: 'EXTRACTION', code: 'AUTHORING_ATTESTATION_MISSING' }], notRun: ['STAGE_PROGRESSION'] },
      } }] },
    };
    expect(publicChatError(err)).toMatchObject({ code: 'failed', status: 500 });
  });
});
