import { gqlClient } from '$lib/server/api';
import { classifyGqlError, extractGqlError, gqlErrorTextForBranching } from '$lib/server/gqlError';
import { START_CHAT_MUTATION } from '$lib/server/queries';
import { aiConfigChoiceVariable, readAiConfigChoice } from '$lib/server/llm/aiConfigChoice.js';
import { appRefVariable, appRequiredResponse, cleanChatAppRef } from '$lib/server/llm/chatApp.js';
import { appNotIdentifiedCode, bootPromptRefusalCode, configChoiceRefusalCode, entryConditionRefusalCode, publicChatError } from '$lib/server/llm/chatError.js';
import { t } from '$lib/i18n/t';
import type { RequestHandler } from './$types';

/** Extract the typed error code that hadron-server's `ChatScopeError`
 *  exposes via `GraphQLError.extensions.code`. Returns null when the
 *  thrown value isn't shaped like a graphql-request error or has no
 *  extensions.code (e.g. legacy non-GraphQLError throws). */
function getGqlErrorCode(e: unknown): string | null {
  if (!e || typeof e !== 'object') return null;
  const errs = (
    e as {
      response?: { errors?: Array<{ extensions?: { code?: string } }> };
    }
  ).response?.errors;
  return errs?.[0]?.extensions?.code ?? null;
}

/**
 * POST /api/agent-chat/start
 * Body: { agentId: string, conversationName?: string, scope?: 'private' | 'shared', appId?, aiConfigChoice? }
 *
 * Spec 017: scope defaults to 'private' (FR-003). A 'shared' request requires
 * a resolvable App context server-side; if none, the server throws
 * SHARED_CHAT_REQUIRES_APP_CONTEXT which this handler surfaces to the portal
 * as a structured 400 body.
 *
 * Creates a new chat node in the matching memory (personal for private,
 * app-class for shared). Returns the chatId and the initial
 * conversation/stage so the UI can render immediately. portal#2994: no
 * welcome turn runs (the server-owned turn needs a user message), so the
 * welcome fields are always empty.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.token) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: {
    agentId?: string;
    conversationName?: string;
    scope?: 'private' | 'shared';
    appId?: string;
    aiConfigChoice?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (!body.agentId) {
    return new Response(JSON.stringify({ error: 'agentId is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // portal#2683: a chat runs under an App and the server never searches for one, so a start with no App is refused
  // here, before any lookup, rather than sent for the server to refuse.
  const appRef = cleanChatAppRef(body.appId);
  if (!appRef) return appRequiredResponse();

  // portal#1963: a malformed choice is refused before anything is written.
  const choice = readAiConfigChoice(body.aiConfigChoice);
  if (!choice.ok) {
    return new Response(JSON.stringify({ error: 'aiConfigChoice must be a config id or "default"' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Spec 017: scope defaults to 'private' per FR-003.
  const scope: 'private' | 'shared' = body.scope === 'shared' ? 'shared' : 'private';

  // 1. Create the chat in Hadron — provisions the user memory and opens the first stage.
  let chatId: string;
  let conversationName: string | null;
  let stageName: string | null;
  try {
    const startResult = await gqlClient(locals.token).request<{
      startChat: {
        chatId: string;
        conversationName: string | null;
        stageName: string | null;
      };
    }>(START_CHAT_MUTATION, {
      agentRef: body.agentId,
      ...appRefVariable(appRef),
      conversationName: body.conversationName ?? null,
      scope,
      ...aiConfigChoiceVariable(choice.value),
    });
    chatId = startResult.startChat.chatId;
    conversationName = startResult.startChat.conversationName;
    stageName = startResult.startChat.stageName;
  } catch (e) {
    // Spec 017 FR-006 / SC-005 — distinguish ChatScopeError sub-codes so
    // the portal can render an actionable message per failure mode.
    //
    // Wire format: hadron-server's `ChatScopeError` extends `GraphQLError`
    // with `extensions: { code }`, so `extensions.code` is the primary
    // signal. The English `message.toLowerCase().includes(...)` checks
    // below are a defense-in-depth fallback for environments where the
    // server hasn't yet shipped the `extends GraphQLError` change — they
    // can be removed once the deploy is confirmed.
    const code = getGqlErrorCode(e);
    // portal#1665: a refused boot prompt is a fixed message keyed on the code alone; the server's
    // message, agentName and surface are never copied. No retry and no lookup for the reader.
    // portal#1963: a refused AI config choice is one fixed message too; the id is never echoed.
    if (bootPromptRefusalCode(e) || configChoiceRefusalCode(e) || entryConditionRefusalCode(e) || appNotIdentifiedCode(e)) {
      const safe = publicChatError(e);
      return new Response(JSON.stringify({ error: safe.message, code: safe.code }), {
        status: safe.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      code === 'SHARED_CHAT_REQUIRES_APP_CONTEXT' ||
      gqlErrorTextForBranching(e).toLowerCase().includes('not a member of any app')
    ) {
      return new Response(
        JSON.stringify({
          error: 'shared-chat-requires-app-context',
          message: t('agent-chat.error.shared-chat-membership', 'A shared chat requires membership in an App that installs this Agent.'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      code === 'SHARED_CHAT_NOT_AVAILABLE_FOR_APP_SESSIONS' ||
      gqlErrorTextForBranching(e).toLowerCase().includes('not available for mcp app-key sessions')
    ) {
      // Practically unreachable via the portal (/api/agent-chat/start is
      // JWT-only), but kept so MCP-App-key callers via this endpoint get
      // a typed response instead of a 500.
      return new Response(
        JSON.stringify({
          error: 'shared-chat-not-available-for-app-sessions',
          message: t('agent-chat.error.shared-chat-app-session', 'Shared chats are unavailable for App sessions.'),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ error: classifyGqlError(e).kind === 'internal' ? extractGqlError(e, '') : publicChatError(e).message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 2. portal#2994 (W1): no welcome turn. The server-owned turn (`runChatTurn`, hadron-server#1418) always writes a
  //    user message first, so it cannot greet before the user speaks, and the portal no longer calls a model itself.
  //    The chat starts at its first stage and the Agent's first reply answers the user's first message. The response
  //    keeps its shape so the page needs no second path: the welcome fields read as "no greeting".
  return new Response(
    JSON.stringify({
      chatId,
      conversationName,
      stageName,
      welcomeMessage: null,
      welcomeError: null,
      welcomePartial: false,
      conversationCompleted: null,
      detourReturned: false,
      rejectedNextStage: null,
      stageTransitioned: false,
      scope,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
};
