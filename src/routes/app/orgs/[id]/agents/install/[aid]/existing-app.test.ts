import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_PUBLIC_QUERY, INSTALL_AGENT_INTO_APP_MUTATION, ORGANIZATIONS_QUERY, ORG_APPS_FOR_REGISTER_QUERY } from '$lib/server/queries';
const request = vi.fn();
const list = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: list }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn() }));
const org = { id: 'org-1', urn: 'hrn:org:acme.com', name: 'Acme', agents: [{ id: 'agent-1', urn: 'hrn:agent:acme.com:helper', name: 'Helper' }], apps: [] };
const app = { id: 'app-1', name: 'Existing', urn: 'hrn:app:acme.com:existing' };
beforeEach(() => {
  request.mockReset(); request.mockResolvedValue({ installAgentIntoApp: { grantRequests: { written: [], alreadyPending: [], skipped: [] } } });
  list.mockReset(); list.mockImplementation(async (_client, query) => query === ORGANIZATIONS_QUERY ? [org] : [app]);
});
async function install(appId = 'app-1') {
  const { actions } = await import('./+page.server');
  const fd = new FormData(); fd.set('_kind', 'installExistingApp'); fd.set('appId', appId);
  try { return await actions.installExisting!({ params: { id: 'org-1', aid: 'agent-1' }, locals: { token: 'tok' }, request: { formData: async () => fd } } as never); }
  catch (e) { return e; }
}
describe('#1003 install into an existing App', () => {
  it('nests the existing-App seed so a page-data refresh cannot rebind the live form', async () => {
    const { load } = await import('./+page.server');
    const result = await load({ params: { id: 'org-1', aid: 'agent-1' }, locals: { token: 'tok' }, parent: async () => ({}) } as never);
    if (!result) throw new Error('Expected install page data');
    expect(result.formSeeds.existingAppForm.id).toBe('installExistingApp');
    expect(result.formSeeds.existingAppForm.data.appId).toBe('');
    expect(Object.values(result).some(value => value && typeof value === 'object' && 'id' in value && value.id === 'installExistingApp')).toBe(false);
  });
  it('uses the existing install mutation with no App creation or override', async () => {
    expect(await install()).toMatchObject({ form: { message: { type: 'success', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } });
    expect(request).toHaveBeenCalledExactlyOnceWith(INSTALL_AGENT_INTO_APP_MUTATION, { appRef: 'app-1', agentRef: 'agent-1' });
    expect(list).toHaveBeenCalledWith(expect.anything(), ORG_APPS_FOR_REGISTER_QUERY, 'apps', { orgRef: 'org-1' });
  });
  it('returns the actual report to the installer', async () => {
    const report = { written: [{ requestNodeId: 'node-1', grantId: 'grant-1' }], alreadyPending: [{ requestNodeId: 'node-2', grantId: 'grant-2' }], skipped: [{ requestNodeId: 'node-3', reason: 'NO_ACTION' }] };
    request.mockResolvedValueOnce({ installAgentIntoApp: { grantRequests: report } });
    expect(await install()).toMatchObject({ form: { message: { type: 'success', grantAppId: 'app-1', grantRequests: report } } });
  });
  it('confirms the install and leaves a malformed report unavailable', async () => {
    request.mockResolvedValueOnce({ installAgentIntoApp: { grantRequests: { written: [], alreadyPending: [], skipped: [{ requestNodeId: 'node-1', reason: '' }] } } });
    const result = await install() as { form: { message: { type: string; grantRequests?: unknown; grantAppId: string } } };
    expect(result.form.message).toMatchObject({ type: 'success', grantAppId: 'app-1' });
    expect(result.form.message.grantRequests).toBeUndefined();
  });
  it('refuses an app outside the refreshed org list', async () => {
    expect(await install('foreign-app')).toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });
  it('a failed app read is an error, not an empty list', async () => {
    list.mockImplementation(async (_client, query) => { if (query === ORGANIZATIONS_QUERY) return [org]; throw new Error('gateway'); });
    expect(await install()).toMatchObject({ status: 503 });
    expect(request).not.toHaveBeenCalled();
  });
  it('retains selection on a duplicate install and writes only once', async () => {
    request.mockRejectedValueOnce({ response: { errors: [{ extensions: { code: 'DUPLICATE_APP_AGENT' } }] } });
    const result = await install() as { status: number; data: { form: { data: { appId: string }; errors: { appId: string[] } } } };
    expect(result.status).toBe(409);
    expect(result.data.form.data.appId).toBe('app-1');
    expect(result.data.form.errors.appId[0]).toContain('already installed');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('does not mistake a failed admission read for a missing agent', async () => {
    list.mockRejectedValueOnce(new Error('gateway'));
    expect(await install()).toMatchObject({ status: 503 });
    expect(request).not.toHaveBeenCalled();
  });

});

describe('an agent ref naming another server (portal#2967 site 9)', () => {
  it('install into an existing App answers 400 with the shared copy, not the not-found 404', async () => {
    request.mockReset();
    // Only the agent read refuses; the org list is the separate `list` mock, so the handler under test is reached.
    request.mockImplementation(async (query: string) => {
      if (query === AGENT_PUBLIC_QUERY) throw { response: { errors: [{ message: 'server prose about @instance', extensions: { code: 'FEDERATION_NOT_SUPPORTED' } }] } };
      return {};
    });
    const { actions } = await import('./+page.server');
    const fd = new FormData(); fd.set('_kind', 'installExistingApp'); fd.set('appId', 'app-1');
    let result: unknown;
    try { result = await actions.installExisting!({ params: { id: 'org-1', aid: 'hrn:agent:acme.com:helper@other.example' }, locals: { token: 'tok' }, request: { formData: async () => fd } } as never); } catch (e) { result = e; }
    expect(result).toMatchObject({ status: 400 });
    expect(JSON.stringify(result)).toContain('References to another Hadron server are not supported yet.');
  });
});
