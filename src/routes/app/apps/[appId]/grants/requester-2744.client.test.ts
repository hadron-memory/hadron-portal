import { afterEach, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import GrantRecord from './GrantRecord.svelte';
import { fixtureGrant } from './grants.fixture';
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });
it('shows the shared holder/requester URN once and separates the requester label', async () => {
  const holder = { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper' };
  const grant = { ...fixtureGrant, holderKind: 'AGENT' as const, holderId: holder.id, requestedByAgentId: holder.id };
  mounted = mountComponent(GrantRecord as never, { grant, holder, actors: { 'AGENT:agent-1': holder } } as never) as Mounted<Record<string, unknown>>;
  const button = [...mounted.target.querySelectorAll('button')].find(b => b.textContent?.includes('Grant details'))!;
  button.click(); await tick(3);
  expect(mounted.target.textContent).toContain('Requested by agent: Helper');
  expect(mounted.target.querySelectorAll('[title="hrn:agent:acme.com:helper"]')).toHaveLength(1);
});
