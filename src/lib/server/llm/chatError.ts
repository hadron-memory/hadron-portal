import { t } from '$lib/i18n/t';
import { extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';

/** Only these fixed messages may cross the chat API boundary. Never retain a raw cause. */
export const CHAT_ERROR = {
  // portal#1963 (hadron-server#3957): the server refused the chat's AI config choice (another App's, deleted, or
  // unknown: one answer for all three). Fixed copy only; the id is never echoed.
  configChoiceUnavailable: t('agent-chat.error.config-choice-unavailable', "That AI config isn't available for this chat any more. Pick another one and send again."),
  llmFailed: t('agent-chat.error.llm-failed', 'The AI turn could not be completed. Check the provider configuration and try again.'),
  // portal#1665 — the server's closed set of boot-prompt refusals (hrn:node:hadronmemory.com:specs:cor:agt:040:10). One fixed message each.
  // None says which level (Agent, App or worker) decides, and none promises that approving the Agent's own
  // prompt fixes it: the deciding pointer may be the App's. A retry can work once someone legitimately sets up
  // or approves a prompt, so the copy says "until they do", never "can never run".
  bootPromptNotSet: t('agent-chat.error.boot-prompt-not-set', "This Agent has no boot prompt set up, so the chat can't run. Whoever manages the Agent or this App has to set one up. Trying again won't help until they do."),
  bootPromptTargetDeleted: t('agent-chat.error.boot-prompt-target-deleted', "This Agent's boot prompt was removed, so the chat can't run until whoever manages it sets a new one. Trying again won't help until they do."),
  bootPromptNotApproved: t('agent-chat.error.boot-prompt-not-approved', "No approved version of this Agent's boot prompt is available here, so the chat can't run until whoever manages it approves one. Trying again won't help until they do."),
  // Defensive until hadron-server#1614: nothing can return it while signing is not required.
  bootPromptNotSigned: t('agent-chat.error.boot-prompt-not-signed', "No signed version of this Agent's boot prompt is available here, so the chat can't run until whoever manages it signs one. Trying again won't help until they do."),
  // Defensive: a bind or a run raises it; the chat path excludes it (server serve.ts).
  bootPromptRecordedRevisionDeleted: t('agent-chat.error.boot-prompt-recorded-revision-deleted', "The boot prompt version this conversation was given has been deleted, so it can't continue. Start a new chat."),
  // portal#1786 (hadron-server#3626): a personal App's owner stopped qualifying for its ORGANIZATION-visible Agent.
  // No route back is promised: rejoining doesn't help if the Agent's visibility narrowed, and none is known
  // from a revoked subscription. Nor does it imply that a reload helps.
  bootPromptInstallLicenseInactive: t('agent-chat.error.boot-prompt-install-license-inactive', "The owner of this App no longer qualifies to use this organization Agent, so the chat can't run. Trying again won't help."),
  // portal#916 — the reply was saved but the extraction was refused (hadron-server#3514). portal#2994: chosen only when
  // the server's turn returns FAILED with that errorCode AND names the saved assistant message (see returnedTurnCode);
  // never names a task, revision, rule or config.
  partialTurnAttestationMissing: t('agent-chat.error.partial-turn-attestation-missing', "Your message was sent and the reply was saved, but the chat couldn't save the information it collected: this memory accepts that data only from a task-assigned author, and a chat turn doesn't name one. Ask whoever manages the memory. You don't need to send it again."),
  partialTurnAuthorTaskBroken: t('agent-chat.error.partial-turn-author-task-broken', "Your message was sent and the reply was saved, but the information it collected wasn't: the task this memory requires for that data is unavailable. It stays that way until whoever manages the memory repairs it. You don't need to send it again."),
  // portal#2065 B3: routing was refused (EDGE_CONDITION_FAILED) after the reply was saved. One fixed copy; never the
  // condition, rule or fact text. UX owns the wording at the design step.
  partialTurnEdgeConditionFailed: t('agent-chat.error.partial-turn-edge-condition-failed', "Your message was sent and the reply was saved, but the chat couldn't move on to the next step. You can keep chatting; there is no need to send it again."),
  // portal#2065 B4 (hadron-server#4039 B3): startChat refused with ENTRY_CONDITION_FAILED. One fixed message per messageId;
  // nothing from `detail` is shown, and an unknown id gets the generic one.
  startMemoryEncryptedNoKey: t('agent-chat.error.start-memory-encrypted-no-key', "This chat can't start because the memory it reads is encrypted and this session has no key for it. Ask whoever set up this agent to fix it."),
  startMemoryUnreadable: t('agent-chat.error.start-memory-unreadable', "This chat can't start because the memory it reads can't be read right now. Ask whoever set up this agent to fix it."),
  startInvalidCondition: t('agent-chat.error.start-invalid-condition', "This chat can't start because its first conversation's start condition can't be checked. Ask whoever set up this agent to fix it."),
  startTypeMismatch: t('agent-chat.error.start-type-mismatch', "This chat can't start because the information its start condition checks isn't in the form it expects. Ask whoever set up this agent to fix it."),
  startUnavailable: t('agent-chat.error.start-unavailable', "This chat can't start right now."),
  // portal#2683 (hadron-server#5394, hrn:node:hadronmemory.com:specs:cor:cht:010:02): startChat refused with
  // CHAT_APP_NOT_IDENTIFIED. The server never searches for an App, so a start must name one. Fixed copy, no ids.
  appNotIdentified: t('agent-chat.error.app-not-identified', "This chat can't start because it isn't tied to an App. Open it from an App that installs this Agent and try again."),
  // portal#2994 (hadron-server#1418): refusals of the server-owned turn and judge, judged BEFORE the user message is
  // written, so nothing was stored and the same message may be sent again. Fixed copy only; the server's prose never
  // crosses. Decision A (Bennett, 2026-12-05): a chat the server will not run is refused, with no portal fallback.
  turnBusy: t('agent-chat.error.turn-busy', 'Another reply in this chat is still being written. Wait for it to finish, then send again.'),
  rateLimited: t('agent-chat.error.rate-limited', "You've sent too many messages in the last minute. Wait a moment, then send again."),
  quotaExceeded: t('agent-chat.error.quota-exceeded', "This App's AI allowance for today is used up, so nothing was sent. Try again tomorrow, or ask whoever manages the App."),
  noServerConfig: t('agent-chat.error.no-server-config', "This chat can't run. Chats run only in an organization's App, for an Agent no person owns, with an AI config that has its own key. Ask whoever manages the App or the Agent."),
  chatNotFound: t('agent-chat.error.chat-not-found', "This chat isn't available to you. It may have been deleted, or you may no longer have access to it."),
  messageTooLong: t('agent-chat.error.message-too-long', 'Your message is too long. Keep it under 8,000 characters and send again.'),
  criterionTooLong: t('agent-chat.error.criterion-too-long', 'The criterion is too long to judge. Keep it under 2,000 characters.'),
  replyTooLong: t('agent-chat.error.reply-too-long', 'The reply is too long to judge: it is over 8,000 characters.'),
  // portal#2994: a turn the server RETURNED as FAILED or UNKNOWN. The user message is already stored, so the chat reloads
  // and the message is never put back in the input (a resend would store it twice). A new send is a new turn and a new spend.
  turnLlmFailed: t('agent-chat.error.turn-llm-failed', 'Your message was saved, but the AI provider refused the call, so there is no reply. Send another message to try again.'),
  turnOutcomeUnknown: t('agent-chat.error.turn-outcome-unknown', "Your message was saved, but the AI didn't answer in time and may still have replied. Reload the chat before you send anything else."),
  turnInvalidResponse: t('agent-chat.error.turn-invalid-response', "Your message was saved, but the AI's answer couldn't be used, so there is no reply. Send another message to try again."),
  turnQuotaExceeded: t('agent-chat.error.turn-quota-exceeded', "Your message was saved, but this App's AI allowance for today ran out before the reply. Try again tomorrow, or ask whoever manages the App."),
  turnDeadline: t('agent-chat.error.turn-deadline', 'Your message was saved, but the turn ran out of time before the AI was called. Send another message to try again.'),
  turnAbandoned: t('agent-chat.error.turn-abandoned', 'Your message was saved, but the turn stopped before it finished and may not have a reply. Reload the chat before you send anything else.'),
  turnNotApplied: t('agent-chat.error.turn-not-applied', "Your message was saved, but the reply couldn't be added to the chat. Send another message to try again."),
  turnInFlight: t('agent-chat.error.turn-in-flight', 'Your message was saved and the reply is still being written. Reload the chat in a moment.'),
  turnReload: t('agent-chat.error.turn-reload', 'Your message was sent and the reply was saved. Reload the chat to see it.'),
  pageOutdated: t('agent-chat.error.page-outdated', 'This page is out of date. Reload it, then send your message again.'),
  failed: t('agent-chat.error.failed', 'Chat request failed. Please try again.'),
} as const;

export type ChatErrorCode = keyof typeof CHAT_ERROR;

export class ChatError extends Error {
  constructor(readonly code: ChatErrorCode) {
    super(CHAT_ERROR[code]);
    this.name = 'ChatError';
  }
}

/** Server `extensions.code` -> portal code. Keyed on the code alone, never on message text. */
const BOOT_PROMPT_REFUSALS: Readonly<Record<string, ChatErrorCode>> = {
  BOOT_PROMPT_NOT_SET: 'bootPromptNotSet',
  BOOT_PROMPT_TARGET_DELETED: 'bootPromptTargetDeleted',
  BOOT_PROMPT_NOT_APPROVED: 'bootPromptNotApproved',
  BOOT_PROMPT_NOT_SIGNED: 'bootPromptNotSigned',
  BOOT_PROMPT_RECORDED_REVISION_DELETED: 'bootPromptRecordedRevisionDeleted',
  BOOT_PROMPT_INSTALL_LICENSE_INACTIVE: 'bootPromptInstallLicenseInactive',
};

/** The portal code for a boot-prompt refusal, or null for any other error. */
export function bootPromptRefusalCode(error: unknown): ChatErrorCode | null {
  const serverCode = extractGqlErrorCode(error);
  return serverCode && Object.hasOwn(BOOT_PROMPT_REFUSALS, serverCode) ? BOOT_PROMPT_REFUSALS[serverCode] : null;
}

/** portal#2683: startChat refused because the call named no App (code alone, never the message). */
export function appNotIdentifiedCode(error: unknown): ChatErrorCode | null {
  return extractGqlErrorCode(error) === 'CHAT_APP_NOT_IDENTIFIED' ? 'appNotIdentified' : null;
}

/** portal#1963: startChat / sendChatMessage refused the `aiConfigChoice` (code alone, never the message). */
export function configChoiceRefusalCode(error: unknown): ChatErrorCode | null {
  return extractGqlErrorCode(error) === 'AiServiceConfigNotFoundError' ? 'configChoiceUnavailable' : null;
}

/** Server `messageId` -> portal code for ENTRY_CONDITION_FAILED at start (hadron-server#4039 B3). Closed set. */
const ENTRY_CONDITION_MESSAGES: Readonly<Record<string, ChatErrorCode>> = {
  'chat-start.error.memory_encrypted_no_key': 'startMemoryEncryptedNoKey',
  'chat-start.error.memory_unreadable': 'startMemoryUnreadable',
  'chat-start.error.invalid_condition': 'startInvalidCondition',
  'chat-start.error.type_mismatch': 'startTypeMismatch',
};

/** portal#2065 B4: the portal code for ENTRY_CONDITION_FAILED, keyed on the code and then the messageId; null for any other error. */
export function entryConditionRefusalCode(error: unknown): ChatErrorCode | null {
  if (extractGqlErrorCode(error) !== 'ENTRY_CONDITION_FAILED') return null;
  const id = extractGqlErrorExtensions(error)?.messageId;
  return typeof id === 'string' && Object.hasOwn(ENTRY_CONDITION_MESSAGES, id) ? ENTRY_CONDITION_MESSAGES[id] : 'startUnavailable';
}

/**
 * portal#2994: a thrown refusal of `runChatTurn` / `judgeChatReply` (hadron-server#1418) -> portal code. Keyed on
 * `extensions.code` (and, for BAD_USER_INPUT, `extensions.field`) alone. A `clientKey` refusal is the portal's own bug,
 * so it stays the generic failure.
 */
export function serverTurnRefusalCode(error: unknown): ChatErrorCode | null {
  switch (extractGqlErrorCode(error)) {
    case 'CHAT_TURN_BUSY': return 'turnBusy';
    case 'RATE_LIMITED': return 'rateLimited';
    case 'QUOTA_EXCEEDED': return 'quotaExceeded';
    case 'NoAiConfigAvailableError': return 'noServerConfig';
    case 'CHAT_NOT_FOUND': return 'chatNotFound';
    case 'BAD_USER_INPUT': {
      const field = extractGqlErrorExtensions(error)?.field;
      if (field === 'userMessage') return 'messageTooLong';
      if (field === 'criterion') return 'criterionTooLong';
      if (field === 'messageId') return 'replyTooLong';
      return null;
    }
    default: return null;
  }
}

/** RATE_LIMITED's `extensions.retryAfterSeconds`, when it is a positive whole number of seconds; else null. */
export function retryAfterSeconds(error: unknown): number | null {
  if (extractGqlErrorCode(error) !== 'RATE_LIMITED') return null;
  const s = extractGqlErrorExtensions(error)?.retryAfterSeconds;
  return typeof s === 'number' && Number.isInteger(s) && s > 0 && s <= 3600 ? s : null;
}

/** The rate-limit copy with the wait in it, when the server gave one. */
function rateLimitedMessage(seconds: number | null): string {
  return seconds === null
    ? CHAT_ERROR.rateLimited
    : t('agent-chat.error.rate-limited-wait', "You've sent too many messages in the last minute. Wait {seconds} seconds, then send again.", { seconds });
}

/** The codes the processChatResponse step refuses a reply with AFTER saving it: each has its own saved-reply copy. */
const SAVED_REPLY_REFUSALS: Readonly<Record<string, ChatErrorCode>> = {
  AUTHORING_ATTESTATION_MISSING: 'partialTurnAttestationMissing',
  AUTHOR_TASK_BROKEN: 'partialTurnAuthorTaskBroken',
  EDGE_CONDITION_FAILED: 'partialTurnEdgeConditionFailed',
};

/** A returned FAILED / UNKNOWN `errorCode` -> portal code (hadron-server#1418). */
const RETURNED_FAILURES: Readonly<Record<string, ChatErrorCode>> = {
  LLM_CALL_FAILED: 'turnLlmFailed',
  LLM_OUTCOME_UNKNOWN: 'turnOutcomeUnknown',
  INVALID_MODEL_RESPONSE: 'turnInvalidResponse',
  QUOTA_EXCEEDED: 'turnQuotaExceeded',
  DEADLINE_EXCEEDED: 'turnDeadline',
  TURN_ABANDONED: 'turnAbandoned',
};

/**
 * portal#2994: the portal code for a turn the server returned without an applied reply. The user message is stored in
 * every case. A refused-reply code earns the saved-reply copy only when the server names the saved assistant message;
 * an UNKNOWN turn or one still in flight says the reply may yet exist.
 */
export function returnedTurnCode(outcome: { state: string; errorCode: string | null; assistantMessageId: string | null }): ChatErrorCode {
  if (outcome.state === 'PENDING' || outcome.state === 'RUNNING') return 'turnInFlight';
  if (outcome.state === 'APPLIED') return 'turnReload';
  const code = outcome.errorCode ?? '';
  if (Object.hasOwn(SAVED_REPLY_REFUSALS, code)) return outcome.assistantMessageId ? SAVED_REPLY_REFUSALS[code] : 'turnNotApplied';
  if (Object.hasOwn(RETURNED_FAILURES, code)) return RETURNED_FAILURES[code];
  return outcome.state === 'UNKNOWN' ? 'turnOutcomeUnknown' : 'turnNotApplied';
}

/** Status per portal code: "fix the setup first" 409, the caller's own input 400, limits 429, a missing chat 404; else 500. */
const STATUS: Readonly<Partial<Record<ChatErrorCode, number>>> = {
  turnBusy: 409,
  rateLimited: 429,
  quotaExceeded: 429,
  noServerConfig: 409,
  chatNotFound: 404,
  messageTooLong: 400,
  criterionTooLong: 400,
  replyTooLong: 400,
};

/** "Fix the setup first" cases answer 409; anything else is a generic 500. */
const CONFLICT_CODES: ReadonlySet<ChatErrorCode> = new Set<ChatErrorCode>([
  'configChoiceUnavailable',
  'bootPromptNotSet',
  'bootPromptTargetDeleted',
  'bootPromptNotApproved',
  'bootPromptNotSigned',
  'bootPromptRecordedRevisionDeleted',
  'bootPromptInstallLicenseInactive',
  'startMemoryEncryptedNoKey',
  'startMemoryUnreadable',
  'startInvalidCondition',
  'startTypeMismatch',
  'startUnavailable',
  'appNotIdentified',
]);

export function publicChatError(error: unknown): { code: ChatErrorCode; message: string; status: number; retryAfterSeconds?: number; retryable?: true } {
  const code = error instanceof ChatError ? error.code : (serverTurnRefusalCode(error) ?? bootPromptRefusalCode(error) ?? configChoiceRefusalCode(error) ?? entryConditionRefusalCode(error) ?? appNotIdentifiedCode(error) ?? 'failed');
  const status = STATUS[code] ?? (CONFLICT_CODES.has(code) ? 409 : 500);
  if (code === 'rateLimited') {
    const seconds = retryAfterSeconds(error);
    return { code, message: rateLimitedMessage(seconds), status, ...(seconds === null ? {} : { retryAfterSeconds: seconds }) };
  }
  if (code === 'turnBusy') return { code, message: CHAT_ERROR[code], status, retryable: true };
  return { code, message: CHAT_ERROR[code], status };
}
