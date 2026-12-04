import { mount } from 'svelte';
import Report from '$lib/components/InstallGrantReport.svelte';
const SIX = ['NO_ACTION', 'ACTION_NOT_REGISTERED', 'VALUES_INVALID', 'TERMS_INVALID', 'NOT_ALLOWED', 'REQUEST_UNREADABLE'];
const LONG = 'node-' + 'x'.repeat(120);
const LONG_GRANT = 'grant-' + 'y'.repeat(120);
/** A code wider than any phone row: it may break inside a word rather than overflow (#2987). */
export const OVERWIDE_CODE = 'THIS_IS_AN_ABSURDLY_LONG_REASON_CODE_THAT_CANNOT_POSSIBLY_FIT_ON_A_PHONE_ROW_AT_ALL';
export const CODES = ['ACTION_NOT_REGISTERED', 'REQUEST_UNREADABLE', 'VALUES_INVALID', 'A_RATHER_LONG_FUTURE_REASON_CODE_NAME', OVERWIDE_CODE];
/**
 * `short`: six rows (one written, one pending, four skipped); `long`: more than a page, with an unbroken 120-character identifier;
 * `codes` (#2987): skipped rows whose reason codes are long enough to wrap in a phone-width row.
 */
export function mountReport(target: HTMLElement, scenario: 'short' | 'long' | 'codes' = 'short') {
  const report = scenario === 'codes'
    ? { written: [], alreadyPending: [], skipped: CODES.map((reason, i) => ({ requestNodeId: `codes-${i}`, reason })) }
    : scenario === 'short'
    ? { written: [{ requestNodeId: 'request-1', grantId: 'grant-1' }], alreadyPending: [{ requestNodeId: 'request-2', grantId: 'grant-2' }],
        skipped: ['NOT_ALLOWED', 'NO_ACTION', 'TERMS_INVALID', 'REQUEST_UNREADABLE'].map((reason, i) => ({ requestNodeId: `request-${i + 3}`, reason })) }
    : { written: Array.from({ length: 6 }, (_, i) => ({ requestNodeId: i === 0 ? LONG : `long-w${i}`, grantId: i === 0 ? LONG_GRANT : `long-g${i}` })), alreadyPending: [],
        skipped: Array.from({ length: 9 }, (_, i) => ({ requestNodeId: `long-s${i}`, reason: SIX[i % 6] })) };
  return mount(Report, { target, props: { appId: 'app-1', report } });
}
