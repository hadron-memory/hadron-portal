/**
 * Regression for #488 — "saving visibility fails".
 *
 * The update action sent systemMemoryId: null whenever the form's select
 * was empty, and updateAgent THROWS on unset/change once a system memory
 * is attached — so the whole save (visibility included) failed whenever
 * the select degraded to "— None —" (the current memory missing from the
 * membership-gated options list). '' must OMIT the variable, never null.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_AGENT_MUTATION } from '$lib/server/queries';
import { ROLE_CHATBOT_CONVERSATION, ROLE_CHATBOT_PROMPT, ROLE_CHATBOT_STAGE } from '$lib/definition-nodes';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));
vi.mock('$lib/server/guards', () => ({
  requireNonConsumer: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({});
});

async function runUpdate(fields: Record<string, string>) {
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const event = {
    request: { formData: async () => fd },
    params: { id: 'agent-1' },
    locals: { token: 'tok' },
  } as unknown as Parameters<(typeof actions)['update']>[0];
  return actions.update(event);
}

function updateAgentVariables() {
  const call = mockRequest.mock.calls.find(([query]) => query === UPDATE_AGENT_MUTATION);
  expect(call).toBeDefined();
  return call![1] as Record<string, unknown>;
}

function superFormFrom(result: unknown) {
  return (result as {
    data?: { form?: { message?: unknown; valid?: boolean } };
    form?: { message?: unknown; valid?: boolean };
  } | undefined)?.data?.form ?? (result as {
    form?: { message?: unknown; valid?: boolean };
  } | undefined)?.form;
}

describe('agent update action (#488)', () => {
  it('OMITS systemMemoryId when the field is empty — never sends null', async () => {
    const result = await runUpdate({ name: 'Agent', urnSlug: 'agent', visibility: 'PUBLIC', systemMemoryId: '' });
    expect(superFormFrom(result)?.message).toEqual({ type: 'success', text: 'Changes saved.' });
    expect(superFormFrom(result)?.valid).toBe(true);
    const vars = updateAgentVariables();
    expect(vars.visibility).toBe('PUBLIC');
    expect(vars.systemMemoryRef).toBeUndefined();
    // Explicit-null would resurrect the bug even if undefined round-trips.
    expect('systemMemoryRef' in vars && vars.systemMemoryRef === null).toBe(false);
  });

  it('passes a real first-attach systemMemoryId through', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    expect(updateAgentVariables().systemMemoryRef).toBe('mem-9');
  });

  it('passes visibility through verbatim (uppercase enum)', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', visibility: 'ORGANIZATION' });
    expect(updateAgentVariables().visibility).toBe('ORGANIZATION');
  });
});

// portal#2695 (hrn:node:hadronmemory.com:specs:cor:dmo:020:04): the scaffold a first-attached system memory gets is
// type `system`, and the conversation, stage and prompt templates carry their roles; the parents carry none.
describe('agent update action: the scaffold of a newly attached system memory (#2695)', () => {
  it('writes the chatbot roles on the conversation, stage and prompts and none on the parents', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    const created = mockRequest.mock.calls
      .map(([, vars]) => (vars as { input?: { loc?: string; nodeType?: string; role?: string } } | undefined)?.input)
      .filter((i): i is { loc: string; nodeType?: string; role?: string } => typeof i?.loc === 'string');
    const byLoc = Object.fromEntries(created.map((i) => [i.loc, i]));
    expect(Object.keys(byLoc).sort()).toEqual([
      'conversations', 'conversations:setup', 'conversations:setup:onboard',
      'prompts', 'prompts:partials', 'prompts:partials:metadata-spec', 'prompts:setup', 'prompts:setup:onboard',
    ]);
    expect(created.every((i) => i.nodeType === 'system')).toBe(true);
    expect(byLoc['conversations:setup'].role).toBe(ROLE_CHATBOT_CONVERSATION);
    expect(byLoc['conversations:setup:onboard'].role).toBe(ROLE_CHATBOT_STAGE);
    expect(byLoc['prompts:setup:onboard'].role).toBe(ROLE_CHATBOT_PROMPT);
    expect(byLoc['prompts:partials:metadata-spec'].role).toBe(ROLE_CHATBOT_PROMPT);
    for (const parent of ['conversations', 'prompts', 'prompts:setup', 'prompts:partials']) expect(byLoc[parent]).not.toHaveProperty('role');
  });
});

describe('agent update action: a failed scaffold create is reported (#2695, blind P2)', () => {
  const failOn = (loc: string, code?: string) => mockRequest.mockImplementation(async (_q: string, vars?: { input?: { loc?: string } }) => {
    if (vars?.input?.loc === loc) throw Object.assign(new Error('boom'), { response: { errors: [{ message: 'boom', extensions: code ? { code } : {} }] } });
    return {};
  });
  const createdLocs = () => mockRequest.mock.calls.map(([, v]) => (v as { input?: { loc?: string } } | undefined)?.input?.loc).filter((l): l is string => typeof l === 'string');

  it('says so, naming the node, instead of answering "Changes saved."', async () => {
    failOn('prompts:setup:onboard');
    const result = await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    const m = superFormFrom(result)?.message as { type: string; text: string };
    expect(m.type).toBe('error');
    expect(m.text).toContain('prompts:setup:onboard');
  });

  it('does not write the retry gate (`conversations`) when an earlier create failed, so the next save finishes the scaffold', async () => {
    failOn('prompts:setup:onboard');
    await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    expect(createdLocs()).not.toContain('conversations');
  });

  it('treats a node that is already there as done', async () => {
    failOn('prompts:setup:onboard', 'CONFLICT');
    const result = await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    expect(superFormFrom(result)?.message).toEqual({ type: 'success', text: 'Changes saved.' });
  });

  it('creates `conversations`, the node the retry gate looks for, last', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', systemMemoryId: 'mem-9' });
    const locs = createdLocs();
    expect(locs[locs.length - 1]).toBe('conversations');
  });
});

/**
 * #1241 keeps the role as Agent dressing and moves its shared template into
 * systemPrompt. The removed personaPrompt argument must never reach GraphQL.
 */
describe('agent update action — shared prompt and persona role (#1241)', () => {
  it('preserves every prompt byte when saving an unrelated role edit', async () => {
    const migratedPrompt = '  Persona template.\n\nSystem guidance.\n';
    await runUpdate({
      name: 'Agent', urnSlug: 'agent', personaRole: 'staff-assistant',
      systemPrompt: migratedPrompt,
    });
    expect(updateAgentVariables()).not.toHaveProperty('systemPrompt');
  });

  it('sends only role when the old settings form carries a prompt', async () => {
    await runUpdate({
      name: 'Backend Engineer', urnSlug: 'backend-engineer',
      personaRole: 'backend-engineer', systemPrompt: 'You are {{worker.name}}, a {{worker.role}}.',
    });
    expect(updateAgentVariables()).toMatchObject({
      personaRole: 'backend-engineer',
    });
    expect(updateAgentVariables()).not.toHaveProperty('systemPrompt');
  });

  it('clears an empty role without clearing the separately edited prompt', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', personaRole: '', systemPrompt: '' });
    const vars = updateAgentVariables();
    expect(vars.personaRole).toBe('');
    expect(vars).not.toHaveProperty('systemPrompt');
  });

  it('never sends the removed personaPrompt field', async () => {
    await runUpdate({ name: 'Agent', urnSlug: 'agent', personaRole: 'backend-engineer' });
    expect(updateAgentVariables()).not.toHaveProperty('personaPrompt');
    expect(UPDATE_AGENT_MUTATION).not.toMatch(/\$personaPrompt\b/);
    expect(UPDATE_AGENT_MUTATION).not.toMatch(/\bpersonaPrompt\s*:/);
  });
});
