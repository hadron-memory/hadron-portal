import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Report from '$lib/components/InstallGrantReport.svelte';
import History from '../../routes/app/apps/[appId]/grants/GrantHistory.svelte';
import { fixtureGrant } from '../../routes/app/apps/[appId]/grants/grants.fixture';
import * as report from './install-report';

// portal#2744 items 1, 2, 3, 4. Wording follows the SDL descriptions of InstallGrantSkipReason, never a platform rule (FIT, AT0.11498.2).
const SIX = ['NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE'] as const;
const full = (reasons: string[]) => ({ appId: 'app-1', report: { written: [], alreadyPending: [], skipped: reasons.map((reason, i) => ({ requestNodeId: `node-${i}`, reason })) } });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('item 4: skip reasons', () => {
  it('gives each of the six known reasons its own plain label, beside the unchanged code', () => {
    const labels = SIX.map((code) => (report as unknown as { skipReasonLabel(c: string): string }).skipReasonLabel(code));
    expect(new Set(labels).size).toBe(6);
    for (const label of labels) expect(label.trim()).not.toBe('');
    const body = text(render(Report, { props: full([...SIX]) }).body);
    SIX.forEach((code, i) => { expect(body).toContain(code); expect(body).toContain(labels[i]); });
  });
  it('shows an unknown code verbatim with a generic label, never blank or merged', () => {
    const body = text(render(Report, { props: full(['FUTURE_REASON', 'OTHER_FUTURE']) }).body);
    expect(body).toContain('FUTURE_REASON'); expect(body).toContain('OTHER_FUTURE');
    const generic = (report as unknown as { skipReasonLabel(c: string): string }).skipReasonLabel('FUTURE_REASON');
    expect(generic.trim()).not.toBe('');
    for (const code of SIX) expect(generic).not.toBe((report as unknown as { skipReasonLabel(c: string): string }).skipReasonLabel(code));
  });
  it('does not word VALUES_INVALID as the requester\'s mistake, nor promise encrypted content is readable', () => {
    const f = (report as unknown as { skipReasonLabel(c: string): string }).skipReasonLabel;
    expect(f('VALUES_INVALID')).not.toMatch(/you |your |requester/i);
    const body = text(render(Report, { props: full(['REQUEST_UNREADABLE']) }).body);
    expect(body).toContain('remain in the agent’s memory');
    expect(body).not.toMatch(/remain readable|stays readable/i);
  });
});

describe('item 3: report visibility', () => {
  it('renders six rows, skipped included, in a scroller that grows to its rows', () => {
    const body = render(Report, { props: { appId: 'app-1', report: {
      written: [{ requestNodeId: 'w1', grantId: 'g1' }], alreadyPending: [{ requestNodeId: 'p1', grantId: 'g2' }],
      skipped: ['NOT_ALLOWED', 'NO_ACTION', 'TERMS_INVALID', 'VALUES_INVALID'].map((reason, i) => ({ requestNodeId: `s${i}`, reason })),
    } } }).body;
    for (const id of ['w1', 'p1', 's0', 's1', 's2', 's3']) expect(body).toContain(id);
    expect(body).toMatch(/max-height:\s*none/);
  });
});

describe('item 1: the announcement', () => {
  it('summarises the outcome truthfully: pending is never active, and skipped is counted', () => {
    const summary = (report as unknown as { installReportSummary(r: unknown): string }).installReportSummary({
      written: [{ requestNodeId: 'a', grantId: 'g' }], alreadyPending: [{ requestNodeId: 'b', grantId: 'h' }], skipped: [{ requestNodeId: 'c', reason: 'NO_ACTION' }, { requestNodeId: 'd', reason: 'NO_ACTION' }] });
    expect(summary).toMatch(/1 .*written/i); expect(summary).toMatch(/1 .*already pending/i); expect(summary).toMatch(/2 .*skipped/i);
    expect(summary).toMatch(/pending signature/i);
    expect(summary).not.toMatch(/\b(active|in effect|approved)\b/i);
  });
  it('says plainly that an empty report holds no requests', () => {
    const summary = (report as unknown as { installReportSummary(r: unknown): string }).installReportSummary({ written: [], alreadyPending: [], skipped: [] });
    expect(summary).toMatch(/no grant requests/i);
  });
});

describe('item 2: requester identity', () => {
  const requester = { id: 'agent-r', name: 'Requester Bot', urn: 'hrn:agent:acme.com:requester' };
  const grant = { ...fixtureGrant, requestedByAgentId: 'agent-r' };
  const holderOf = (name: string, urn: string) => ({ id: 'other', name, urn });
  const count = (html: string, needle: string) => html.split(needle).length - 1;
  it('separates the label from the name, and shows a readable agent\'s URN once', () => {
    const body = render(History, { props: { grant, actors: { 'AGENT:agent-r': requester }, holder: holderOf('Holder', 'hrn:agent:acme.com:holder') } }).body;
    expect(body).toContain('Requester Bot');
    expect(count(body, 'hrn:agent:acme.com:requester')).toBeGreaterThan(0);
    expect(body).not.toMatch(/Requested by agent:?\s*<\/span><span>Requester Bot/);
    expect(body).toMatch(/Requested by agent<\/(p|dt|span|div)>/);
  });
  it('does not repeat the holder\'s URN when the requester is the holder', () => {
    const held = { ...grant, holderKind: 'AGENT' as const, holderId: 'agent-r' };
    const body = render(History, { props: { grant: held, actors: { 'AGENT:agent-r': requester }, holder: requester } }).body;
    expect(body).toContain('Requester Bot');
    expect(count(body, 'hrn:agent:acme.com:requester')).toBe(0);
  });
  it('keeps the id-only fallback for an agent the viewer cannot read', () => {
    const body = render(History, { props: { grant } }).body;
    expect(body).toContain('agent-r'); expect(body).not.toContain('hrn:agent');
  });
});
