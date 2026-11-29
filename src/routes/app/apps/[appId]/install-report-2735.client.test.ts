import { afterEach, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });
it('shows the unavailable report after a successful install on this App', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
  setStubPage('https://example.test/app/apps/a1?tab=settings', { appId: 'a1' });
  const data = await pageData();
  const form = { form: { ...data.addAgentForm, data: { ...data.addAgentForm.data, _kind: 'addAgent', agentId: 'agent-1' }, message: { type: 'success', text: 'Agent linked.', grantAppId: 'a1' } } };
  mounted = mountComponent(Page as never, { data, form } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  expect(mounted.target.textContent).toContain('The agent was installed, but its grant request report is unavailable.');
  const notice = [...mounted.target.querySelectorAll('p')].find(p => p.textContent?.includes('grant request report is unavailable'));
  expect(notice?.querySelector('a[href="/app/apps/a1/grants"]')).not.toBeNull();
});

it('announces a successful report in a persistent status region', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
  setStubPage('https://example.test/app/apps/a1?tab=settings', { appId: 'a1' });
  const data = await pageData();
  const form = { form: { ...data.addAgentForm, data: { ...data.addAgentForm.data, _kind: 'addAgent', agentId: 'agent-1' }, message: { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } };
  mounted = mountComponent(Page as never, { data, form } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  expect([...mounted.target.querySelectorAll('[role="status"]')].some(r => r.textContent?.includes('Grant request report ready'))).toBe(true);
});
