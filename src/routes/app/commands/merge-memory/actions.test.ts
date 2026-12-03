import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MERGE_MEMORIES_MUTATION } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({
    mergeMemories: { id: 'memory-2', urn: 'hrn:memory:hadronmemory.com::target', name: 'Target' },
  });
});

async function importActions() {
  const mod = await import('./+page.server');
  return mod.actions;
}

function actionEv(fields: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) fd.append(key, item);
    } else {
      fd.set(key, value);
    }
  }
  return {
    locals: { token: 'test-token' },
    request: { formData: async () => fd },
  } as any;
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

async function run(fields: Record<string, string | string[]>) {
  const actions = await importActions();
  return actions.run!(actionEv(fields));
}

describe('merge memory command action', () => {
  it('omits include when every merge field is selected', async () => {
    const result = await run({
      _kind: 'mergeMemory',
      source: 'hrn:memory:hadronmemory.com::source',
      target: 'hrn:memory:hadronmemory.com::target',
      include: ['CONTENT', 'ABSTRACT', 'DESCRIPTION', 'TAGS', 'DATA', 'PROPERTIES', 'EDGES'],
      deleteSourceMem: 'true',
    });

    expect(result).toMatchObject({ result: { id: 'memory-2' } });
    expect(superFormFrom(result)).toMatchObject({
      valid: true,
      message: { type: 'success', text: 'Memory merged.' },
    });
    expect(mockRequest).toHaveBeenCalledWith(MERGE_MEMORIES_MUTATION, {
      input: {
        source: 'hrn:memory:hadronmemory.com::source',
        target: 'hrn:memory:hadronmemory.com::target',
        include: undefined,
        deleteSourceMem: true,
      },
    });
  });

  it('keeps an omitted include list as an explicit empty selection', async () => {
    await run({
      _kind: 'mergeMemory',
      source: 'hrn:memory:hadronmemory.com::source',
      target: 'hrn:memory:hadronmemory.com::target',
    });

    expect(mockRequest).toHaveBeenCalledWith(MERGE_MEMORIES_MUTATION, expect.objectContaining({
      input: expect.objectContaining({ include: [], deleteSourceMem: false }),
    }));
  });

  it('rejects omitted required refs before calling GraphQL', async () => {
    const result = await run({ _kind: 'mergeMemory' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'source')).toBe('Enter a source memory.');
    expect(fieldError(result, 'target')).toBe('Enter a target memory.');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects tampered include values before calling GraphQL', async () => {
    const result = await run({
      _kind: 'mergeMemory',
      source: 'hrn:memory:hadronmemory.com::source',
      target: 'hrn:memory:hadronmemory.com::target',
      include: ['CONTENT', 'OWNER'],
    });

    expect(result).toMatchObject({ status: 400 });
    expect(superFormFrom(result)?.errors?.include).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // hadron-server#1682 (Jonas on #1026, P3): both codes on this page, each with
  // its locs from extensions.nodes, and never the server's prose.
  it.each(['COMMENT_MOVE_UNCOMMENTABLE', 'COMMENT_MERGE_FOLDS_THREADS'])('hadron-server#1682: %s gets 409 and fixed copy naming the node', async (code) => {
    mockRequest.mockRejectedValueOnce({
      response: {
        errors: [{ message: 'server prose', extensions: { code, class: 'private', nodes: [{ nodeId: 'n1', loc: 'specs:a', comments: 1 }] } }],
      },
    });
    const result = await run({
      _kind: 'mergeMemory',
      source: 'hrn:memory:hadronmemory.com::source',
      target: 'hrn:memory:hadronmemory.com::target',
    });
    expect(result).toMatchObject({ status: 409 });
    const msg = superFormFrom(result)?.message as { type: string; text: string };
    expect(msg.type).toBe('error');
    expect(msg.text.startsWith('The merge stopped before it finished')).toBe(true);
    expect(msg.text).toContain('Nodes with discussions: specs:a.');
    expect(msg.text).not.toContain('server prose');
  });
});

describe('limit refusal (#2569, door 16)', () => {
const wire = (ext: Record<string, unknown>, message: string) => ({ response: { errors: [{ message, extensions: ext }] } });
  it('merge memories: 409 with the server text (on main: 500, generic)', async () => {
    mockRequest.mockRejectedValueOnce(wire({ code: 'OWNER_LIMIT_REACHED', limitKey: 'memories', ownerType: 'organization', callerCanManageOwner: false }, 'The owner of this memory has reached a limit of their account.'));
    const result = (await run({ _kind: 'mergeMemory', source: 'hrn:memory:hadronmemory.com::source', target: 'hrn:memory:hadronmemory.com::target', include: ['CONTENT'], deleteSourceMem: 'false' })) as { status: number };
    expect(result.status).toBe(409);
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'The owner of this memory has reached a limit of their account.' });
  });
});

describe('a reference to another server (portal#2967 site 7)', () => {
  it('answers 400 with the shared copy, never the server prose or the unqualified copy', async () => {
    mockRequest.mockRejectedValueOnce({ response: { errors: [{ message: 'server prose about @instance', extensions: { code: 'FEDERATION_NOT_SUPPORTED' } }] } });
    const result = await run({ _kind: 'mergeMemory', source: 'hrn:mem:hadronmemory.com:a@other.example', target: 'hrn:mem:hadronmemory.com:b' });
    expect(result).toMatchObject({ status: 400 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'References to another Hadron server are not supported yet.' });
  });
});
