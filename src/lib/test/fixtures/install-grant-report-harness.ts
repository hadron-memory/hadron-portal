import { mount } from 'svelte';
import Report from '$lib/components/InstallGrantReport.svelte';
export function mountReport(target: HTMLElement) {
  return mount(Report, { target, props: { appId: 'app-1', report: {
    written: [{ requestNodeId: 'request-1', grantId: 'grant-1' }],
    alreadyPending: [{ requestNodeId: 'request-2', grantId: 'grant-2' }],
    skipped: [{ requestNodeId: 'request-3', reason: 'NOT_ALLOWED' }],
  } } });
}
