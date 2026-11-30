/**
 * portal#2751 guard: every `superForm(` call in the app names `onError`.
 *
 * Superforms' `defaultOnError` is `throw event.result.error`, and it runs before the submit completes: a POST
 * that fails before an ActionResult (a rejected fetch, an edge 5xx, kit's CSRF 403) leaves the form
 * "submitting" for the page's lifetime and shows nothing. A call that keeps the default is that defect.
 *
 * `NOT_YET_CONVERTED` is a ratchet, not an exemption: it holds the files #2751 has not converted yet and may
 * only shrink. A file that is converted must leave the list (the second test), and a new file may not join it.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { findSuperFormCallsWithoutOnError } from './superform-on-error-scan';

const SRC = resolve(__dirname, '../..');
const NOT_YET_CONVERTED: readonly string[] = [
  'lib/components/ChatThread.svelte',
  'lib/components/TeamChatThread.svelte',
  'lib/components/commands/CommandForm.svelte',
  'lib/components/flow/ConversationEdgePanel.svelte',
  'lib/components/flow/ConversationInfoPanel.svelte',
  'lib/components/flow/ConversationStagePanel.svelte',
  'lib/components/flow/FlowEdgePanel.svelte',
  'lib/components/register/RegisterPanel.svelte',
  'routes/app/account/+page.svelte',
  'routes/app/account/api-keys/+page.svelte',
  'routes/app/account/invite/+page.svelte',
  'routes/app/agents/[id]/+page.svelte',
  'routes/app/agents/[id]/AgentMemberRolesEditor.svelte',
  'routes/app/agents/[id]/BootPromptSource.svelte',
  'routes/app/agents/[id]/StartBootSource.svelte',
  'routes/app/agents/[id]/clone/+page.svelte',
  'routes/app/agents/[id]/conversations/+page.svelte',
  'routes/app/agents/[id]/conversations/PartialPromptForm.svelte',
  'routes/app/agents/new/+page.svelte',
  'routes/app/apps/[appId]/+page.svelte',
  'routes/app/apps/[appId]/AppChannelsBody.svelte',
  'routes/app/apps/[appId]/runs/AppRunsPanel.svelte',
  'routes/app/apps/[appId]/runs/[runId]/+page.svelte',
  'routes/app/apps/new/+page.svelte',
  'routes/app/commands/access-check/+page.svelte',
  'routes/app/commands/merge-memory/+page.svelte',
  'routes/app/commands/merge-node/+page.svelte',
  'routes/app/memories/[id]/integrations/+page.svelte',
  'routes/app/memories/[id]/nodes/[nodeId]/+page.svelte',
  'routes/app/memories/[id]/nodes/[nodeId]/NodeStorageForm.svelte',
  'routes/app/memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.svelte',
  'routes/app/memories/[id]/nodes/[nodeId]/flow/+page.svelte',
  'routes/app/memories/[id]/nodes/new/+page.svelte',
  'routes/app/memories/[id]/settings/+page.svelte',
  'routes/app/memories/[id]/settings/MarketplaceListingCard.svelte',
  'routes/app/memories/[id]/share/+page.svelte',
  'routes/app/memories/[id]/subscriptions/+page.svelte',
  'routes/app/memories/new/+page.svelte',
  'routes/app/orgs/[id]/+page.svelte',
  'routes/app/orgs/[id]/agents/+page.svelte',
  'routes/app/orgs/[id]/agents/install/[aid]/+page.svelte',
  'routes/app/orgs/[id]/agents/new/+page.svelte',
  'routes/app/orgs/[id]/apps/+page.svelte',
  'routes/app/orgs/[id]/create-chatbot/+page.svelte',
  'routes/app/orgs/[id]/exchange/[connectionId]/+page.svelte',
  'routes/app/orgs/[id]/integrations/+page.svelte',
  'routes/app/orgs/[id]/members/+page.svelte',
  'routes/app/orgs/[id]/memories/+page.svelte',
  'routes/app/orgs/[id]/memories/new/+page.svelte',
  'routes/app/orgs/new/+page.svelte',
  'routes/app/workers/[id]/WorkerSignatureSection.svelte',
  'routes/contact/+page.svelte',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    if (!/\.(svelte|ts)$/.test(name) || /\.test\.ts$|\.harness\.svelte$|\/fixtures\/|superform-on-error-scan\.ts$/.test(path)) return [];
    return [path];
  });
}

describe('findSuperFormCallsWithoutOnError', () => {
  it('flags a call that sets only validators', () => {
    const src = `const { form } = superForm(initial, { validators: zod4Client(s), resetForm: true });`;
    expect(findSuperFormCallsWithoutOnError(src)).toHaveLength(1);
  });

  it('flags a call whose options mention onError only in a comment or a nested name', () => {
    const src = `superForm(initial, {\n // onError is the default here\n validators: v, onErrorish: 1 });`;
    expect(findSuperFormCallsWithoutOnError(src)).toHaveLength(1);
  });

  it('flags a call with no options at all', () => {
    expect(findSuperFormCallsWithoutOnError(`const f = superForm(initial);`)).toHaveLength(1);
  });

  it('accepts a call that names onError, inline or by shorthand or from a helper', () => {
    expect(findSuperFormCallsWithoutOnError(`superForm(a, { onError: () => {} });`)).toHaveLength(0);
    expect(findSuperFormCallsWithoutOnError(`superForm(a, { onError });`)).toHaveLength(0);
    expect(findSuperFormCallsWithoutOnError(`superForm(a, { validators: v, onError: failure.onError });`)).toHaveLength(0);
  });

  it('reads each call separately: one converted call does not cover its neighbour', () => {
    const src = `superForm(a, { onError: () => {} });\nsuperForm(b, { validators: v });`;
    expect(findSuperFormCallsWithoutOnError(src)).toHaveLength(1);
  });

  it('is not fooled by a nested call or braces in the initial-form argument', () => {
    const src = `superForm(untrack(() => ({ a: 1 })), { validators: v });`;
    expect(findSuperFormCallsWithoutOnError(src)).toHaveLength(1);
    expect(findSuperFormCallsWithoutOnError(`superForm(untrack(() => ({ a: 1 })), { onError: () => {} });`)).toHaveLength(0);
  });
});

describe('the app', () => {
  const offenders = sourceFiles(SRC)
    .filter((p) => findSuperFormCallsWithoutOnError(readFileSync(p, 'utf8')).length > 0)
    .map((p) => relative(SRC, p).split('\\').join('/'))
    .sort();

  it('has no superForm call that keeps the default onError, beyond the files still to convert', () => {
    expect(offenders.filter((p) => !NOT_YET_CONVERTED.includes(p))).toEqual([]);
  });

  it('keeps the ratchet honest: a converted file leaves NOT_YET_CONVERTED', () => {
    expect(NOT_YET_CONVERTED.filter((p) => !offenders.includes(p))).toEqual([]);
  });
});
