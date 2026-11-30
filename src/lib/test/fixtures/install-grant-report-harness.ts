import { mount } from 'svelte';
import Report from '$lib/components/InstallGrantReport.svelte';
const SIX = ['NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE'];
const LONG = 'node-' + 'x'.repeat(120);
/** `short`: six rows (one written, one pending, four skipped); `long`: more than a page, with an unbroken 120-character identifier. */
export function mountReport(target: HTMLElement, scenario: 'short' | 'long' = 'short') {
  const report = scenario === 'short'
    ? { written: [{ requestNodeId: 'request-1', grantId: 'grant-1' }], alreadyPending: [{ requestNodeId: 'request-2', grantId: 'grant-2' }],
        skipped: ['NOT_ALLOWED', 'NO_ACTION', 'TERMS_INVALID', 'REQUEST_UNREADABLE'].map((reason, i) => ({ requestNodeId: `request-${i + 3}`, reason })) }
    : { written: Array.from({ length: 6 }, (_, i) => ({ requestNodeId: i === 0 ? LONG : `long-w${i}`, grantId: `long-g${i}` })), alreadyPending: [],
        skipped: Array.from({ length: 9 }, (_, i) => ({ requestNodeId: `long-s${i}`, reason: SIX[i % 6] })) };
  return mount(Report, { target, props: { appId: 'app-1', report } });
}
