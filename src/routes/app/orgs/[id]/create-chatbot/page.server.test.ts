import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADD_MEMORY_TO_AGENT_MUTATION,
  CREATE_AGENT_MUTATION,
  CREATE_MEMORY_MUTATION,
  DELETE_MEMORY_MUTATION,
  UPDATE_AGENT_MUTATION,
  UPDATE_MEMORY_MUTATION,
} from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));

vi.mock('$lib/server/guards', () => ({
  requireNonConsumer: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  mockRequest.mockReset();
  let memoryCount = 0;
  mockRequest.mockImplementation(async (query: string) => {
    if (query === CREATE_MEMORY_MUTATION) {
      memoryCount += 1;
      return { createMemory: { id: `memory-${memoryCount}` } };
    }
    if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
    return {};
  });
});

async function importActions() {
  const mod = await import('./+page.server');
  return mod.actions;
}

function actionEv(fields: Record<string, string>, opts: { orgId?: string } = {}) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return {
    locals: { token: 'test-token' },
    params: { id: opts.orgId ?? 'org-1' },
    request: { formData: async () => fd },
  } as unknown as Parameters<NonNullable<Awaited<ReturnType<typeof importActions>>['default']>>[0];
}

function superFormFrom(result: unknown) {
  return (result as {
    data?: { form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean } };
    form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.data?.form ?? (result as {
    form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.form;
}

function fieldError(result: unknown, field: string): string | undefined {
  return superFormFrom(result)?.errors?.[field]?.[0];
}

async function runCreate(fields: Record<string, string>) {
  const actions = await importActions();
  try {
    return await actions.default!(actionEv(fields));
  } catch (error) {
    return error;
  }
}

const baseFields = {
  agentName: 'Juno',
  agentSlug: 'juno',
  agentDescription: 'Helpful assistant',

  visibility: 'PERSONAL',
  includeKnowledge: 'true',
  knowledgeMemoryName: 'Juno Knowledge',
  knowledgeMemorySlug: 'juno-knowledge',
  systemMemorySlug: 'juno-system',
};

describe('create chatbot action', () => {
  it('creates system and knowledge memories, then the agent scaffold', async () => {
    const result = await runCreate(baseFields);

    expect(result).toMatchObject({ status: 303, location: '/app/agents/agent-1' });
    expect(mockRequest).toHaveBeenCalledWith(CREATE_MEMORY_MUTATION, {
      orgRef: 'org-1',
      slug: 'juno-system',
      name: 'Juno System',
      shortDescription: 'Juno System',
      visibility: 'ORGANIZATION',
    });
    expect(mockRequest).toHaveBeenCalledWith(CREATE_MEMORY_MUTATION, {
      orgRef: 'org-1',
      slug: 'juno-knowledge',
      name: 'Juno Knowledge',
      shortDescription: 'Juno Knowledge',
      visibility: 'ORGANIZATION',
    });
    expect(mockRequest).toHaveBeenCalledWith(CREATE_AGENT_MUTATION, {
      orgRef: 'org-1',
      slug: 'juno',
      name: 'Juno',
      description: 'Helpful assistant',

      systemMemoryRef: 'memory-1',
      visibility: 'PERSONAL',
    });
    // #2647: each create carries its display name; no follow-up renames.
    expect(mockRequest).not.toHaveBeenCalledWith(UPDATE_AGENT_MUTATION, expect.anything());
    expect(mockRequest).not.toHaveBeenCalledWith(UPDATE_MEMORY_MUTATION, expect.anything());
    // #948: read-only, as the wizard promises the user. Never read-write.
    expect(mockRequest).toHaveBeenCalledWith(ADD_MEMORY_TO_AGENT_MUTATION, {
      agentRef: 'agent-1',
      memoryRef: 'memory-2',
      role: 'read',
    });
    expect(mockRequest).not.toHaveBeenCalledWith(ADD_MEMORY_TO_AGENT_MUTATION, expect.objectContaining({ role: 'read-write' }));
  });

  it('skips knowledge memory creation when includeKnowledge is false', async () => {
    await runCreate({
      ...baseFields,
      includeKnowledge: 'false',
      knowledgeMemoryName: '',
      knowledgeMemorySlug: '',
    });

    const createMemoryCalls = mockRequest.mock.calls.filter(([query]) => query === CREATE_MEMORY_MUTATION);
    expect(createMemoryCalls).toHaveLength(1);
    expect(mockRequest).not.toHaveBeenCalledWith(ADD_MEMORY_TO_AGENT_MUTATION, expect.anything());
  });

  it('ignores an invalid hidden knowledge memory slug when includeKnowledge is false', async () => {
    const result = await runCreate({
      ...baseFields,
      includeKnowledge: 'false',
      knowledgeMemoryName: '',
      knowledgeMemorySlug: 'Bad Slug',
    });

    expect(result).toMatchObject({ status: 303, location: '/app/agents/agent-1' });
    const createMemoryCalls = mockRequest.mock.calls.filter(([query]) => query === CREATE_MEMORY_MUTATION);
    expect(createMemoryCalls).toHaveLength(1);
  });

  it('rejects missing knowledge fields when includeKnowledge is true', async () => {
    const result = await runCreate({
      ...baseFields,
      knowledgeMemoryName: '',
      knowledgeMemorySlug: '',
    });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'knowledgeMemoryName')).toBe('Knowledge memory name is required.');
    expect(fieldError(result, 'knowledgeMemorySlug')).toBe('Knowledge memory URN is required.');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects an invalid agent slug before calling the API', async () => {
    const result = await runCreate({ ...baseFields, agentSlug: 'Bad Slug' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'agentSlug')).toEqual(expect.stringContaining('lowercase'));
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects an empty system memory slug before calling the API', async () => {
    const result = await runCreate({ ...baseFields, systemMemorySlug: '' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'systemMemorySlug')).toBe('System memory URN is required.');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('does not classify an untyped memory fault by its prose', async () => {
    mockRequest.mockImplementation(async (query: string, vars: Record<string, unknown>) => {
      if (query === CREATE_MEMORY_MUTATION && vars.slug === 'juno-system') {
        throw {
          response: {
            errors: [{ message: 'A memory with URN "org:juno-system" already exists' }],
          },
        };
      }
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: 'memory-1' } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      return {};
    });

    const result = await runCreate(baseFields);

    expect(result).toMatchObject({ status: 500 });
    expect(fieldError(result, 'systemMemorySlug')).toBeUndefined();
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });

  it('maps duplicate agent URN failures to a 409 field error', async () => {
    mockRequest.mockImplementation(async (query: string) => {
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: 'memory-1' } };
      if (query === CREATE_AGENT_MUTATION) {
        throw {
          response: {
            errors: [{ message: 'An agent with URN "org:juno" already exists', extensions: { code: 'AGENT_URN_TAKEN' } }],
          },
        };
      }
      return {};
    });

    const result = await runCreate(baseFields);

    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'agentSlug')).toBe('An agent with URN "org:juno" already exists');
  });

  // #2660: a taken memory slug arrives as a CODED CONFLICT; the uncoded fixture above cannot reach it.
  const failMemory = (slug: string, code: string, message = `A memory with URN "org:${slug}" already exists`) =>
    mockRequest.mockImplementation(async (query: string, vars: Record<string, unknown>) => {
      if (query === CREATE_MEMORY_MUTATION && vars.slug === slug) throw { response: { errors: [{ message, extensions: { code } }] } };
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: 'memory-1' } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      return {};
    });

  it('a coded CONFLICT on the system memory slug is that field error, a 409 (#2660)', async () => {
    failMemory('juno-system', 'CONFLICT');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'systemMemorySlug')).toBe('A memory with URN "org:juno-system" already exists');
    expect(fieldError(result, 'knowledgeMemorySlug')).toBeUndefined();
  });

  it('a coded CONFLICT on the knowledge memory slug is that field error, a 409 (#2660)', async () => {
    failMemory('juno-knowledge', 'CONFLICT');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'knowledgeMemorySlug')).toBe('A memory with URN "org:juno-knowledge" already exists');
    expect(fieldError(result, 'systemMemorySlug')).toBeUndefined();
  });

  it('a coded CONFLICT that is not a taken memory URN stays the generic banner (#2660)', async () => {
    failMemory('juno-system', 'CONFLICT', 'The memory is locked');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });

  it('another coded refusal quoting a memory URN stays the generic banner (#2660)', async () => {
    failMemory('juno-system', 'INTERNAL_SERVER_ERROR');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(fieldError(result, 'systemMemorySlug')).toBeUndefined();
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });
  // #2754: createAgent seeds the `conversations` and `prompts` parents (hadron-server#3833, #5390), so the
  // scaffold's first create finds them. The conflict code is NodeLocConflictError (hadron-server#460).
  const scaffoldInputs = () =>
    mockRequest.mock.calls
      .map(([, vars]) => (vars as { input?: { loc?: string; nodeType?: string; role?: string } } | undefined)?.input)
      .filter((i): i is { loc: string; nodeType?: string; role?: string } => !!i && typeof i.loc === 'string');
  const nodeConflict = () => ({ response: { errors: [{ message: 'A node already exists at this loc', extensions: { code: 'NodeLocConflictError' } }] } });
  const seedParents = (conflicting: string[]) =>
    mockRequest.mockImplementation(async (query: string, vars: { input?: { loc?: string } }) => {
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: 'memory-1' } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      if (vars?.input?.loc && conflicting.includes(vars.input.loc)) throw nodeConflict();
      return {};
    });

  it('completes when the server already seeded the conversations and prompts parents (#2754)', async () => {
    seedParents(['conversations', 'prompts']);
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 303, location: '/app/agents/agent-1' });
    const locs = scaffoldInputs().map((i) => i.loc);
    // Every child below the seeded parents is still written.
    expect(locs).toEqual(expect.arrayContaining(['conversations:setup', 'conversations:setup:onboard', 'prompts:setup:onboard', 'conversations:fallback', 'prompts:fallback:no-match']));
  });

  it('never rewrites a seeded parent: skip, do not update (#2754)', async () => {
    seedParents(['conversations', 'prompts']);
    await runCreate(baseFields);
    const queries = mockRequest.mock.calls.map(([q]) => String(q));
    expect(queries.some((q) => /updateNode|upsertNode/.test(q))).toBe(false);
    // Each parent is attempted once and never retried.
    expect(scaffoldInputs().filter((i) => i.loc === 'conversations')).toHaveLength(1);
    expect(scaffoldInputs().filter((i) => i.loc === 'prompts')).toHaveLength(1);
  });

  it('still creates the parents, type system with no role, against a server that seeds nothing (#2754)', async () => {
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 303 });
    for (const loc of ['conversations', 'prompts']) {
      const parent = scaffoldInputs().find((i) => i.loc === loc);
      expect(parent).toMatchObject({ loc, nodeType: 'system' });
      expect(parent).not.toHaveProperty('role');
    }
  });

  it('a loc conflict that is not a skeleton parent still refuses (#2754)', async () => {
    seedParents(['conversations:setup']);
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(superFormFrom(result)?.message).toMatchObject({ type: 'error' });
    expect(scaffoldInputs().map((i) => i.loc)).not.toContain('conversations:setup:onboard');
  });

  it('a non-conflict failure on a parent still refuses (#2754)', async () => {
    mockRequest.mockImplementation(async (query: string, vars: { input?: { loc?: string } }) => {
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: 'memory-1' } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      if (vars?.input?.loc === 'conversations') throw { response: { errors: [{ message: 'boom', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } };
      return {};
    });
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
  });

  // hrn:node:hadronmemory.com:specs:cor:dmo:020:04 (Decided, Holger, 2026-11-28): conversation, stage and prompt template carry their roles,
  // every one type `system`; parents are `system` with no role.
  it('writes the chatbot script nodes with their cor:dmo:020:04 roles (#2754)', async () => {
    await runCreate(baseFields);
    const byLoc = new Map(scaffoldInputs().map((i) => [i.loc, i]));
    const expected: Record<string, string | undefined> = {
      'conversations': undefined,
      'prompts': undefined,
      'prompts:setup': undefined,
      'prompts:fallback': undefined,
      'prompts:partials': undefined,
      'conversations:setup': 'chatbot.conversation',
      'conversations:fallback': 'chatbot.conversation',
      'conversations:setup:onboard': 'chatbot.stage',
      'conversations:fallback:no-match': 'chatbot.stage',
      'prompts:setup:onboard': 'chatbot.prompt',
      'prompts:fallback:no-match': 'chatbot.prompt',
      'prompts:partials:metadata-spec': 'chatbot.prompt',
    };
    for (const [loc, role] of Object.entries(expected)) {
      const node = byLoc.get(loc);
      expect(node, loc).toBeDefined();
      expect(node!.nodeType, loc).toBe('system');
      if (role) expect(node!.role, loc).toBe(role);
      else expect(node, loc).not.toHaveProperty('role');
    }
    expect(byLoc.size).toBe(Object.keys(expected).length);
  });
});

describe('create chatbot: a refused later step leaves nothing unseen behind (#2661)', () => {
  const refusal = (message: string, code?: string) => ({
    response: { errors: [{ message, ...(code ? { extensions: { code } } : {}) }] },
  });
  const deletes = () =>
    mockRequest.mock.calls.filter(([q]) => q === DELETE_MEMORY_MUTATION).map(([, v]) => (v as { ref: string }).ref);

  function failAt(step: 'agent' | 'knowledge' | 'attach', opts: { deleteFails?: boolean } = {}) {
    let memoryCount = 0;
    mockRequest.mockImplementation(async (query: string) => {
      if (query === CREATE_MEMORY_MUTATION) {
        memoryCount += 1;
        if (step === 'knowledge' && memoryCount === 2) throw refusal('A memory with URN "org:juno-knowledge" already exists');
        return { createMemory: { id: `memory-${memoryCount}` } };
      }
      if (query === CREATE_AGENT_MUTATION) {
        if (step === 'agent') throw refusal('An agent with URN "org:juno" already exists', 'AGENT_URN_TAKEN');
        return { createAgent: { id: 'agent-1' } };
      }
      if (query === ADD_MEMORY_TO_AGENT_MUTATION && step === 'attach') throw refusal('nope');
      if (query === DELETE_MEMORY_MUTATION && opts.deleteFails) throw refusal('cannot delete');
      return {};
    });
  }

  it('a refused agent create deletes both memories this submit created', async () => {
    failAt('agent');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'agentSlug')).toBeDefined();
    // Newest first: the knowledge memory (memory-2) goes before the system memory.
    expect(deletes()).toEqual(['memory-2', 'memory-1']);
    expect(mockRequest).toHaveBeenCalledWith(CREATE_AGENT_MUTATION, expect.anything());
  });

  it('a refused knowledge create deletes the system memory created before it', async () => {
    failAt('knowledge');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(deletes()).toEqual(['memory-1']);
    expect(mockRequest).not.toHaveBeenCalledWith(CREATE_AGENT_MUTATION, expect.anything());
  });

  it('a rollback that is itself refused names what was left behind', async () => {
    failAt('agent', { deleteFails: true });
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    const text = (superFormFrom(result)?.message as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('juno-system');
    expect(text).toContain('juno-knowledge');
  });

  it('a refusal after the agent exists deletes nothing and says the agent was created', async () => {
    failAt('attach');
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(deletes()).toEqual([]);
    const text = (superFormFrom(result)?.message as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('Juno');
    expect(text).toContain('/app/agents/agent-1');
  });

  it('a refused system-memory create has nothing to roll back', async () => {
    mockRequest.mockImplementation(async (query: string) => {
      if (query === CREATE_MEMORY_MUTATION) throw refusal('boom');
      return {};
    });
    await runCreate(baseFields);
    expect(deletes()).toEqual([]);
  });

  it('a rollback where one delete fails names only the slug left behind', async () => {
    failAt('agent');
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (query: string, vars: { ref?: string }) => {
      if (query === DELETE_MEMORY_MUTATION && vars.ref === 'memory-1') throw refusal('cannot delete');
      return base(query, vars);
    });
    const result = await runCreate(baseFields);
    const text = (superFormFrom(result)?.message as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('juno-system');
    expect(text).not.toContain('juno-knowledge');
    expect(deletes()).toEqual(['memory-2', 'memory-1']);
  });

  it('a limit refusal after the agent exists keeps its status and wording and names the agent', async () => {
    let n = 0;
    mockRequest.mockImplementation(async (query: string) => {
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: `memory-${++n}` } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      if (query === ADD_MEMORY_TO_AGENT_MUTATION) throw refusal('This account has reached its limit.', 'OWNER_LIMIT_REACHED');
      return {};
    });
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 409 });
    const text = (superFormFrom(result)?.message as { text?: string } | undefined)?.text ?? '';
    expect(text).toContain('This account has reached its limit.');
    expect(text).toContain('/app/agents/agent-1');
    expect(deletes()).toEqual([]);
  });

  it('a refused scaffold node after the agent exists is reported as partial, nothing deleted', async () => {
    let n = 0;
    mockRequest.mockImplementation(async (query: string) => {
      if (query === CREATE_MEMORY_MUTATION) return { createMemory: { id: `memory-${++n}` } };
      if (query === CREATE_AGENT_MUTATION) return { createAgent: { id: 'agent-1' } };
      if (typeof query === 'string' && query.includes('createNode')) throw refusal('nope');
      return {};
    });
    const result = await runCreate(baseFields);
    expect(result).toMatchObject({ status: 500 });
    expect(deletes()).toEqual([]);
    expect(((superFormFrom(result)?.message as { text?: string })?.text) ?? '').toContain('/app/agents/agent-1');
  });

  it('the success path deletes nothing', async () => {
    await runCreate(baseFields);
    expect(deletes()).toEqual([]);
  });
});
