/**
 * portal#2637 (P4): create and attach in a USER-OWNED App, for its owner and for a member who is not the owner.
 * The server is the authority on every list and every outcome (hrn:node:hadronmemory.com:specs:cor:dmo:060:20, S6, "No one else
 * reads it through the App"); these pins say the portal adds nothing of its own on that case: it offers what the server lists
 * for the viewer, filters nothing by organization, and shows exactly the scope and links the server returned to that viewer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_QUERY, APP_MEMBERS_QUERY, SELF_CAN_MANAGE_QUERY } from '$lib/server/queries';
import { APP_MEMORY_SCOPE_QUERY, APP_ATTACHED_MEMORIES_QUERY, APP_USER_MEMORY_CLASSES_QUERY, ATTACHABLE_MEMORIES_QUERY, ATTACH_MEMORY_TO_APP_MUTATION } from './app-memories';

const { mockRequest, mockFetchAllItems } = vi.hoisted(() => ({ mockRequest: vi.fn(), mockFetchAllItems: vi.fn() }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: mockFetchAllItems }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const APP = {
  id: 'app-1', name: 'Alice workspace', urn: 'hrn:app:alice:workspace', organizationId: null, appType: 'WORKSTATION',
  description: null, systemPrompt: null, createUserPermission: 'DENY', identifyUserMethod: 'USER_ID',
  sessionTimeoutSeconds: 3600, anonymousTtlDays: 14, agentId: null, agent: null,
};
// `role` is the VIEWER's own role on the App (the page shows it as their role), so it follows who is loading: a member is never served the owner's.
const appFor = (canManage: boolean) => ({ ...APP, role: canManage ? 'OWNER' : 'MEMBER' });
const scopeRow = (id: string, cls: string) => ({ memoryId: id, memoryUrn: `hrn:mem:${id}`, name: id, class: cls, viewerCanWrite: true, sources: [{ kind: 'APP_MEMORY', agentId: null }] });
const consoleSpies: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  mockRequest.mockReset(); mockFetchAllItems.mockReset();
  consoleSpies.push(vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'error').mockImplementation(() => {}));
});
afterEach(() => { while (consoleSpies.length) consoleSpies.pop()!.mockRestore(); });

/** One viewer's load of a user-owned App. `scope`, `linked` and `classes` are what the server returns to THAT viewer. */
async function loadAs(opts: { userId: string; canManage: boolean; scope: ReturnType<typeof scopeRow>[]; linked?: { active: boolean; memory: { id: string; urn: string; name: string; class: string } }[]; classes?: string[] }) {
  mockRequest.mockImplementation(async (query: string) => {
    if (query === APP_QUERY) return { app: appFor(opts.canManage) };
    if (query === APP_MEMBERS_QUERY) return { app: { members: [] } };
    if (query === SELF_CAN_MANAGE_QUERY) return { effectiveAccess: { canManage: opts.canManage } };
    if (query === APP_ATTACHED_MEMORIES_QUERY) return { app: { attachedMemories: opts.linked ?? [] } };
    if (query === APP_USER_MEMORY_CLASSES_QUERY) return { app: { viewerAppUserMemoryClasses: opts.classes ?? [] } };
    return { appNodesPage: { items: [], total: 0, hasMore: false } };
  });
  mockFetchAllItems.mockImplementation(async (_c: unknown, query: string) => (query === APP_MEMORY_SCOPE_QUERY ? opts.scope : []));
  const { load } = await import('./+page.server');
  return (await load({
    params: { appId: 'app-1' }, locals: { token: 'tok', user: { id: opts.userId } }, parent: async () => ({}), depends: () => {},
    url: new URL('http://localhost/app/apps/app-1?tab=memory'),
  } as unknown as Parameters<typeof load>[0])) as Record<string, any>;
}
const names = (r: Record<string, any>) => (r.appMemories as { id: string }[]).map(m => m.id);

describe('portal#2637 create in a user-owned App', () => {
  it('a member who is not the owner is offered their own memory, exactly the classes the server lists, and no app-owned create', async () => {
    const r = await loadAs({ userId: 'bob', canManage: false, scope: [], classes: ['personal', 'private'] });
    expect(r.viewerMemoryClasses).toEqual(['personal', 'private']);
    expect(r.canCreateMemory).toBe(false);
  });
  it('a member who already holds a private memory is offered personal only, and one holding both is offered nothing', async () => {
    expect((await loadAs({ userId: 'bob', canManage: false, scope: [], classes: ['personal'] })).viewerMemoryClasses).toEqual(['personal']);
    expect((await loadAs({ userId: 'bob', canManage: false, scope: [], classes: [] })).viewerMemoryClasses).toEqual([]);
  });
  it('the owner is offered both the app-owned create and their own memory', async () => {
    const r = await loadAs({ userId: 'alice', canManage: true, scope: [], classes: ['personal', 'private'] });
    expect(r.canCreateMemory).toBe(true);
    expect(r.viewerMemoryClasses).toEqual(['personal', 'private']);
  });
  it('the class read names the route App and no one else', async () => {
    await loadAs({ userId: 'bob', canManage: false, scope: [], classes: ['private'] });
    const call = mockRequest.mock.calls.find(c => c[0] === APP_USER_MEMORY_CLASSES_QUERY)!;
    expect(call[1]).toEqual({ ref: 'app-1' });
  });
});

describe('portal#2637 lists on the App page show the viewer exactly what the server returned to them', () => {
  const alicePrivate = scopeRow('alice-private', 'private');
  const bobPersonal = scopeRow('bob-personal', 'personal');
  const team = scopeRow('team', 'app');
  it('the owner and the member each get their own scope: the portal merges in no other viewer\'s row', async () => {
    const owner = await loadAs({ userId: 'alice', canManage: true, scope: [team, alicePrivate] });
    expect(names(owner)).toEqual(['team', 'alice-private']);
    expect((owner.appMemoryScope as { memoryId: string }[]).map(m => m.memoryId)).toEqual(['team', 'alice-private']);
    const member = await loadAs({ userId: 'bob', canManage: false, scope: [team, bobPersonal] });
    expect(names(member)).toEqual(['team', 'bob-personal']);
    expect((member.appMemoryScope as { memoryId: string }[]).map(m => m.memoryId)).toEqual(['team', 'bob-personal']);
    expect(names(member)).not.toContain('alice-private');
  });
  it('the scope is read once, for the App only: no viewer id or other member in the request', async () => {
    await loadAs({ userId: 'bob', canManage: false, scope: [team, bobPersonal] });
    const reads = mockFetchAllItems.mock.calls.filter(c => c[1] === APP_MEMORY_SCOPE_QUERY);
    expect(reads).toHaveLength(1);
    expect(reads[0][3]).toEqual({ appRef: 'app-1' });
  });
  it('a memory a member attached shows in that member\'s list under its own name and URN, and in the owner\'s only if the server returned it to the owner', async () => {
    const attached = { active: true, memory: { id: 'bob-personal', urn: 'hrn:mem:bob-personal', name: 'Bob personal', class: 'personal' } };
    const member = await loadAs({ userId: 'bob', canManage: false, scope: [team], linked: [attached] });
    expect(member.appMemories).toContainEqual({ id: 'bob-personal', urn: 'hrn:mem:bob-personal', name: 'Bob personal', class: 'personal', appId: null, link: { active: true } });
    // The server returns the owner no such link: the owner's page shows none, and the portal does not recover it from the member's scope.
    const owner = await loadAs({ userId: 'alice', canManage: true, scope: [team], linked: [] });
    expect(names(owner)).toEqual(['team']);
  });
});

describe('portal#2637 attach in a user-owned App uses the same picker as an organization App', () => {
  it('the picker\'s query carries the App and the typed text only: no organization and no organization-less filter of the portal\'s own', () => {
    expect(ATTACHABLE_MEMORIES_QUERY).not.toMatch(/organization/i);
    expect(ATTACHABLE_MEMORIES_QUERY).toMatch(/attachableMemories\(appRef: \$appRef, query: \$query, limit: \$limit, offset: \$offset\)/);
  });
  it('the picker\'s read for a user-owned App names the App and passes the page through unfiltered, whatever the memory\'s tenant', async () => {
    const { readAttachableMemoriesPage } = await import('./app-memories');
    const items = [
      { id: 'k1', urn: 'hrn:mem:acme.com:kb', name: 'KB', visibility: 'ORGANIZATION' },
      { id: 'l1', urn: 'hrn:mem:other.com:linked', name: 'Linked elsewhere', visibility: null },
      { id: 'p1', urn: 'hrn:mem:bob:personal', name: 'Mine', visibility: null },
    ];
    const client = { request: vi.fn().mockResolvedValue({ attachableMemories: { items, total: 3 } }) };
    const page = await readAttachableMemoriesPage(client as never, 'app-1', { query: '', offset: 0 });
    expect(page).toEqual({ ok: true, memories: items, total: 3 });
    expect(client.request.mock.calls[0][1]).toEqual({ appRef: 'app-1', query: null, limit: expect.any(Number), offset: 0 });
  });
  it('the attach action sends the chosen memory and the route App only, for a member as for the owner', async () => {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    fd.set('_kind', 'attachAppMemory'); fd.set('memoryId', 'bob-personal');
    mockRequest.mockResolvedValue({ attachMemoryToApp: { id: 'bob-personal', urn: 'hrn:mem:bob-personal', name: 'Bob personal' } });
    const result = await actions.attachMemory({ request: { formData: async () => fd }, params: { appId: 'app-1' }, locals: { token: 'tok', user: { id: 'bob' } } } as never) as any;
    expect(result.form.message.type).toBe('success');
    expect(mockRequest.mock.calls[0][0]).toBe(ATTACH_MEMORY_TO_APP_MUTATION);
    expect(mockRequest.mock.calls[0][1]).toEqual({ memoryRef: 'bob-personal', appRef: 'app-1' });
  });
});
