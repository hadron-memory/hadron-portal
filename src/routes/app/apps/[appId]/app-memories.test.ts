import { describe, expect, it, vi } from 'vitest';
vi.mock('$lib/server/api', () => ({ gqlClient: vi.fn() }));
import { OPTIONAL_LIST_TIMEOUT_MS } from '$lib/server/with-timeout';
import { gqlClient } from '$lib/server/api';
import { appMemoriesFromScope, withLinkedMemories, readAttachedMemories, attachMemory, detachMemory, APP_ATTACHED_MEMORIES_QUERY, DETACH_MEMORY_FROM_APP_MUTATION, canCreateAppMemory, readAppMemoryScope, readAttachableMemoriesPage, ATTACHABLE_MEMORIES_QUERY } from './app-memories';
import type { AppMemoryRow } from './app-memories';
it.each(['OWNER','ADMIN','CONTRIBUTOR','READER'])('creation visibility follows the current user org role %s', role => {
 expect(canCreateAppMemory({members:[{role,user:{id:'me'}},{role:'OWNER',user:{id:'other'}}]},'me')).toBe(['OWNER','ADMIN'].includes(role));
});
it('fails closed without a known org membership or signed-in user',()=>{
 expect(canCreateAppMemory(null,'me')).toBe(false);
 expect(canCreateAppMemory({members:[{role:'OWNER',user:{id:'other'}}]},'me')).toBe(false);
 expect(canCreateAppMemory({members:[{role:'OWNER',user:{id:'me'}}]},null)).toBe(false);
});
// The list is the viewer's whole memory scope (hrn:node:hadronmemory.com:specs:cor:dmo:050:17), one row per memory, whatever put it in scope.
describe('the App memory list is the whole scope', () => {
  const row = (id: string, cls: string, kinds: string[]) => ({
    memoryId: id, memoryUrn: `hrn:mem:example.com:${id}`, name: `Memory ${id}`, class: cls, viewerCanWrite: true,
    sources: kinds.map(kind => ({ kind, agentId: null })),
  });
  it('keeps every source kind and carries each memory\'s class', () => {
    const scope = [row('mine', 'app', ['APP_MEMORY']), row('team', 'app', ['TEAM_SPACE']), row('agent', 'system', ['AGENT_SYSTEM']), row('own', 'personal', ['AGENT_LINK'])];
    expect(appMemoriesFromScope(scope, 'a')).toEqual([
      { id: 'mine', urn: 'hrn:mem:example.com:mine', name: 'Memory mine', class: 'app', appId: 'a' },
      { id: 'team', urn: 'hrn:mem:example.com:team', name: 'Memory team', class: 'app', appId: 'a' },
      { id: 'agent', urn: 'hrn:mem:example.com:agent', name: 'Memory agent', class: 'system', appId: 'a' },
      { id: 'own', urn: 'hrn:mem:example.com:own', name: 'Memory own', class: 'personal', appId: 'a' },
    ]);
  });
  it('is empty, not failed, for an empty scope; failed only when the scope was unavailable', () => {
    expect(appMemoriesFromScope([], 'a')).toEqual([]);
    expect(appMemoriesFromScope(null, 'a')).toBeNull();
  });
  it('reads the scope in full, page by page', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ appMemoryScope: { total: 2, items: [row('a1', 'app', ['TEAM_SPACE'])] } })
      .mockResolvedValueOnce({ appMemoryScope: { total: 2, items: [row('late', 'app', ['APP_MEMORY'])] } });
    expect((await readAppMemoryScope({ request } as never, 'a'))?.map(m => m.memoryId)).toEqual(['a1', 'late']);
    expect(request.mock.calls.map(c => c[1])).toEqual([{ appRef: 'a', limit: 200, offset: 0 }, { appRef: 'a', limit: 200, offset: 1 }]);
  });
});

// Adding an EXISTING memory: the server decides; the portal passes the three refs and speaks only fixed copy.
describe('attachMemory action', () => {
  const run = (fields: Record<string, string>, request: ReturnType<typeof vi.fn>) => {
    vi.mocked(gqlClient).mockReturnValue({ request } as never);
    const body = new FormData();
    for (const [k, v] of Object.entries({ _kind: 'attachAppMemory', ...fields })) body.set(k, v);
    return attachMemory({ request: new Request('http://x/', { method: 'POST', body }), params: { appId: 'app-1' }, locals: { token: 'tok' } });
  };
  it('attaches the chosen memory and reports success, sending no Agent', async () => {
    const request = vi.fn().mockResolvedValue({ attachMemoryToApp: { id: 'm1' } });
    const res = await run({ memoryId: 'm1' }, request) as { form: { message?: { type: string } } };
    expect(request.mock.calls[0][1]).toEqual({ memoryRef: 'm1', appRef: 'app-1' });
    expect(request.mock.calls[0][0]).not.toContain('agentRef');
    expect(res.form.message?.type).toBe('success');
  });
  it('refuses a request with no memory before asking the server', async () => {
    const request = vi.fn();
    await run({ memoryId: '' }, request);
    expect(request).not.toHaveBeenCalled();
  });
  it.each([['FORBIDDEN', 403], ['UNAUTHENTICATED', 401], ['APP_UNINSTALLED', 409], ['MEMORY_NOT_FOUND', 404], ['UNSUPPORTED_MEMORY_CLASS', 400], ['SOMETHING_ELSE', 500]])('answers a %s refusal with fixed copy and status %i, never server text', async (code, status) => {
    const request = vi.fn().mockRejectedValue({ response: { errors: [{ message: 'SECRET server text', extensions: { code } }] } });
    const res = await run({ memoryId: 'm1' }, request) as { status?: number; form?: { message?: { type: string; text: string } } };
    const text = JSON.stringify(res);
    expect(text).not.toContain('SECRET');
    expect(text).toContain('"error"');
    expect(text).toContain(String(status));
  });
  // portal#2635: the old attach rules are gone. Their codes are not special cases, and nothing says "owner", "renamed" or "limit".
  it.each(['MEMORY_ALREADY_APP_SCOPED', 'ORGANIZATION_MISMATCH', 'AGENT_NOT_INSTALLED'])('does not answer %s with the old copy', async (code) => {
    const request = vi.fn().mockRejectedValue({ response: { errors: [{ message: 'x', extensions: { code } }] } });
    const res = JSON.stringify(await run({ memoryId: 'm1' }, request));
    for (const old of ['already belongs to an App', 'different organization', 'personal and private memories', 'memory you own', 'Install an Agent']) expect(res).not.toContain(old);
    expect(res).toContain('500');
  });
  // Gravitus F1: the remedy for an uninstalled App is reinstalling it, not installing an Agent.
  it('answers APP_UNINSTALLED with its own copy, not the Agent remedy', async () => {
    const res = JSON.stringify(await run({ memoryId: 'm1' }, vi.fn().mockRejectedValue({ response: { errors: [{ message: 'x', extensions: { code: 'APP_UNINSTALLED' } }] } })));
    expect(res).toContain('Reinstall it');
    expect(res).not.toContain('Install an Agent');
  });
  it('says a system memory cannot be attached, and a missing or unreadable memory is one answer', async () => {
    const refuse = async (code: string) => JSON.stringify(await run({ memoryId: 'm1' }, vi.fn().mockRejectedValue({ response: { errors: [{ message: 'x', extensions: { code } }] } })));
    expect(await refuse('UNSUPPORTED_MEMORY_CLASS')).toContain('A system memory cannot be attached to an App.');
    expect(await refuse('MEMORY_NOT_FOUND')).toContain('couldn’t be found');
  });
});

// portal#1469 (Rico §10 P3-1): the org path above had the only timeout pin.
// The scope read a user-owned App takes needs the same bound — an outage is
// null (unavailable), never a partial or empty list, and the derive keeps
// that meaning instead of folding it into a successful [].
it('bounds an optional scope outage instead of hanging the App page (user-owned)',async()=>{
 vi.useFakeTimers();
 try {
  const pending=readAppMemoryScope({request:vi.fn(()=>new Promise(()=>{}))} as never,'a');
  let settled=false;void pending.then(()=>{settled=true;});
  // a deadline, not a window: still pending a tick before the boundary,
  // resolved to null at it — a late- or early-firing timer fails one leg.
  await vi.advanceTimersByTimeAsync(OPTIONAL_LIST_TIMEOUT_MS-1);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toBeNull();
  // the derive keeps null's meaning — unavailable, not a successful empty
  // list (the gate keeps both assertions in one pin by design)
  expect(appMemoriesFromScope(null,'a')).toBeNull();
 }finally{vi.useRealTimers();}
});

// #1451: a user-owned App has no org, so the offer follows the viewer's manage
// right on the App (the owner, per effectiveAccess). The server stays the gate.
describe('create offer for an App with no organization', () => {
  it('is shown to the viewer who can manage the App', () => {
    expect(canCreateAppMemory(null, 'me', { userOwned: true, canManageApp: true })).toBe(true);
  });
  it.each([false, null])('is hidden when manage is %s (not the owner, or unknown)', canManageApp => {
    expect(canCreateAppMemory(null, 'me', { userOwned: true, canManageApp })).toBe(false);
  });
  it('is hidden when signed out', () => {
    expect(canCreateAppMemory(null, null, { userOwned: true, canManageApp: true })).toBe(false);
  });
  it('does not widen an org-owned App: manage alone never offers it', () => {
    expect(canCreateAppMemory({ members: [{ role: 'READER', user: { id: 'me' } }] }, 'me', { userOwned: false, canManageApp: true })).toBe(false);
    expect(canCreateAppMemory({ members: [{ role: 'ADMIN', user: { id: 'me' } }] }, 'me', { userOwned: false, canManageApp: false })).toBe(true);
  });
});

// #1043: the projection is caller-specific (participant vs org reader). The
// client preserves the exact admitted leaf set rather than folding Agents.
describe('complete App memory scope', () => {
  const leaf = (n: number) => ({ memoryId: `m${n}`, memoryUrn: `hrn:mem:example.com:m${n}`, name: `M${n}`, class: 'knowledge', viewerCanWrite: false, sources: [{ kind: 'AGENT_LINK', agentId: 'role-agent' }] });
  it('drains server-clamped pages beyond twenty, preserving every leaf and no nested reads', async () => {
    const { readAppMemoryScope } = await import('./app-memories');
    const rows = Array.from({ length: 23 }, (_, n) => leaf(n));
    const request = vi.fn().mockResolvedValueOnce({ appMemoryScope: { items: rows.slice(0, 20), total: 23 } }).mockResolvedValueOnce({ appMemoryScope: { items: rows.slice(20), total: 23 } });
    expect(await readAppMemoryScope({ request } as never, 'a')).toEqual(rows);
    expect(request.mock.calls.map(c => c[1])).toEqual([{ appRef: 'a', limit: 200, offset: 0 }, { appRef: 'a', limit: 200, offset: 20 }]);
    expect(request.mock.calls.every(c => String(c[0]).includes('viewerCanWrite') && String(c[0]).includes('agentId'))).toBe(true);
  });
  it('distinguishes a refused scope from a successful empty scope', async () => {
    const { readAppMemoryScope } = await import('./app-memories');
    expect(await readAppMemoryScope({ request: vi.fn().mockRejectedValue(new Error('FORBIDDEN')) } as never, 'a')).toBeNull();
    expect(await readAppMemoryScope({ request: vi.fn().mockResolvedValue({ appMemoryScope: { items: [], total: 0 } }) } as never, 'a')).toEqual([]);
  });
  it('keeps non-participant reader scope without manufacturing a team space', async () => {
    const { readAppMemoryScope } = await import('./app-memories');
    const request = vi.fn().mockResolvedValue({ appMemoryScope: { items: [leaf(1)], total: 1 } });
    expect(await readAppMemoryScope({ request } as never, 'a')).toEqual([leaf(1)]);
  });
});

it('selects every leaf field used by summaries and upload selection (GraphQL AST)', async () => {
 const { parse, Kind } = await import('graphql');
 const { APP_MEMORY_SCOPE_QUERY } = await import('./app-memories');
 const operation=parse(APP_MEMORY_SCOPE_QUERY).definitions.find(d=>d.kind===Kind.OPERATION_DEFINITION)!;
 if(operation.kind!==Kind.OPERATION_DEFINITION)throw new Error('missing query');
 const scope=operation.selectionSet.selections.find(s=>s.kind===Kind.FIELD&&s.name.value==='appMemoryScope');
 if(scope?.kind!==Kind.FIELD)throw new Error('missing scope');
 const items=scope.selectionSet!.selections.find(s=>s.kind===Kind.FIELD&&s.name.value==='items');
 if(items?.kind!==Kind.FIELD)throw new Error('missing items');
 expect(items.selectionSet!.selections.filter(s=>s.kind===Kind.FIELD).map(s=>s.name.value)).toEqual(expect.arrayContaining(['memoryId','memoryUrn','name','class','viewerCanWrite','sources']));
 const sources=items.selectionSet!.selections.find(s=>s.kind===Kind.FIELD&&s.name.value==='sources');
 if(sources?.kind!==Kind.FIELD)throw new Error('missing sources');
 expect(sources.selectionSet!.selections.filter(s=>s.kind===Kind.FIELD).map(s=>s.name.value)).toEqual(['kind','agentId']);
});


// QA F2 / Gravitus F2: a linked memory is not an appMemoryScope row, so the list reads it from App.attachedMemories.
describe('linked memories in the App list', () => {
  const row = (id: string): AppMemoryRow => ({ id, urn: `hrn:mem:e:${id}`, name: id, class: 'knowledge', appId: null });
  it('adds each linked memory after the scope rows, once', () => {
    expect(withLinkedMemories([row('app')], [row('k'), row('app')])?.map(r => r.id)).toEqual(['app', 'k']);
  });
  it('leaves the scope alone when the link read failed, and stays unavailable when the scope is', () => {
    expect(withLinkedMemories([row('app')], null)?.map(r => r.id)).toEqual(['app']);
    expect(withLinkedMemories(null, [row('k')])).toBeNull();
  });
  it('reads name, URN and class of each link, and is null when the read fails or the App is unreadable', async () => {
    const memory = { id: 'k', urn: 'hrn:mem:e:k', name: 'K', class: 'knowledge' };
    expect(await readAttachedMemories({ request: vi.fn().mockResolvedValue({ app: { attachedMemories: [{ active: true, memory }] } }) } as never, 'a')).toEqual([{ ...memory, appId: null, link: { active: true } }]);
    expect(await readAttachedMemories({ request: vi.fn().mockResolvedValue({ app: null }) } as never, 'a')).toBeNull();
    expect(await readAttachedMemories({ request: vi.fn().mockRejectedValue(new Error('x')) } as never, 'a')).toBeNull();
  });
});

// portal#2674: detach a linked memory, and show an attachment that does not count right now as what it is.
describe('portal#2674: linked memories carry their link', () => {
  const row = (id: string): AppMemoryRow => ({ id, urn: `hrn:mem:e:${id}`, name: id, class: 'knowledge', appId: null });
  const link = (id: string, active = true): AppMemoryRow => ({ ...row(id), link: { active } });
  it('reads whether each link counts right now', () => {
    expect(APP_ATTACHED_MEMORIES_QUERY).toMatch(/attachedMemories\s*{\s*active\b/);
  });
  it('lists an inactive link, marked, rather than leaving it out or showing it plain', () => {
    const rows = withLinkedMemories([row('app')], [link('k', false)])!;
    expect(rows.map(r => r.id)).toEqual(['app', 'k']);
    expect(rows[1].link).toEqual({ active: false });
    expect(rows[0].link).toBeUndefined();
  });
  it('marks a scope row that is also a link, instead of dropping the link', () => {
    const rows = withLinkedMemories([row('k')], [link('k', false)])!;
    expect(rows).toHaveLength(1);
    expect(rows[0].link).toEqual({ active: false });
  });
});

describe('detachMemory action', () => {
  const run = (fields: Record<string, string>, request: ReturnType<typeof vi.fn>) => {
    vi.mocked(gqlClient).mockReturnValue({ request } as never);
    const body = new FormData();
    for (const [k, v] of Object.entries({ _kind: 'detachAppMemory', ...fields })) body.set(k, v);
    return detachMemory({ request: new Request('http://x/', { method: 'POST', body }), params: { appId: 'app-1' }, locals: { token: 'tok' } });
  };
  it('detaches the chosen memory with the two refs and reports success', async () => {
    const request = vi.fn().mockResolvedValue({ detachMemoryFromApp: true });
    const res = await run({ memoryId: 'm1' }, request) as { form: { message?: { type: string; text: string } } };
    expect(request.mock.calls[0][0]).toBe(DETACH_MEMORY_FROM_APP_MUTATION);
    expect(request.mock.calls[0][1]).toEqual({ memoryRef: 'm1', appRef: 'app-1' });
    expect(res.form.message?.type).toBe('success');
  });
  it('says the attachment is removed and the memory is not touched (hrn:node:hadronmemory.com:specs:cor:dmo:060:20), and never says deleted', async () => {
    const res = await run({ memoryId: 'm1' }, vi.fn().mockResolvedValue({ detachMemoryFromApp: true })) as { form: { message?: { text: string } } };
    expect(res.form.message?.text).toMatch(/attachment/i);
    expect(res.form.message?.text).not.toMatch(/\blink/i);
    expect(res.form.message?.text).not.toMatch(/delet/i);
  });
  it('refuses a request with no memory before asking the server, and says so', async () => {
    const request = vi.fn();
    const res = await run({ memoryId: '' }, request) as { status: number; data: { form: { message?: { type: string; text: string } } } };
    expect(request).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect(res.data.form.message).toMatchObject({ type: 'error', text: 'Choose a memory to detach and try again.' });
  });
  it.each([['FORBIDDEN', 403], ['UNAUTHENTICATED', 401], ['MEMORY_NOT_FOUND', 404], ['SOMETHING_ELSE', 500]])('answers a %s refusal with fixed copy and status %i, never server text', async (code, status) => {
    const request = vi.fn().mockRejectedValue({ response: { errors: [{ message: 'SECRET server text', extensions: { code } }] } });
    const res = await run({ memoryId: 'm1' }, request) as { status?: number; data?: { form: { message?: { type: string; text: string } } } };
    expect(res.status).toBe(status);
    expect(res.data?.form.message?.type).toBe('error');
    expect(JSON.stringify(res)).not.toContain('SECRET');
  });
  it('names who may detach only as the specs state it, in the FORBIDDEN copy', async () => {
    const res = JSON.stringify(await run({ memoryId: 'm1' }, vi.fn().mockRejectedValue({ response: { errors: [{ message: 'x', extensions: { code: 'FORBIDDEN' } }] } })));
    expect(res).toContain('made the attachment');
    expect(res).toContain('strict owner');
    expect(res).not.toMatch(/\blink/i);
    expect(res).toContain('manages this App');
  });
  // portal#2876 (hrn:node:hadronmemory.com:specs:cor:dmo:060:22, ruling D-2026-12-01-R2): an administrator or owner of the
  // memory's organization may also detach, for its knowledge, group and app memories only, never a personal or private one.
  it('names the memory organization’s administrator or owner, for knowledge, group and app memories only, in the FORBIDDEN copy', async () => {
    const res = await run({ memoryId: 'm1' }, vi.fn().mockRejectedValue({ response: { errors: [{ message: 'x', extensions: { code: 'FORBIDDEN' } }] } })) as { data?: { form: { message?: { text: string } } } };
    const text = res.data?.form.message?.text ?? '';
    expect(text).toMatch(/administrator or owner of its organization/);
    expect(text).toMatch(/knowledge, group or app memory/);
    expect(text).not.toMatch(/personal|private/i);
  });
});

// portal#2674: the picker is the server's attachableMemories door, one page per request (hadron-server#5393).
describe('readAttachableMemoriesPage', () => {
  const items = [{ id: 'a', urn: 'hrn:mem:e:a', name: 'A', visibility: null }];
  it('asks the server door for one page with the App, the text and the offset, and nothing else', async () => {
    const request = vi.fn().mockResolvedValue({ attachableMemories: { total: 31, items } });
    const got = await readAttachableMemoriesPage({ request } as never, 'app-1', { query: ' notes ', offset: 20 });
    expect(got).toEqual({ ok: true, memories: items, total: 31 });
    expect(request).toHaveBeenCalledTimes(1);
    const [doc, vars] = request.mock.calls[0];
    expect(doc).toContain('attachableMemories(appRef: $appRef');
    expect(doc).not.toContain('memories(filter');
    expect(vars).toEqual({ appRef: 'app-1', query: 'notes', limit: 10, offset: 20 });
    expect(ATTACHABLE_MEMORIES_QUERY).toBe(doc);
  });
  it('sends no text filter for a blank query', async () => {
    const request = vi.fn().mockResolvedValue({ attachableMemories: { total: 0, items: [] } });
    await readAttachableMemoriesPage({ request } as never, 'app-1', { query: '   ', offset: 0 });
    expect(request.mock.calls[0][1].query).toBeNull();
  });
  it.each(['FORBIDDEN', 'APP_UNINSTALLED', 'UNAUTHENTICATED'])('passes the refusal %s through as a code', async code => {
    const request = vi.fn().mockRejectedValue({ response: { errors: [{ message: 'secret', extensions: { code } }] } });
    expect(await readAttachableMemoriesPage({ request } as never, 'app-1', { query: '', offset: 0 })).toEqual({ ok: false, code });
  });
  it('reports any other failure as FAILED, never as an empty page', async () => {
    expect(await readAttachableMemoriesPage({ request: vi.fn().mockRejectedValue(new Error('offline')) } as never, 'app-1', { query: '', offset: 0 })).toEqual({ ok: false, code: 'FAILED' });
    expect(await readAttachableMemoriesPage({ request: vi.fn().mockResolvedValue({}) } as never, 'app-1', { query: '', offset: 0 })).toEqual({ ok: false, code: 'FAILED' });
  });
});

// portal#2859: attachedMemories answers null to a plain member: withheld, which is neither "none linked" nor a failed read.
describe('readAttachedMemories, withheld (#2859)', () => {
  it('names a null answer withheld, not unavailable and not an empty list', async () => {
    expect(await readAttachedMemories({ request: vi.fn().mockResolvedValue({ app: { attachedMemories: null } }) } as never, 'a')).toBe('withheld');
  });
  it('still reads a real empty list as none, and a failed read as unavailable', async () => {
    expect(await readAttachedMemories({ request: vi.fn().mockResolvedValue({ app: { attachedMemories: [] } }) } as never, 'a')).toEqual([]);
    expect(await readAttachedMemories({ request: vi.fn().mockRejectedValue(new Error('x')) } as never, 'a')).toBeNull();
  });
  it('leaves the scope rows as they are when the links are withheld', () => {
    const rows = [{ id: 'm1', urn: 'u', name: 'n', class: 'c', appId: 'a', link: null }] as never;
    expect(withLinkedMemories(rows, 'withheld')).toEqual(rows);
  });
});
