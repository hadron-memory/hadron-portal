import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CREATE_APP_WITH_REPORT_MUTATION, AGENT_PUBLIC_QUERY } from '$lib/server/queries';
import { installStrings } from '$lib/i18n/install-strings';

const mockRequest = vi.fn();
const mockFetchAllItems = vi.fn();

vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));

vi.mock('$lib/server/paginate', () => ({
  fetchAllItems: mockFetchAllItems,
}));

vi.mock('$lib/server/guards', () => ({
  requireNonConsumer: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockFetchAllItems.mockReset();
  mockRequest.mockResolvedValue({ createAppWithGrantReport: { app: { id: 'app-1' }, grantRequests: { written: [], alreadyPending: [], skipped: [] } } });
  mockFetchAllItems.mockResolvedValue([
    {
      id: 'org-1',
      urn: 'hadronmemory.com:org',
      name: 'Org',
      agents: [
        {
          id: 'agent-1',
          urn: 'hrn:agent:hadronmemory.com:org::helper',
          name: 'Helper',
          description: 'Helps.',
        },
      ],
      apps: [],
    },
  ]);
});

async function importActions() {
  const mod = await import('./+page.server');
  return mod.actions;
}

function actionEv(fields: Record<string, string>, opts: { orgId?: string; agentId?: string } = {}) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return {
    locals: { token: 'test-token' },
    params: { id: opts.orgId ?? 'org-1', aid: opts.agentId ?? 'agent-1' },
    request: { formData: async () => fd },
  } as any;
}

function superFormFrom(result: unknown) {
  return (result as {
    data?: {
      form?: {
        errors?: Record<string, string[]>;
        message?: { type?: string; text?: string };
        valid?: boolean;
      };
    };
    form?: {
      errors?: Record<string, string[]>;
      message?: { type?: string; text?: string };
      valid?: boolean;
    };
  } | undefined)?.data?.form ?? (result as {
    form?: {
      errors?: Record<string, string[]>;
      message?: { type?: string; text?: string };
      valid?: boolean;
    };
  } | undefined)?.form;
}

function fieldError(result: unknown, field: string): string | undefined {
  return superFormFrom(result)?.errors?.[field]?.[0];
}

async function runInstall(fields: Record<string, string>) {
  const actions = await importActions();
  try {
    return await actions.install!(actionEv(fields));
  } catch (error) {
    return error;
  }
}

const baseFields = {
  _kind: 'installAgent',
  name: 'Helper',
  urn: 'helper',
  appType: 'WORKSTATION',
};

describe('install agent action', () => {
  it('installs the agent using validated Superforms data', async () => {
    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 303, location: '/app/apps/app-1' });
    expect(mockFetchAllItems).toHaveBeenCalled();
    expect(mockRequest).toHaveBeenCalledWith(CREATE_APP_WITH_REPORT_MUTATION, {
      orgRef: 'org-1',
      agentRef: 'agent-1',
      name: 'Helper',
      urn: 'helper',
      appType: 'WORKSTATION',
      surfaces: ['mcp'],
    });
  });

  it('uses chat surfaces for chatbot installs', async () => {
    await runInstall({ ...baseFields, appType: 'CHATBOT' });

    expect(mockRequest).toHaveBeenCalledWith(CREATE_APP_WITH_REPORT_MUTATION, expect.objectContaining({
      appType: 'CHATBOT',
      surfaces: ['chat'],
    }));
  });

  it('rejects missing required fields before resolving the target', async () => {
    const result = await runInstall({
      _kind: 'installAgent',
      appType: 'WORKSTATION',
    });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'name')).toBe('Name is required.');
    expect(fieldError(result, 'urn')).toBe('URN is required.');
    expect(mockFetchAllItems).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects a tampered app type before resolving the target', async () => {
    const result = await runInstall({ ...baseFields, appType: 'OWNER' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'appType')).toBeTruthy();
    expect(mockFetchAllItems).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects a POST meant for another form before resolving the target', async () => {
    const result = await runInstall({ ...baseFields, _kind: 'addMemory' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, '_kind')).toBeTruthy();
    expect(mockFetchAllItems).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('does not invent a collision refusal from untyped GraphQL prose', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'An app with this URN already exists' }] },
    });

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 500 });
    expect(fieldError(result, 'urn')).toBeUndefined();
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });

  // portal#3015: createApp refuses a taken URN with the coded CONFLICT; the field error must follow the code.
  it('puts a coded CONFLICT for a taken URN on the URN field', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'An app with URN "org:team" already exists', extensions: { code: 'CONFLICT' } }] },
    });

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'urn')).toBe(installStrings.errorUrnCollision());
  });

  // portal#3040: hadron-server#6188 answers a taken App URN with APP_URN_TAKEN; the code alone decides, whatever the prose says.
  it('puts a coded APP_URN_TAKEN on the URN field, judged on the code alone', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'That handle is spoken for', extensions: { code: 'APP_URN_TAKEN' } }] },
    });

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 409 });
    expect(fieldError(result, 'urn')).toBe(installStrings.errorUrnCollision());
    expect(superFormFrom(result)?.message).toBeUndefined();
  });

  it('keeps a CONFLICT that is not a taken URN off the URN field', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'Another change won the race', extensions: { code: 'CONFLICT' } }] },
    });

    const result = await runInstall(baseFields);

    expect(fieldError(result, 'urn')).toBeUndefined();
    expect(superFormFrom(result)?.message).toMatchObject({ type: 'error' });
  });

  it('keeps a CONFLICT for another resource that "already exists" off the URN field', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'A grant for this agent already exists', extensions: { code: 'CONFLICT' } }] },
    });

    const result = await runInstall(baseFields);

    expect(fieldError(result, 'urn')).toBeUndefined();
    expect(superFormFrom(result)?.message).toMatchObject({ type: 'error' });
  });

  it('does not read a transport Error quoting "already exists" as a taken URN', async () => {
    mockRequest.mockRejectedValueOnce(new Error('An app with URN "org:team" already exists'));

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'urn')).toBeUndefined();
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'An app with URN "org:team" already exists' });
  });

  it('does not read an uncoded transport Error quoting "deleted" as a missing agent', async () => {
    mockRequest.mockRejectedValueOnce(new Error('proxy: upstream deleted the connection'));

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 400 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'proxy: upstream deleted the connection' });
  });

  it('maps a missing agent response to a typed form message', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'No such record.', extensions: { code: 'AGENT_NOT_FOUND' } }] },
    });

    const result = await runInstall(baseFields);

    expect(result).toMatchObject({ status: 404 });
    expect(superFormFrom(result)?.message).toEqual({
      type: 'error',
      text: installStrings.errorAgentNotFound(),
    });
  });
});

it.each(['BAD_USER_INPUT', 'UNAUTHENTICATED', 'FORBIDDEN', 'ORGANIZATION_MISMATCH', 'INSTALL_MEMORIES_REMAIN'])(
  'preserves createApp %s as an intentional 400 install refusal', async (code) => {
    mockRequest.mockRejectedValue({ response: { errors: [{ message: 'Intentional install refusal.', extensions: { code } }] } });
    const result = await runInstall(baseFields);
    expect(result).toMatchObject({ status: 400 });
    expect(JSON.stringify(result)).toContain('Intentional install refusal.');
  },
);

describe('an agent ref naming another server (portal#2967 site 9)', () => {
  it('the install action answers 400 with the shared copy, not the not-found 404', async () => {
    // Only the agent read refuses; the org list is the separate fetchAllItems mock, so the handler under test is reached.
    mockRequest.mockImplementation(async (query: string) => {
      if (query === AGENT_PUBLIC_QUERY) throw { response: { errors: [{ message: 'server prose about @instance', extensions: { code: 'FEDERATION_NOT_SUPPORTED' } }] } };
      return { createAppWithGrantReport: { app: { id: 'app-1' }, grantRequests: { written: [], alreadyPending: [], skipped: [] } } };
    });
    const actions = await importActions();
    let result: unknown;
    try { result = await actions.install!(actionEv(baseFields, { agentId: 'hrn:agent:acme.com:helper@other.example' })); } catch (e) { result = e; }
    expect(result).toMatchObject({ status: 400 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'References to another Hadron server are not supported yet.' });
  });
});
