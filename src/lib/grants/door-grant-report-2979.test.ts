/**
 * portal#2979: the install doors outside installAgentIntoApp use the `*WithGrantReport`
 * successors and show the report. The report is the only copy (hrn:node:hadronmemory.com:specs:cor:acl:140:01).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { readFileSync } from 'node:fs';
import { buildSchema, parse, validate } from 'graphql';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
const org = { id: 'org-1', urn: 'hrn:org:x', name: 'Org', agents: [{ id: 'agent-1', urn: 'hrn:agent:x:helper', name: 'Helper', organizationId: null }], apps: [] };
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: vi.fn().mockResolvedValue([org, { id: 'agent-1', urn: 'hrn:agent:x:helper', name: 'Helper' }]), PAGE_LIMIT: 200 }));

const report = {
  written: [{ requestNodeId: 'node-w', grantId: 'grant-w', appId: 'app-a' }],
  alreadyPending: [],
  skipped: [{ requestNodeId: 'node-s', reason: 'VALUES_INVALID', appId: 'app-b' }],
};
const empty = { written: [], alreadyPending: [], skipped: [] };
const unknownField = (field: string) => Object.assign(new Error('validation'), { response: { errors: [{ message: `Cannot query field "${field}" on type "Mutation". Did you mean "other"?`, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] } });

function ev(fields: Record<string, string>, params: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { locals: { token: 't' }, params: { id: 'org-1', aid: 'agent-1', ...params }, request: { formData: async () => fd } } as never;
}

type Door = { name: string; successor: string; old: string; entity: string; value: unknown; redirects: boolean; run: () => Promise<unknown> };
const doors: Door[] = [
  { name: 'personal App create', successor: 'createAppWithGrantReport', old: 'createApp', entity: 'app', value: { id: 'new-1' }, redirects: true,
    run: async () => (await import('../../routes/app/apps/new/+page.server')).actions.default(ev({ _kind: 'createPersonalApp', agentId: 'agent-1', name: 'A', urn: 'a', appType: 'WORKSTATION' })) },
  { name: 'org App create', successor: 'createAppWithGrantReport', old: 'createApp', entity: 'app', value: { id: 'new-1' }, redirects: true,
    run: async () => (await import('../../routes/app/orgs/[id]/agents/install/[aid]/+page.server')).actions.install(ev({ _kind: 'installAgent', name: 'A', urn: 'a', appType: 'WORKSTATION' })) },
  { name: 'clone Agent', successor: 'cloneAgentWithGrantReport', old: 'cloneAgent', entity: 'agent', value: { id: 'new-1' }, redirects: true,
    run: async () => (await import('../../routes/app/agents/[id]/clone/+page.server')).actions.default(ev({ target: 'org-2', name: '', slug: '' })) },
  { name: 'subscribe', successor: 'createAgentOrgGrantWithGrantReport', old: 'createAgentOrgGrant', entity: 'agentOrgGrant', value: { agentId: 'agent-1' }, redirects: false,
    run: async () => (await import('../../routes/app/orgs/[id]/agents/+page.server')).actions.subscribe(ev({ _kind: 'subscribeAgent', agentId: 'agent-1' })) },
  { name: 'bundle', successor: 'publishAgentImportWithGrantReport', old: 'publishAgentImport', entity: 'agentImport', value: { importedAgentId: 'agent-1' }, redirects: false,
    run: async () => (await import('../../routes/app/agents/[id]/+page.server')).actions.addBundledAgent(ev({ agentId: 'agent-1', position: '1' })) },
];

const mutations = () => mockRequest.mock.calls.map((c) => String(c[0])).filter((d) => /^\s*mutation/m.test(d));
const outcomeOf = (r: any) => r?.grantOutcome ?? r?.form?.message?.grantOutcome ?? r?.data?.form?.message?.grantOutcome;
const settle = (p: Promise<unknown>) => p.then((value) => ({ value, thrown: undefined }), (thrown) => ({ value: undefined, thrown }));

function answer(door: Door, grantRequests: unknown) {
  mockRequest.mockImplementation(async (doc: string) => {
    if (/^\s*mutation/m.test(doc)) return { [door.successor]: { [door.entity]: door.value, grantRequests } };
    return { app: { id: 'app-a', urn: 'hrn:app:x:a', name: 'App A' } };
  });
}

// Braces matter: a function returned from beforeEach runs as a teardown.
beforeEach(() => {
  mockRequest.mockReset();
});

describe.each(doors)('$name', (door) => {
  it('uses the successor, once, and hands the report to the page', async () => {
    answer(door, report);
    const { value } = await settle(door.run());
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]).toContain(`${door.successor}(`);
    expect(validate(buildSchema(readFileSync('schema/schema.graphql', 'utf8')), parse(mutations()[0]))).toEqual([]);
    expect(outcomeOf(value)).toMatchObject({ kind: 'report', report });
  });

  it('falls back to the old mutation on an unknown-operation validation error only', async () => {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc.includes(`${door.successor}(`)) throw unknownField(door.successor);
      return { [door.old]: door.value };
    });
    const { value, thrown } = await settle(door.run());
    expect(mutations()).toHaveLength(2);
    expect(mutations()[1]).toContain(`${door.old}(`);
    if (door.redirects) expect(thrown).toMatchObject({ status: 303 });
    else expect(outcomeOf(value)).toEqual({ kind: 'unsupported' });
  });

  it('falls back on what a real older server answers: the report fields are rejected too', async () => {
    // Measured 2026-12-04 against a server without the successors: the fragment is validated on its own.
    const invalid = (message: string) => ({ message, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } });
    const old = Object.assign(new Error('validation'), { response: { errors: [
      invalid('Cannot query field "appId" on type "InstallGrantWritten".'),
      invalid('Cannot query field "appId" on type "InstallGrantWritten".'),
      invalid('Cannot query field "appId" on type "InstallGrantSkipped".'),
      invalid(`Cannot query field "${door.successor}" on type "Mutation".`),
    ] } });
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc.includes(`${door.successor}(`)) throw old;
      return { [door.old]: door.value };
    });
    await settle(door.run());
    expect(mutations()).toHaveLength(2);
  });

  it.each([
    ['report-field errors without the unknown mutation', Object.assign(new Error('x'), { response: { errors: [{ message: 'Cannot query field "appId" on type "InstallGrantWritten".', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] } })],
    ['the unknown mutation beside an execution error', Object.assign(new Error('x'), { response: { errors: [{ message: `Cannot query field "${door.successor}" on type "Mutation".` }, { message: 'boom', path: ['x'], extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } })],
    ['a refusal', Object.assign(new Error('x'), { response: { errors: [{ message: 'no', path: [door.successor], extensions: { code: 'FORBIDDEN' } }] } })],
    ['a timeout', new Error('fetch failed')],
    ['an execution error quoting the name', Object.assign(new Error('x'), { response: { errors: [{ message: `Cannot query field "${door.successor}" on type "Mutation".`, path: [door.successor] }] } })],
    ['a validation error that only mentions the name', Object.assign(new Error('x'), { response: { errors: [{ message: `Variable of "${door.successor}" is wrong`, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] } })],
  ])('never retries after %s', async (_label, error) => {
    mockRequest.mockRejectedValue(error);
    await settle(door.run());
    expect(mutations()).toHaveLength(1);
  });

  it('a malformed report is "unavailable", never a failed write or an empty report', async () => {
    answer(door, { written: 'nope' });
    const { value } = await settle(door.run());
    expect(outcomeOf(value)).toEqual({ kind: 'unavailable' });
    expect(mutations()).toHaveLength(1);
  });

  it('an entry without its App makes the report unreadable', async () => {
    answer(door, { ...empty, skipped: [{ requestNodeId: 'n', reason: 'NO_ACTION' }] });
    const { value } = await settle(door.run());
    expect(outcomeOf(value)).toEqual({ kind: 'unavailable' });
  });

  it('an empty report', async () => {
    answer(door, empty);
    const { value, thrown } = await settle(door.run());
    if (door.redirects) expect(thrown).toMatchObject({ status: 303 });
    else expect(outcomeOf(value)).toMatchObject({ kind: 'report', report: empty });
  });
});

describe('DoorGrantReport wording', () => {
  const html = async (outcome: unknown) => {
    const C = (await import('$lib/components/DoorGrantReport.svelte')).default;
    return render(C, { props: { outcome: outcome as never } }).body;
  };
  const apps = { 'app-a': { name: 'App A', urn: 'hrn:app:x:a' } };

  it('shows skipped entries with their reason codes, under each App', async () => {
    const out = await html({ kind: 'report', report, apps });
    expect(out).toContain('App A');
    expect(out).toContain('hrn:app:x:a');
    expect(out).toContain('/app/apps/app-b/grants');
    expect(out).toContain('node-s');
    expect(out).toContain('VALUES_INVALID');
    expect(out).toContain('Apps you don’t manage are not shown.');
  });
  it('an empty report never claims nothing was written', async () => {
    const out = await html({ kind: 'report', report: empty, apps: {} });
    expect(out).toContain('No grant requests to report for Apps you manage.');
    expect(out).toContain('Apps you don’t manage are not shown.');
    expect(out).not.toMatch(/No grant requests were|nothing was written|no grants? requested/i);
  });
  it('says so when the server returns no report', async () => {
    expect(await html({ kind: 'unsupported' })).toContain('This server did not return a grant request report.');
    expect(await html({ kind: 'unavailable' })).toContain('The grant request report could not be read.');
  });
});
