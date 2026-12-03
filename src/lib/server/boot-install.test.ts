import { INSTRUCTION_NODE_TYPE, ROLE_BOOT_PROMPT_SOURCE } from '$lib/definition-nodes';
import { describe, it, expect, vi } from 'vitest';
import { PROVENANCE, readInstallPrompt, readProvenance, writeInstallPrompt } from './boot-install';
import { INSTALL_MEMORY_QUERY } from './queries';
import { PROVENANCE_PAGE_SIZE } from '$lib/boot-install';
const owner = { level: 'worker' as const, worker: 'w', app: 'a', agent: 'g' };
const worker = { worker: { id: 'w', app: { id: 'a' }, agent: { id: 'g' }, bootPromptRef: null } };
describe('portal#1666 install compile boundary', () => {
  it('worker compile explicitly never moves the pointer, then independently reads serving', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockResolvedValueOnce({ compileWorkerBootPrompt: { node: { id: 'c' }, revNo: 3 } }).mockResolvedValueOnce({ worker: { bootPromptServe: null } });
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(request.mock.calls[1][1]).toEqual({ workerRef: 'w', setPointer: false });
    expect(request.mock.calls[2][0]).toContain('bootPromptServe');
    expect(result.text).toContain('Built revision 3');
    expect(result.text).toContain('Couldn’t read');
  });
  it.each([
    ['worker', { id: 'other' }],
    ['App', { app: { id: 'other' } }],
    ['Agent', { agent: { id: 'other' } }],
  ])('a changed worker %s identity refuses before any write', async (_arm, change) => {
    const request = vi.fn().mockResolvedValue({ worker: { ...worker.worker, ...change } });
    expect((await writeInstallPrompt({ request } as never, owner, { intent: 'start' })).text).toContain('changed');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['non-integer revNo', { node: { id: 'c' }, revNo: '3' }],
    ['missing node id', { node: {}, revNo: 3 }],
    ['empty node id', { node: { id: '' }, revNo: 3 }],
  ])('a resolved compile with %s is unknown and never reads serving', async (_shape, malformed) => {
    const request = vi.fn()
      .mockResolvedValueOnce(worker)
      .mockResolvedValueOnce({ compileWorkerBootPrompt: malformed })
      .mockResolvedValueOnce({ worker: { bootPromptServe: null } })
      .mockResolvedValueOnce(worker);
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(result.ok).toBe(false);
    expect(result.text).toContain('Couldn’t confirm whether the prompt was built');
    expect(result.text).not.toContain('Nothing changed');
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('creates only the fixed empty source through install, never copies text', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockResolvedValueOnce({ createNode: { id: 'src' } });
    await writeInstallPrompt({ request } as never, owner, { intent: 'start' });
    expect(request.mock.calls[1][0]).toContain('createNode');
    expect(request.mock.calls[1][0]).not.toContain('updateNode');
    expect(request.mock.calls[1][1]).toEqual({ input: { install: { appRef: 'a', agentRef: 'g' }, loc: 'boot:workers:w:source', name: 'Worker boot prompt source', nodeType: INSTRUCTION_NODE_TYPE, role: ROLE_BOOT_PROMPT_SOURCE, content: '' } });
  });
  it('portal#1901: selects the occurrence kind and order the gate requires and carries them to each row', async () => {
    expect(PROVENANCE).toMatch(/items \{[^}]*\bkind\b[^}]*\}/);
    expect(PROVENANCE).toMatch(/items \{[^}]*\border\b[^}]*\}/);
    const item = { nodeId: 'n1', kind: 'include', order: 4, depth: 1, revNo: 2, selection: { rev: null, approved: false, signed: false }, pruned: false };
    const request = vi.fn().mockResolvedValueOnce({ compiledPromptProvenance: { items: [item], total: 1, hasMore: false, pruned: false } }).mockResolvedValueOnce({ nodeBatch: { nodes: [{ id: 'n1', urn: 'hrn:node:a.com:m:x', name: 'X' }], unavailable: [], omitted: [] } });
    const page = await readProvenance({ request } as never, 'c', 3, 0);
    expect(page?.items[0]).toMatchObject({ kind: 'include', order: 4 });
  });
  it('strips unreadable and deleted source identifiers and retention from the transport, but keeps truncation omission', async () => {
    // hrn:node:hadronmemory.com:specs:cor:api:040: omission is response-size truncation, disjoint from unavailable refs.
    const item = (nodeId: string) => ({ nodeId, depth: 1, revNo: 2, selection: { rev: null, approved: true, signed: false }, pruned: true });
    const request = vi.fn().mockResolvedValueOnce({ compiledPromptProvenance: { items: [item('hidden'), item('deleted'), item('dropped')], total: 23, hasMore: true, pruned: false } }).mockResolvedValueOnce({ nodeBatch: { nodes: [], unavailable: ['hidden', 'deleted'], omitted: ['dropped'] } });
    const page = await readProvenance({ request } as never, 'c', 3, 0);
    expect(page?.items.map(row => ({ omitted: row.omitted, pruned: row.pruned }))).toEqual([{ omitted: false, pruned: null }, { omitted: false, pruned: null }, { omitted: true, pruned: null }]);
    expect(JSON.stringify(page)).not.toMatch(/hidden|deleted|dropped/);
    expect(request.mock.calls[1][0]).not.toContain('content');
    expect(page?.hasMore).toBe(true);
  });
});

describe('compile and approval outcomes', () => {
  const error = (code: string) => ({ response: { errors: [{ extensions: { code }, message: 'private upstream prose' }] } });
  it.each(['INTERNAL_SERVER_ERROR', 'UNKNOWN', null])('unknown compile %s never says nothing changed', async code => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockRejectedValueOnce(code ? error(code) : new Error('socket'));
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(result.ok).toBe(false); expect(result.text).toContain('Couldn’t confirm whether'); expect(result.text).not.toContain('Nothing changed');
  });
  it('CONFLICT has its fixed retry copy and no serving read or serving tail', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockRejectedValueOnce(error('CONFLICT')).mockResolvedValueOnce({ worker: { bootPromptServe: { refusal: null, served: { compiledNodeId: 'c', servedRevSeq: 3, pointerLevel: 'WORKER' } } } });
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(result).toMatchObject({ ok: false, status: 409, text: 'The prompt couldn’t be built right now. Try again.' });
    expect(result.text).not.toContain('Nothing changed');
    expect(result.text).not.toContain('would get');
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('source loc race refuses create without an update or retry', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockRejectedValueOnce(error('NodeLocConflictError'));
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'start' });
    expect(result.text).toContain('already has a source'); expect('status' in result && result.status).toBe(409);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['FORBIDDEN', 'This change was refused.', 403],
    ['AGENT_ORG_GRANT_REQUIRED', 'This App’s organization needs an active grant to customise this Agent.', 403],
    // On a start this code means the write changed while it waited, which names
    // no edit, so the lead must not either. It is a conflict, not a refusal.
    ['NODE_WRITE_CONFLICT', 'The start could not be completed. Reload the page before trying again.', 409],
  ])('portal#1755: an empty-source start refused with %s claims no kept draft and hints at no source', async (code, lead, status) => {
    // No draft exists to keep, and the server's answer teaches nothing about a
    // source, so the start refusal states the refusal and nothing more.
    const request = vi.fn().mockResolvedValueOnce(worker).mockRejectedValueOnce(error(code));
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'start' });
    expect(result.ok).toBe(false);
    expect('status' in result && result.status).toBe(status);
    expect(result.text).toContain(lead);
    expect(result.text).not.toMatch(/draft|edit|saved|source/i);
  });
  it('an unknown code on a start is an unconfirmed outcome (502), never a 403 refusal', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockRejectedValueOnce(error('SOMETHING_NEW'));
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'start' });
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(result.text).toContain('Could not confirm the source was started');
    expect(result.text).not.toMatch(/draft/i);
  });
  const install = { installMemory: { id: 'install', urn: 'hrn:mem:example.com:install' } };
  const node = { node: { id: 'c', urn: 'hrn:node:example.com:install:boot:compiled', revision: 3, content: 'compiled', approvalStatus: { state: 'NOT_APPROVED', approval: null }, lintWarnings: null } };
  function approvalClient() {
    return vi.fn().mockResolvedValueOnce(worker).mockResolvedValueOnce(worker).mockResolvedValueOnce(install).mockResolvedValueOnce({ node: null }).mockResolvedValueOnce({ node: { id: 'c' } }).mockResolvedValueOnce(node);
  }
  it.each(['UNKNOWN', 'INTERNAL_SERVER_ERROR', null])('approval %s after send remains unknown and never reads serving', async code => {
    const request = approvalClient().mockRejectedValueOnce(code ? error(code) : new Error('socket'));
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'approve', nodeId: 'c', revision: 3 });
    expect(result.ok).toBe(false); expect(result.text).toContain('Couldn’t confirm the approval');
    expect(request).toHaveBeenCalledTimes(7);
    expect(result.text).not.toContain('would get');
  });
  it('a forged approval for a different node cannot reach approveNode', async () => {
    const request = approvalClient();
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'approve', nodeId: 'foreign', revision: 3 });
    expect(result.ok).toBe(false); expect(request).toHaveBeenCalledTimes(6);
  });
  it('a stale approval revision cannot reach approveNode even when the node still matches', async () => {
    const request = approvalClient();
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'approve', nodeId: 'c', revision: 2 });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(result.text).toContain('This prompt changed');
    expect(request).toHaveBeenCalledTimes(6);
    expect(request.mock.calls.some(([doc]) => String(doc).includes('approveNode'))).toBe(false);
  });
  it('approval sends the exact displayed revision and states open sessions keep theirs', async () => {
    const request = approvalClient().mockResolvedValueOnce({ approveNode: {} }).mockResolvedValueOnce({ worker: { bootPromptServe: { served: { compiledNodeId: 'c', servedRevSeq: 3, pointerLevel: 'WORKER' }, refusal: null } } });
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'approve', nodeId: 'c', revision: 3 });
    expect(result.ok).toBe(true); expect(request.mock.calls[6][1]).toEqual({ nodeRef: 'c', revision: 3 });
    expect(result.text).toContain('Sessions already open keep the revision');
    expect(result.text).not.toMatch(/sign(?!ed in| in)/i);
    expect(result.text).toContain('next bind would get revision 3');
  });
});

describe('App scope and source reads', () => {
  it('App compile uses only the installed row identity; no setPointer option is sent', async () => {
    const request = vi.fn().mockResolvedValueOnce({ app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } }).mockResolvedValueOnce({ compileAppAgentBootPrompt: { node: { id: 'c', revision: 2, approvalStatus: { state: 'NOT_APPROVED' } }, revNo: 2 } }).mockResolvedValueOnce({ app: { appAgents: [{ agent: { id: 'g' }, bootPromptServe: { refusal: 'BOOT_PROMPT_NOT_APPROVED', served: null } }] } });
    const result = await writeInstallPrompt({ request } as never, { level: 'app', app: 'a', agent: 'g' }, { intent: 'compile' });
    expect(request.mock.calls[1][1]).toEqual({ appRef: 'a', agentRef: 'g' });
    expect(result.text).toContain('Built revision 2. It isn’t approved yet.');
    expect(result.text).toContain('no approved revision is available');
  });
  it('a changed App identity refuses before compile', async () => {
    const request = vi.fn().mockResolvedValueOnce({ app: { id: 'other', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } });
    const result = await writeInstallPrompt({ request } as never, { level: 'app', app: 'a', agent: 'g' }, { intent: 'compile' });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(result.text).toContain('changed');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('an App response without the requested Agent membership refuses before compile', async () => {
    const request = vi.fn().mockResolvedValueOnce({ app: { id: 'a', appAgents: [{ agent: { id: 'other' }, bootPromptRef: null }] } });
    const result = await writeInstallPrompt({ request } as never, { level: 'app', app: 'a', agent: 'g' }, { intent: 'compile' });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(result.text).toContain('changed');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('start is refused for an App owner without creating a node', async () => {
    const request = vi.fn().mockResolvedValueOnce({ app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } });
    const result = await writeInstallPrompt({ request } as never, { level: 'app', app: 'a', agent: 'g' }, { intent: 'start' });
    expect(result).toMatchObject({ ok: false, status: 400, text: 'A worker is required.' });
    expect(request.mock.calls.some(([doc]) => String(doc).includes('createNode'))).toBe(false);
  });
  it('failed existence read never offers a start', async () => {
    const { readInstallPrompt } = await import('./boot-install');
    const request = vi.fn().mockResolvedValueOnce(worker).mockResolvedValueOnce({ installMemory: { id: 'm' } }).mockRejectedValueOnce(new Error('unreadable')).mockResolvedValueOnce({ installMemory: null });
    const view = await readInstallPrompt({ request } as never, owner);
    expect(view.canStart).toBe(false); expect(view.source).toBeNull();
  });
});


describe('compiled read availability and approval preflight', () => {
  const app = { level: 'app' as const, app: 'a', agent: 'g' };
  const identity = { app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } };
  it('distinguishes a failed compiled read from an absent compiled node', async () => {
    const failed = vi.fn().mockResolvedValueOnce(identity).mockRejectedValueOnce(new Error('private transport failure'));
    const absent = vi.fn().mockResolvedValueOnce(identity).mockResolvedValueOnce({ installMemory: null });
    expect(await readInstallPrompt({ request: failed } as never, app)).toMatchObject({ compiled: null, compiledReadFailed: true });
    expect(await readInstallPrompt({ request: absent } as never, app)).toMatchObject({ compiled: null, compiledReadFailed: false });
  });
  it('reports an unavailable known compiled node honestly even when readCompiled returns null', async () => {
    const request = vi.fn().mockResolvedValueOnce(identity).mockResolvedValueOnce({ installMemory: { id: 'm' } }).mockResolvedValueOnce({ node: { id: 'c' } }).mockRejectedValueOnce(new Error('private'));
    expect(await readInstallPrompt({ request } as never, app)).toMatchObject({ compiled: null, compiledReadFailed: true });
  });
  it.each(['identity', 'compiled'])('a failed %s approval preflight says no request sent and never approves', async stage => {
    const request = vi.fn().mockResolvedValueOnce(identity);
    if (stage === 'identity') request.mockRejectedValueOnce(new Error('private'));
    else request.mockResolvedValueOnce(identity).mockRejectedValueOnce(new Error('private'));
    const result = await writeInstallPrompt({ request } as never, app, { intent: 'approve', nodeId: 'c', revision: 3 });
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(result.text).toContain('No approval request was sent.');
    expect(result.text).not.toContain('private');
    expect(request.mock.calls.some(([doc]) => String(doc).includes('approveNode'))).toBe(false);
  });
});


describe('portal#1857 compile revision boundary', () => {
  for (const level of ['app', 'worker'] as const) {
    it.each([0, -1])(`${level} refuses revNo %s without reading serving`, async revNo => {
      const scope = level === 'worker' ? owner : { level, app: 'a', agent: 'g' };
      const identity = level === 'worker' ? worker : { app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } };
      const payload = { node: { id: 'c', revision: revNo }, revNo };
      const request = vi.fn().mockResolvedValueOnce(identity).mockResolvedValueOnce(level === 'worker' ? { compileWorkerBootPrompt: payload } : { compileAppAgentBootPrompt: payload });
      const result = await writeInstallPrompt({ request } as never, scope, { intent: 'compile' });
      expect(result.ok).toBe(false);
      expect(result.text).toContain('Couldn’t confirm whether the prompt was built');
      expect(result.text).not.toContain('Built revision');
      expect(result.text).not.toContain('Nothing changed');
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls.some(([query]) => String(query).includes('bootPromptServe'))).toBe(false);
    });
  }
});

// portal#1754 bullet 4 (hrn:node:hadronmemory.com:specs:cor:api:140:03): GUARD pins, green on main by design. A missing entity and a
// not-visible one both arrive as null from the server and must answer alike; a thrown read is unavailable.
describe('portal#1754 not visible answers like missing', () => {
  const app = { level: 'app' as const, app: 'a', agent: 'g' };
  const identity = { app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } };
  it.each([
    ['install memory', [{ installMemory: null }]],
    ['compiled node', [{ installMemory: { id: 'm' } }, { node: null }]],
  ])('GET: a null %s is absent, never unavailable', async (_n, reads) => {
    const request = vi.fn().mockResolvedValueOnce(identity);
    for (const r of reads) request.mockResolvedValueOnce(r);
    const view = await readInstallPrompt({ request } as never, app);
    expect(view).toMatchObject({ compiled: null, compiledReadFailed: false });
    // Every case answers the one same view, not just the two fields above.
    expect(view).toEqual({ key: 'appCompile:a:g', source: null, canStart: false, compiled: null, compiledReadFailed: false, pointerMatches: null });
  });
  it('approve: a null install memory and a null compiled node answer the same "changed" 409', async () => {
    const run = async (reads: unknown[]) => {
      const request = vi.fn().mockResolvedValueOnce(identity).mockResolvedValueOnce(identity);
      for (const r of reads) request.mockResolvedValueOnce(r);
      return writeInstallPrompt({ request } as never, app, { intent: 'approve', nodeId: 'c', revision: 3 });
    };
    const missing = await run([{ installMemory: null }]);
    const hidden = await run([{ installMemory: { id: 'm' } }, { node: null }]);
    expect(missing).toMatchObject({ ok: false, status: 409 });
    expect(hidden).toEqual(missing);
  });
  it('a thrown read is unavailable on both surfaces, never absent or changed', async () => {
    const get = vi.fn().mockResolvedValueOnce(identity).mockRejectedValueOnce(new Error('private'));
    expect(await readInstallPrompt({ request: get } as never, app)).toMatchObject({ compiledReadFailed: true });
    const approve = vi.fn().mockResolvedValueOnce(identity).mockResolvedValueOnce(identity).mockRejectedValueOnce(new Error('private'));
    expect(await writeInstallPrompt({ request: approve } as never, app, { intent: 'approve', nodeId: 'c', revision: 3 })).toMatchObject({ ok: false, status: 502 });
  });
});

describe('portal#2970 install compile pins and cleanups', () => {
  const memory = { installMemory: { id: 'im', urn: 'hrn:mem:example.com:install' } };
  it('a compile that built revision 1 is a success: the guard refuses only a revNo below 1', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(worker)
      .mockResolvedValueOnce({ compileWorkerBootPrompt: { node: { id: 'c', revision: 1, approvalStatus: { state: 'NOT_APPROVED' } }, revNo: 1 } })
      .mockResolvedValueOnce({ worker: { bootPromptServe: null } })
      .mockResolvedValueOnce(worker);
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('Built revision 1.');
  });
  it('a compile with revNo 0 is still an unknown outcome (the other side of the bound)', async () => {
    const request = vi.fn().mockResolvedValueOnce(worker).mockResolvedValueOnce({ compileWorkerBootPrompt: { node: { id: 'c' }, revNo: 0 } });
    const result = await writeInstallPrompt({ request } as never, owner, { intent: 'compile' });
    expect(result.ok).toBe(false);
    expect(result.text).toContain('Couldn’t confirm whether the prompt was built');
  });
  it.each([
    ['worker', owner],
    ['App', { level: 'app' as const, app: 'a', agent: 'g' }],
  ])('reading the %s install asks for the install memory once', async (_level, who) => {
    const request = vi.fn(async (query: string) => {
      if (query === INSTALL_MEMORY_QUERY) return memory;
      if (query.includes('CompileWorkerIdentity')) return worker;
      if (query.includes('CompileInstallIdentity')) return { app: { id: 'a', appAgents: [{ agent: { id: 'g' }, bootPromptRef: null }] } };
      return { node: null };
    });
    await readInstallPrompt({ request } as never, who);
    expect(request.mock.calls.filter(([query]) => query === INSTALL_MEMORY_QUERY)).toHaveLength(1);
  });
  it('the install read still names the source and the compiled node from that one memory', async () => {
    const request = vi.fn(async (query: string, vars?: { ref?: string; memoryRef?: string }) => {
      if (query === INSTALL_MEMORY_QUERY) return memory;
      if (query.includes('CompileWorkerIdentity')) return worker;
      if (query.includes('InstallBootNode')) return { node: vars?.ref === 'boot:workers:w:source' ? { id: 's', urn: 'hrn:node:example.com:install:s', name: 'Source' } : null };
      return {};
    });
    const view = await readInstallPrompt({ request } as never, owner);
    expect(view.source).toMatchObject({ id: 's', memoryId: 'im' });
    expect(view.canStart).toBe(false);
    const lookups = request.mock.calls.filter(([query]) => query.includes('InstallBootNode')).map(([, vars]) => vars);
    expect(lookups).toEqual([{ ref: 'boot:workers:w:source', memoryRef: 'im' }, { ref: 'boot:workers:w:compiled', memoryRef: 'im' }]);
  });
  it('the provenance read asks for exactly one shared page of rows', async () => {
    const request = vi.fn().mockResolvedValueOnce({ compiledPromptProvenance: { items: [], total: 0, hasMore: false, pruned: false } });
    await readProvenance({ request } as never, 'c', 3, 40);
    expect(PROVENANCE_PAGE_SIZE).toBeGreaterThan(0);
    expect(request.mock.calls[0][0]).toBe(PROVENANCE);
    expect(request.mock.calls[0][1]).toEqual({ nodeRef: 'c', revNo: 3, offset: 40, limit: PROVENANCE_PAGE_SIZE });
  });
  it('a rejected install-memory read offers no Start and marks the compiled read unavailable', async () => {
    const request = vi.fn(async (query: string) => {
      if (query === INSTALL_MEMORY_QUERY) throw new Error('private');
      if (query.includes('CompileWorkerIdentity')) return worker;
      return { node: null };
    });
    expect(await readInstallPrompt({ request } as never, owner)).toMatchObject({ source: null, canStart: false, compiled: null, compiledReadFailed: true });
    expect(request.mock.calls.filter(([query]) => query === INSTALL_MEMORY_QUERY)).toHaveLength(1);
  });
  it('a rejected source read offers no Start but the compiled read still succeeds from the same memory', async () => {
    const compiledNode = { node: { id: 'c', urn: 'hrn:node:example.com:install:boot:compiled', revision: 3, content: 'compiled', approvalStatus: { state: 'NOT_APPROVED', approval: null }, lintWarnings: null } };
    const memory = { installMemory: { id: 'im', urn: 'hrn:mem:example.com:install' } };
    const request = vi.fn(async (query: string, vars?: { ref?: string }) => {
      if (query === INSTALL_MEMORY_QUERY) return memory;
      if (query.includes('CompileWorkerIdentity')) return worker;
      if (query.includes('InstallBootNode')) {
        if (vars?.ref === 'boot:workers:w:source') throw new Error('private');
        return { node: { id: 'c' } };
      }
      return compiledNode;
    });
    const view = await readInstallPrompt({ request } as never, owner);
    expect(view).toMatchObject({ source: null, canStart: false, compiledReadFailed: false });
    expect(view.compiled).toMatchObject({ id: 'c', revision: 3 });
  });
});
