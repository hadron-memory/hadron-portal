import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Report from '$lib/components/InstallGrantReport.svelte';
import History from '../../routes/app/apps/[appId]/grants/GrantHistory.svelte';
import { fixtureGrant } from '../../routes/app/apps/[appId]/grants/grants.fixture';

describe('install report presentation', () => {
  it('shows all outcomes, exact skip reason and pending wording', () => {
    const body = render(Report, { props: { appId: 'app-1', report: {
      written: [{ requestNodeId: 'node-a', grantId: 'grant-a' }],
      alreadyPending: [{ requestNodeId: 'node-b', grantId: 'grant-b' }],
      skipped: ['NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE', 'FUTURE_REASON'].map((reason) => ({ requestNodeId: 'node-c', reason })),
    } } }).body;
    for (const expected of ['Written — pending signature', 'Already pending signature', 'node-a', 'grant-a', 'node-b', 'grant-b', 'node-c', 'NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE', 'FUTURE_REASON', 'allow nothing']) expect(body).toContain(expected);
    expect(body).toContain('/app/apps/app-1/grants');
  });
  it('leaves the empty statement to the install summary, never repeating it in the section', () => {
    expect(render(Report, { props: { appId: 'a', report: { written: [], alreadyPending: [], skipped: [] } } }).body).not.toContain('No grant requests were reported.');
  });
  it('shows an unreadable requesting agent as its id and omits it when absent', () => {
    const grant = { ...fixtureGrant, requestedByAgentId: 'agent-private' };
    expect(render(History, { props: { grant } }).body).toContain('Requested by agent');
    expect(render(History, { props: { grant } }).body).toContain('agent-private');
    expect(render(History, { props: { grant: fixtureGrant } }).body).not.toContain('Requested by agent');
  });
});
