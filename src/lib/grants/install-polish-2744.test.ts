import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import Report from '$lib/components/InstallGrantReport.svelte';
import History from '../../routes/app/apps/[appId]/grants/GrantHistory.svelte';
import { fixtureGrant } from '../../routes/app/apps/[appId]/grants/grants.fixture';

const reasons = ['NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE', 'FUTURE_REASON'];
describe('install report polish', () => {
  it('explains each unchanged skip code and makes no readability promise', () => {
    const html = render(Report, { props: { appId: 'a1', report: { written: [], alreadyPending: [], skipped: reasons.map((reason, i) => ({ requestNodeId: `n${i}`, reason })) } } }).body;
    for (const reason of reasons) expect(html).toContain(reason);
    const labels = ['No action was specified', 'Action is not registered', 'Values do not fit the action', 'Terms cannot be written', 'Request was not allowed', 'Request could not be read', 'Unknown reason'];
    const rows = html.match(/<tr\b[\s\S]*?<\/tr>/g) ?? [];
    for (const [index, reason] of reasons.entries()) {
      const row = rows.find(r => r.includes(reason));
      expect(row).toContain(labels[index]);
    }
    expect(html).toContain('remain in the agent’s memory');
    expect(html).not.toContain('remain readable');
  });
  it('separates requester label from name and shows the readable agent URN', () => {
    const grant = { ...fixtureGrant, requestedByAgentId: 'agent-1' };
    const html = render(History, { props: { grant, actors: { 'AGENT:agent-1': { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper' } } } }).body;
    expect(html.replace(/<[^>]+>/g, '')).toContain('Requested by agent: Helper');
    expect(html).toContain('hrn:agent:acme.com:helper');
  });
});
