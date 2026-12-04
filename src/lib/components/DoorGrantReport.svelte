<script lang="ts">
  // portal#2979: the grant-requests report of the doors that can reach several Apps, shown under each App.
  import InstallGrantReport from '$lib/components/InstallGrantReport.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { reportAppIds, type DoorGrantOutcome } from '$lib/grants/door-report';
  import { installReportSummary } from '$lib/grants/install-report';
  import { t } from '$lib/i18n/t';

  // Mounted before there is an outcome, so the status region exists when one arrives.
  let { outcome }: { outcome?: DoorGrantOutcome | null } = $props();

  const report = $derived(outcome?.kind === 'report' ? outcome.report : null);
  const appIds = $derived(report ? reportAppIds(report) : []);
  const apps = $derived(outcome?.kind === 'report' ? outcome.apps : {});
  const forApp = (id: string) => ({
    written: report!.written.filter((e) => e.appId === id),
    alreadyPending: report!.alreadyPending.filter((e) => e.appId === id),
    skipped: report!.skipped.filter((e) => e.appId === id),
  });
</script>

<LiveRegion>
  {#if report}
    <p class="text-sm">{appIds.length ? installReportSummary(report) : t('grants.door-report.none', 'No grant requests to report for Apps you manage.')}</p>
  {:else if outcome?.kind === 'unsupported'}
    <p class="text-sm">{t('grants.door-report.unsupported', 'This server did not return a grant request report. Pending grants are listed on each App’s grants page.')}</p>
  {:else if outcome?.kind === 'unavailable'}
    <p class="text-sm">{t('grants.door-report.unavailable', 'The grant request report could not be read. Pending grants are listed on each App’s grants page.')}</p>
  {/if}
</LiveRegion>
{#if report}
  <section class="space-y-3 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700" aria-label={t('install.report.title', 'Grant requests')}>
    <h2 class="font-semibold">{t('install.report.title', 'Grant requests')}</h2>
    {#if appIds.length}
      <p class="text-sm">{t('install.report.pending-help', 'Requests allow nothing until a person signs the pending grants. Skipped requests remain in the agent’s memory.')}</p>
    {/if}
    <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('grants.door-report.managed-only', 'Apps you don’t manage are not shown.')}</p>
    {#each appIds as id (id)}
      <div class="space-y-2">
        <div>
          <p class="break-all font-medium">{apps[id]?.name ?? id}</p>
          {#if apps[id]?.urn}<div class="mt-1"><Urn value={apps[id].urn} type="app" /></div>{/if}
          <a class="text-sm text-indigo-700 underline dark:text-indigo-300" href={`/app/apps/${encodeURIComponent(id)}/grants`}>{t('install.report.grants-link', 'View grants')}</a>
        </div>
        <InstallGrantReport report={forApp(id)} rowsOnly />
      </div>
    {/each}
  </section>
{/if}
