import { mount } from 'svelte';
import Report from '$lib/components/InstallGrantReport.svelte';
import type { InstallGrantReport } from '$lib/grants/install-report';
export function mountReport(target: HTMLElement, report?: InstallGrantReport) {
  return mount(Report, { target, props: { appId: 'app-1', report: report ?? {
    written: [{ requestNodeId: 'request-1', grantId: 'grant-1' }],
    alreadyPending: [{ requestNodeId: 'request-2', grantId: 'grant-2' }],
    skipped: [{ requestNodeId: 'request-3', reason: 'NOT_ALLOWED' }],
  } } });
}
