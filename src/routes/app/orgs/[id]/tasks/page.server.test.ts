/**
 * Tasks-tab loader (#845, @copilot on #847).
 *
 * This loader had no test, which #847 made worth fixing rather than noting:
 * it moved off `parent()` onto its own `ORG_TASK_MEMORY_IDS_QUERY`, and the ids
 * that query returns are the SECURITY BOUNDARY for `RUNNABLE_NODES_QUERY` —
 * the server reads an omitted `memoryIds` as "every accessible memory", so an
 * org with none must short-circuit rather than query with an empty set.
 *
 * The empty-org case is therefore pinned in the strong form: not merely that
 * the result is empty, but that the nodes query was never ISSUED. An assertion
 * on the returned rows alone passes just as happily on a global leak that
 * happened to return nothing for this fixture.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NODE_PROPERTIES_READ_QUERY,
  ORG_SYSTEM_MEMORY_IDS_QUERY,
  ORG_TASK_MEMORY_IDS_QUERY,
  RUNNABLE_NODES_QUERY,
} from '$lib/server/queries';
import { nodeUpdateDocument } from '$lib/server/nodeKindDoor';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function importLoad() {
  return (await import('./+page.server')).load;
}

function ev(orgId = 'org-1') {
  return {
    params: { id: orgId },
    locals: { token: 'tok' },
  } as unknown as Parameters<Awaited<ReturnType<typeof importLoad>>>[0];
}

/** Route by document: the org slice, then the runnable-nodes search. */
function route(opts: {
  memories?: Array<{ id: string }>;
  system?: Array<{ id: string; appId: string | null }>;
  systemThrow?: boolean;
  nodes?: unknown[];
  nodesThrow?: boolean;
}) {
  mockRequest.mockImplementation(async (query: string) => {
    // #1689: the org's system-class memories are a request of their own.
    if (query === ORG_SYSTEM_MEMORY_IDS_QUERY) {
      if (opts.systemThrow) throw new Error('system boom');
      const items = opts.system ?? [];
      return { memories: { items, total: items.length } };
    }
    if (query === ORG_TASK_MEMORY_IDS_QUERY) {
      return { organization: { id: 'org-1', memories: opts.memories ?? [] } };
    }
    if (query === RUNNABLE_NODES_QUERY) {
      if (opts.nodesThrow) throw new Error('boom');
      return { findNodes: { hits: (opts.nodes ?? []).map((node) => ({ node })) } };
    }
    throw new Error(`Unexpected query: ${String(query).slice(0, 40)}`);
  });
}

const node = (id: string, loc: string) => ({
  id,
  memoryId: 'mem-1',
  loc,
  name: `Task ${id}`,
  description: null,
  nodeType: 'task',
  memory: { id: 'mem-1', urn: 'hrn:mem:acme.com:ops', name: 'Ops' },
});

describe('org tasks load()', () => {
  it('fetches the org memory ids itself, not from the layout', async () => {
    route({ memories: [{ id: 'mem-1' }] });
    const load = await importLoad();
    await load(ev());
    expect(mockRequest).toHaveBeenCalledWith(ORG_TASK_MEMORY_IDS_QUERY, { ref: 'org-1' });
  });

  it('scopes the nodes query to exactly the org memory ids', async () => {
    route({ memories: [{ id: 'mem-1' }, { id: 'mem-2' }], nodes: [node('n1', 'tasks:one')] });
    const load = await importLoad();
    await load(ev());
    const call = mockRequest.mock.calls.find(([q]) => q === RUNNABLE_NODES_QUERY);
    expect(call?.[1]).toMatchObject({ memoryIds: ['mem-1', 'mem-2'] });
  });

  // #1689 — role agents' tasks live in SYSTEM-class memories, which
  // `Organization.memories` omits (prod: 25 ordinary, 32 system, no overlap).
  it('#1689: a task in a system memory is listed — the scope includes the org\'s system memory ids', async () => {
    route({
      memories: [{ id: 'mem-1' }],
      system: [{ id: 'sys-1', appId: null }, { id: 'sys-2', appId: null }],
      nodes: [node('n1', 'tasks:one')],
    });
    const load = await importLoad();
    await load(ev());
    expect(mockRequest).toHaveBeenCalledWith(
      ORG_SYSTEM_MEMORY_IDS_QUERY,
      expect.objectContaining({ orgRef: 'org-1' }),
    );
    const call = mockRequest.mock.calls.find(([q]) => q === RUNNABLE_NODES_QUERY);
    expect(call?.[1]).toMatchObject({ memoryIds: ['mem-1', 'sys-1', 'sys-2'] });
  });

  it('#1689: an org whose ONLY memories are system ones still lists their tasks', async () => {
    route({ memories: [], system: [{ id: 'sys-1', appId: null }], nodes: [node('n1', 'tasks:one')] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[] };
    expect(result.tasks).toHaveLength(1);
    expect(mockRequest.mock.calls.find(([q]) => q === RUNNABLE_NODES_QUERY)?.[1]).toMatchObject({ memoryIds: ['sys-1'] });
  });

  it('#1689: a system id that is also an ordinary memory is not scoped twice', async () => {
    route({ memories: [{ id: 'mem-1' }], system: [{ id: 'mem-1', appId: null }], nodes: [] });
    const load = await importLoad();
    await load(ev());
    expect(mockRequest.mock.calls.find(([q]) => q === RUNNABLE_NODES_QUERY)?.[1]).toMatchObject({ memoryIds: ['mem-1'] });
  });

  it('#1689: a system-memory task survives the loader as a listed row with its own URN', async () => {
    const sysTask = {
      ...node('sys-n1', 'tasks:coordinate'),
      memoryId: 'sys-1',
      memory: { id: 'sys-1', urn: 'hrn:mem:acme.com:coordinator-system', name: 'coordinator-system' },
    };
    route({ memories: [{ id: 'mem-1' }], system: [{ id: 'sys-1', appId: null }], nodes: [node('n1', 'tasks:one'), sysTask] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: Array<{ id: string; memoryId: string; urn: string }> };
    const row = result.tasks.find((t) => t.id === 'sys-n1');
    expect(row).toMatchObject({ memoryId: 'sys-1', urn: 'hrn:node:acme.com:coordinator-system:tasks:coordinate' });
    expect(result.tasks).toHaveLength(2);
  });

  it('#1689: a failing system lookup keeps the ordinary tasks, warns, and does NOT blame the node query', async () => {
    route({ memories: [{ id: 'mem-1' }], systemThrow: true, nodes: [node('n1', 'tasks:one')] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[]; failed: boolean; scopeIncomplete: boolean };
    expect(result.tasks).toHaveLength(1);
    expect(result.failed).toBe(false);
    expect(result.scopeIncomplete).toBe(true);
  });

  it('#1689: no org memories AND a failed system lookup warns instead of reading as a plain empty org', async () => {
    route({ memories: [], systemThrow: true });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[]; failed: boolean; scopeIncomplete: boolean };
    expect(result).toMatchObject({ tasks: [], failed: false, scopeIncomplete: true });
    expect(mockRequest.mock.calls.filter(([q]) => q === RUNNABLE_NODES_QUERY)).toHaveLength(0);
  });

  it('#1689: setExport does not call a node "not found" when the system lookup failed', async () => {
    routeAction({ node: storedTask({ memoryId: 'sys-1' }) });
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (q: string, v: unknown) => {
      if (q === ORG_SYSTEM_MEMORY_IDS_QUERY) throw new Error('system boom');
      return base(q, v);
    });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).toMatchObject({ status: 503, data: { exportFailed: { nodeId: 'n1', code: 'failed' } } });
    expect(out).not.toMatchObject({ status: 404 });
  });

  it('#1689: setExport accepts a node that lives in a system memory of this org', async () => {
    const writes = routeAction({ node: storedTask({ memoryId: 'sys-1' }), system: [{ id: 'sys-1', appId: null }] });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).not.toMatchObject({ status: 404 });
    expect(writes.length).toBeGreaterThan(0);
  });

  it('an org with no memories issues NO nodes query at all', async () => {
    // The security assertion. `nodes()` with an omitted/empty memoryIds is read
    // server-side as "every accessible memory", so short-circuiting is what
    // stops the global task list leaking into an empty org's tab.
    route({ memories: [] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[]; failed: boolean };

    expect(result.tasks).toEqual([]);
    expect(result.failed).toBe(false);
    expect(mockRequest.mock.calls.filter(([q]) => q === RUNNABLE_NODES_QUERY)).toHaveLength(0);
    // …and the org slice WAS fetched, so "issued nothing at all" cannot pass this.
    expect(mockRequest.mock.calls.filter(([q]) => q === ORG_TASK_MEMORY_IDS_QUERY)).toHaveLength(1);
  });

  it('a nodes-query failure degrades to failed:true rather than throwing', async () => {
    route({ memories: [{ id: 'mem-1' }], nodesThrow: true });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[]; failed: boolean };
    expect(result.failed).toBe(true);
    expect(result.tasks).toEqual([]);
  });

  it('drops a node whose URN cannot be composed, keeping the rest', async () => {
    const orphan = { ...node('n2', 'tasks:two'), memory: null };
    route({ memories: [{ id: 'mem-1' }], nodes: [node('n1', 'tasks:one'), orphan] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: Array<{ id: string; urn: string }> };
    expect(result.tasks.map((t) => t.id)).toEqual(['n1']);
    expect(result.tasks[0].urn).toContain('hrn:node:');
  });
});

// ── #1706: an App's install memory is not the org's task surface ─────────────
//
// R208 / hrn:node:hadronmemory.com:specs:cor:api:060:04 (server#1987): the
// org's Task Nodes scope never includes a memory that belongs to an App — an
// install memory is class
// `system` WITH `appId` set, and the system list returns it to its audience.
// The ids helper must leave every appId-carrying id OUT, while the #1689
// control (a system memory with appId null, e.g. the Agent system memory)
// stays IN.
describe('org tasks load() — #1706 App-owned install memories', () => {
  it('omits an appId-carrying system id, keeping org memories and appId-null system ids', async () => {
    route({
      memories: [{ id: 'mem-1' }],
      system: [{ id: 'sys-agent', appId: null }, { id: 'sys-install', appId: 'app-1' }],
      nodes: [node('n1', 'tasks:one')],
    });
    const load = await importLoad();
    await load(ev());
    expect(mockRequest.mock.calls.find(([q]) => q === RUNNABLE_NODES_QUERY)?.[1]).toMatchObject({
      memoryIds: ['mem-1', 'sys-agent'],
    });
  });

  it('an org whose system list is ALL install memories reads as no task memories: NO nodes query', async () => {
    // The filtered set is empty, so the empty-set refusal applies exactly as
    // it does for an org with no memories at all — the server must never see
    // an empty/omitted memoryIds as "every accessible memory".
    route({ memories: [], system: [{ id: 'sys-install', appId: 'app-1' }] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: unknown[]; failed: boolean; scopeIncomplete: boolean };
    expect(result).toMatchObject({ tasks: [], failed: false, scopeIncomplete: false });
    expect(mockRequest.mock.calls.filter(([q]) => q === RUNNABLE_NODES_QUERY)).toHaveLength(0);
  });

  it('setExport refuses a task that lives in an App-owned install memory as not-found', async () => {
    // With the id filtered out of the scope, an install-memory node is not one
    // of the page's rows — the same answer as a node outside the org.
    const writes = routeAction({
      node: storedTask({ memoryId: 'sys-install' }),
      system: [{ id: 'sys-install', appId: 'app-1' }],
    });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).toMatchObject({ status: 404, data: { exportFailed: { code: 'not-found' } } });
    expect(writes).toHaveLength(0);
  });
});

// ── #879: the export state on each row, and the row checkbox's action ───────

describe('org tasks load() — #879 export state', () => {
  it('reduces properties to the export state, and never ships the bag itself', async () => {
    const withExport = {
      ...node('n1', 'tasks:one'),
      properties: {
        secret: 'not for the page',
        exports: { claudeSkill: { name: 'one', description: 'd', enable: true } },
      },
    };
    route({ memories: [{ id: 'mem-1' }], nodes: [withExport, node('n2', 'tasks:two')] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: Array<Record<string, unknown>> };
    expect(result.tasks[0].export).toEqual({ kind: 'on', hosts: ['claudeSkill'], skillName: 'one' });
    expect(result.tasks[1].export).toEqual({ kind: 'none' });
    expect(JSON.stringify(result.tasks)).not.toContain('not for the page');
    expect(result.tasks[0]).not.toHaveProperty('properties');
  });

  it('server#1296: a task declared only under a key no host reads carries that fact, bounded', async () => {
    const typo = {
      ...node('n1', 'tasks:one'),
      properties: { exports: { codex: { name: 'one', description: 'd', enable: true } } },
    };
    route({ memories: [{ id: 'mem-1' }], nodes: [typo] });
    const load = await importLoad();
    const result = (await load(ev())) as { tasks: Array<Record<string, unknown>> };
    expect(result.tasks[0].export).toEqual({ kind: 'none', unknown: { count: 1, sample: ['"codex"'] } });
  });
});

async function importActions() {
  return (await import('./+page.server')).actions;
}

function actionEv(fields: Record<string, string>, orgId = 'org-1', token: string | null = 'tok') {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return {
    request: new Request('http://x/app/orgs/org-1/tasks?/setExport', { method: 'POST', body }),
    params: { id: orgId },
    locals: { token },
  } as unknown as Parameters<Awaited<ReturnType<typeof importActions>>['setExport']>[0];
}

const storedTask = (over: Record<string, unknown> = {}) => ({
  id: 'n1',
  memoryId: 'mem-1',
  loc: 'tasks:drive-pr-home',
  name: 'Drive PR home',
  description: 'Take a PR home.',
  isRunnable: true,
  role: null,
  properties: { url: 'kept' },
  ...over,
});

/** Route the action's reads; record every other call as the write. */
function routeAction(opts: {
  node?: unknown;
  memories?: Array<{ id: string }>;
  system?: Array<{ id: string; appId: string | null }>;
  writeError?: unknown;
}) {
  const writes: Array<[string, unknown]> = [];
  mockRequest.mockImplementation(async (query: string, vars: unknown) => {
    if (query === ORG_SYSTEM_MEMORY_IDS_QUERY) {
      const items = opts.system ?? [];
      return { memories: { items, total: items.length } };
    }
    if (query === NODE_PROPERTIES_READ_QUERY) return { node: opts.node ?? null };
    if (query === ORG_TASK_MEMORY_IDS_QUERY) {
      return { organization: { id: 'org-1', memories: opts.memories ?? [{ id: 'mem-1' }] } };
    }
    writes.push([query, vars]);
    if (opts.writeError) throw opts.writeError;
    return { updateNode: { id: 'n1' } };
  });
  return writes;
}

describe('setExport action — #879', () => {
  it('#906: refuses a node declared by a retired top-level key, and writes NOTHING', async () => {
    // exports.claudeSkill wins over a legacy key on the server, so writing it
    // here would silently override what the node declares.
    for (const key of ['skill', 'claudeSkill']) {
      mockRequest.mockReset();
      const writes = routeAction({ node: storedTask({ properties: { [key]: { name: 'x', description: 'd', enable: true } } }) });
      const actions = await importActions();
      const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
      expect(out).toMatchObject({ status: 409, data: { exportFailed: { nodeId: 'n1', code: 'legacy' } } });
      expect(writes).toEqual([]);
    }
  });

  it('#907: a stray legacy key beside a modern exports.claudeSkill does NOT block the toggle (@codex)', async () => {
    const d = { name: 'drive-pr-home', description: 'd', enable: true };
    const writes = routeAction({ node: storedTask({ properties: { skill: d, exports: { claudeSkill: d, codexSkill: d } } }) });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'false' }));
    expect(out).toEqual({ exportSaved: { nodeId: 'n1' } });
    expect(writes).toHaveLength(1);
  });

  it('refuses an anonymous POST before any API call (@copilot on #890)', async () => {
    routeAction({ node: storedTask() });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }, 'org-1', null));
    expect(out).toMatchObject({ status: 401, data: { exportFailed: { code: 'unauthenticated' } } });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('checking writes BOTH hosts, from the FRESH read, through the node-kind door', async () => {
    const node = storedTask();
    const writes = routeAction({ node });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));

    expect(out).toEqual({ exportSaved: { nodeId: 'n1' } });
    expect(writes).toHaveLength(1);
    const input = {
      memoryRef: 'mem-1',
      loc: 'tasks:drive-pr-home',
      properties: {
        url: 'kept',
        exports: {
          claudeSkill: { name: 'drive-pr-home', description: 'Take a PR home.', enable: true },
          codexSkill: { name: 'drive-pr-home', description: 'Take a PR home.', enable: true },
        },
      },
    };
    expect(writes[0]).toEqual([nodeUpdateDocument(node as never, input), { input }]);
  });

  it('sends ONLY memoryRef, loc and properties — never isRunnable, name or content', async () => {
    const writes = routeAction({ node: storedTask() });
    const actions = await importActions();
    await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    const { input } = writes[0][1] as { input: Record<string, unknown> };
    expect(Object.keys(input).sort()).toEqual(['loc', 'memoryRef', 'properties']);
  });

  it('unchecking sets enable:false and keeps name, description and the untouched host set', async () => {
    const decl = { name: 'custom', description: 'mine', enable: true };
    const writes = routeAction({ node: storedTask({ properties: { exports: { claudeSkill: decl } } }) });
    const actions = await importActions();
    await actions.setExport(actionEv({ nodeId: 'n1', enable: 'false' }));
    const { input } = writes[0][1] as { input: { properties: unknown } };
    expect(input.properties).toEqual({ exports: { claudeSkill: { ...decl, enable: false } } });
  });

  it('asking for the stored state writes NOTHING', async () => {
    const writes = routeAction({ node: storedTask() });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'false' }));
    expect(out).toEqual({ exportSaved: { nodeId: 'n1' } });
    expect(writes).toHaveLength(0);
  });

  it('refuses a divergent export and writes nothing', async () => {
    const split = {
      exports: {
        claudeSkill: { name: 'a', description: 'd', enable: true },
        codexSkill: { name: 'a', description: 'd', enable: false },
      },
    };
    const writes = routeAction({ node: storedTask({ properties: split }) });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'false' }));
    expect(out).toMatchObject({ status: 409, data: { exportFailed: { nodeId: 'n1', code: 'divergent' } } });
    expect(writes).toHaveLength(0);
  });

  it('refuses a node outside this org\'s memories as not-found, and writes nothing', async () => {
    const writes = routeAction({ node: storedTask({ memoryId: 'mem-other' }) });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).toMatchObject({ status: 404, data: { exportFailed: { code: 'not-found' } } });
    expect(writes).toHaveLength(0);
  });

  it('refuses a node that is no longer runnable', async () => {
    const writes = routeAction({ node: storedTask({ isRunnable: false }) });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).toMatchObject({ status: 409, data: { exportFailed: { code: 'not-runnable' } } });
    expect(writes).toHaveLength(0);
  });

  it('refuses a malformed enable value rather than reading it as off', async () => {
    const writes = routeAction({ node: storedTask() });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'on' }));
    expect(out).toMatchObject({ status: 400, data: { exportFailed: { code: 'invalid' } } });
    expect(writes).toHaveLength(0);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('surfaces a schema refusal (server#1286) with the server\'s own words', async () => {
    const err = Object.assign(new Error('x'), {
      response: { errors: [{ message: 'Unknown property "exports" on strict collection "competitor"', extensions: { code: 'BAD_USER_INPUT' } }] },
    });
    routeAction({ node: storedTask(), writeError: err });
    const actions = await importActions();
    const out = await actions.setExport(actionEv({ nodeId: 'n1', enable: 'true' }));
    expect(out).toMatchObject({ status: 400, data: { exportFailed: { code: 'rejected' } } });
    expect((out as { data: { exportFailed: { detail: string } } }).data.exportFailed.detail).toContain('strict collection');
  });
});

/**
 * #3098 — the server serves at most 200 rows however many are asked, so the
 * fake clamps and pages as the server does.
 */
describe('org tasks load() — #3098 the first-N flag at the server page cap', () => {
  type Vars = { limit?: number; offset?: number };

  function serveTasks(matches: number, opts: { probeThrows?: boolean; unresolvable?: number } = {}) {
    const all = Array.from({ length: matches }, (_, i) => {
      const row = node(`n${i}`, `tasks:${i}`);
      // A row the loader drops for want of a URN; it still counts as served.
      return i < (opts.unresolvable ?? 0) ? { ...row, memory: null } : row;
    });
    const reads: Vars[] = [];
    mockRequest.mockImplementation(async (query: string, vars: Vars) => {
      if (query === ORG_SYSTEM_MEMORY_IDS_QUERY) return { memories: { items: [], total: 0 } };
      if (query === ORG_TASK_MEMORY_IDS_QUERY) return { organization: { id: 'org-1', memories: [{ id: 'mem-1' }] } };
      if (query === RUNNABLE_NODES_QUERY) {
        reads.push(vars);
        const offset = vars.offset ?? 0;
        if (offset && opts.probeThrows) throw new Error('boom');
        const limit = Math.min(200, Math.max(1, vars.limit ?? 10));
        return { findNodes: { hits: all.slice(offset, offset + limit).map((n) => ({ node: n })) } };
      }
      throw new Error('Unexpected query');
    });
    return reads;
  }

  const run = async () => (await (await importLoad())(ev())) as { tasks: unknown[]; truncated: boolean; failed: boolean };

  it.each([
    [199, 199, false],
    [200, 200, false],
    [201, 200, true],
  ])('with %i tasks lists %i, truncated %s', async (matches, rows, truncated) => {
    serveTasks(matches);
    const data = await run();
    expect(data.tasks).toHaveLength(rows);
    expect(data.truncated).toBe(truncated);
  });

  it('asks for 200, then one row past it with the same scope', async () => {
    const reads = serveTasks(201);
    await run();
    expect(reads).toEqual([
      { limit: 200, memoryIds: ['mem-1'] },
      { limit: 1, offset: 200, memoryIds: ['mem-1'] },
    ]);
  });

  it('decides the flag from the served rows, before unresolvable ones are dropped', async () => {
    serveTasks(201, { unresolvable: 2 });
    const data = await run();
    expect(data.tasks).toHaveLength(198);
    expect(data.truncated).toBe(true);
  });

  it('keeps the list and flags it when the probe fails', async () => {
    serveTasks(200, { probeThrows: true });
    const data = await run();
    expect(data.failed).toBe(false);
    expect(data.tasks).toHaveLength(200);
    expect(data.truncated).toBe(true);
  });
});
