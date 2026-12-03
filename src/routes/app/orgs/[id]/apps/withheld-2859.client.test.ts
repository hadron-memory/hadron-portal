/** portal#2859: a withheld settings cell in the org Apps table reads "Not shown", never "—" (which reads as empty). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { deleteOrgAppSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.restoreAllMocks(); });

const base = { urn: 'hrn:app:acme.com:x', appType: 'WORKSTATION', createdAt: '2026-10-01T00:00:00.000Z', agent: null, agents: [], memberCount: 1, surfaces: [] };

async function mountTable(apps: unknown[]) {
  setStubPage('https://example.test/app/orgs/org-1/apps', { id: 'org-1' });
  const m = mountComponent(Page as never, {
    data: { org: { id: 'org-1', name: 'Acme' }, apps, keyCounts: {}, deleteForm: await superValidate(zod4(deleteOrgAppSchema), { errors: false }) },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}
const column = (target: Element, header: string) => {
  const col = [...target.querySelectorAll('th')].findIndex((th) => th.textContent?.trim().startsWith(header));
  return [...target.querySelectorAll('tbody tr')].map((tr) => tr.querySelectorAll('td')[col]?.textContent?.trim());
};

describe('org Apps table, withheld cells (#2859)', () => {
  const withheld = { ...base, id: 'a1', name: 'Alpha', createUserPermission: null, identifyUserMethod: null, sessionTimeoutSeconds: null, anonymousTtlDays: null };
  const owned = { ...base, id: 'a2', name: 'Bravo', createUserPermission: 'EXPLICIT', identifyUserMethod: 'SECRET', sessionTimeoutSeconds: 1800, anonymousTtlDays: 0 };

  it('reads each withheld cell "Not shown" and a real value as before, including a real 0', async () => {
    const target = await mountTable([withheld, owned]);
    expect(column(target, 'Identify users')).toEqual(['Not shown', 'SECRET']);
    expect(column(target, 'Create users')).toEqual(['Not shown', 'EXPLICIT']);
    expect(column(target, 'Session timeout')).toEqual(['Not shown', '30m']);
    expect(column(target, 'Anon TTL')).toEqual(['Not shown', '0d']);
  });
});
