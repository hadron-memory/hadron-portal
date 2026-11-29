<!--
  portal#2322 — a red banner on every App page while the App's team is dark
  (hadron-server#4531's teamHealth; hrn:node:hadronmemory.com:specs:cor:agt:050:34). The banner is the
  banner's own background read: it never holds a page's first screen (ruling
  0273), it refreshes on the interval below so it is never left on from stale
  state, and it is never dismissable while the episode is open (a dismiss
  would be an acknowledgement the platform does not have — gate reading 3).

  What it shows is the server's answer and nothing else (gate reading 1):
  `dark` and `episodeStart` verbatim, the duration and the wake counts as
  display formatting, counts and ages only, never message text. A viewer the
  gate refuses is told nothing — no banner, no toast, no error (`hidden`,
  indistinguishable from an App that doesn't exist — gate reading 2). A
  failed read says it could not check, never that the team is fine.
-->
<script module>
  /** The refresh interval: the banner re-reads the server's answer each minute (stated in the PR). */
  export const DARK_TEAM_BANNER_REFRESH_MS = 60_000;
</script>

<script lang="ts">
  import { fmtRunTime } from '$lib/flow/runs';
  import { t } from '$lib/i18n/t';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { fmtDuration, wakeStats } from '$lib/team-health/present';
  import type { TeamHealthRead } from '$lib/server/app-team-health';

  let { appId }: { appId: string } = $props();

  // The read shown is the last AUTHORITATIVE answer (ok or hidden): null
  // until the first one lands. A late answer from an earlier poll never
  // clobbers a newer one; a teardown stops everything. A failed poll never
  // overwrites an open episode (local seat P3-4 on #2718): one blipped read
  // must not hide the red banner — the 2026-11-19 incident this banner exists
  // for — so the banner holds until an ok or hidden answer replaces it, and
  // the amber "couldn't check" shows only while no open episode is held.
  let read = $state<TeamHealthRead | null>(null);
  let seq = 0;

  // Gate reading 1, as one predicate: an episode is open exactly when the
  // SERVER said `dark` with an `episodeStart`. Anything else — including
  // workers older than the window — is not darkness, and `dark:true` without
  // an `episodeStart` is malformed and refused, never rendered.
  function isOpenEpisode(r: TeamHealthRead | null): boolean {
    return r?.kind === 'ok' && r.value.dark === true && r.value.episodeStart != null;
  }

  function cannotCheck(): void {
    if (!isOpenEpisode(read)) read = { kind: 'failed' };
  }

  async function poll(): Promise<void> {
    const mine = ++seq;
    try {
      const res = await fetch(`/app/apps/${appId}/team-health`, { headers: { accept: 'application/json' } });
      const next = (await res.json()) as TeamHealthRead;
      if (mine !== seq) return;
      if (next?.kind === 'ok' || next?.kind === 'hidden') read = next;
      else cannotCheck();
    } catch {
      if (mine === seq) cannotCheck();
    }
  }

  $effect(() => {
    void poll();
    const id = setInterval(() => void poll(), DARK_TEAM_BANNER_REFRESH_MS);
    return () => clearInterval(id);
  });

  const value = $derived(read?.kind === 'ok' ? read.value : null);
  const dark = $derived(isOpenEpisode(read));
  const stats = $derived(value ? wakeStats(value.workers) : { count: 0, oldestSeconds: null });
  const elapsed = $derived(dark ? Math.floor((Date.now() - Date.parse(value!.episodeStart!)) / 1000) : 0);
  const rosterHref = $derived(`/app/apps/${appId}?tab=staff`);
  const wakesText = $derived(
    stats.count === 1
      ? t('app.teamHealth.banner.wakes.one', '{count} worker has an unacknowledged wake (oldest {age}).', {
          count: stats.count,
          age: fmtDuration(stats.oldestSeconds ?? 0),
        })
      : t('app.teamHealth.banner.wakes.other', '{count} workers have unacknowledged wakes (oldest {age}).', {
          count: stats.count,
          age: fmtDuration(stats.oldestSeconds ?? 0),
        }),
  );
</script>

{#if dark}
  <div class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200" data-testid="dark-team-banner">
    <!--
      The live region announces only STATIC content: the title and the roster
      link. The clock line below it (duration, wake ages) mutates on every
      refresh, so it sits outside every live region — a screen reader hears
      "This team is dark." once per episode, not the whole card re-read every
      minute (hrn:node:hadronmemory.com:hadron-portal:review:ticking-content-outside-live-region,
      per portal#1215/#1240). And this box mounts unread — when the first
      answer lands — so the region is inserted EMPTY (deferFirst) and fills
      after the first paint: the arrival is a change inside an already-live
      region
      (hrn:node:hadronmemory.com:hadron-portal:review:live-region-persistent-not-conditionally-mounted).
    -->
    <LiveRegion deferFirst data-testid="dark-team-region">
      <p class="font-semibold">
        <span aria-hidden="true">⛔</span>
        {t('app.teamHealth.banner.title', 'This team is dark.')}
        <a href={rosterHref} class="ml-2 font-medium underline">{t('app.teamHealth.banner.link', 'Open roster')}</a>
      </p>
    </LiveRegion>
    <p class="mt-1" data-testid="dark-team-clock">
      {t('app.teamHealth.banner.since', 'Dark since {start} ({zone}) — {duration}.', {
        start: fmtRunTime(value!.episodeStart!),
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        duration: fmtDuration(elapsed),
      })}
      {#if stats.count > 0}{wakesText}{/if}
    </p>
  </div>
{:else if read?.kind === 'failed'}
  <div class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="dark-team-banner-unknown">
    <LiveRegion deferFirst data-testid="dark-team-region">
      {t('app.teamHealth.banner.unknown', 'Couldn’t check whether this team is dark.')}
      <a href={rosterHref} class="ml-1 font-medium underline">{t('app.teamHealth.banner.link', 'Open roster')}</a>
    </LiveRegion>
  </div>
{/if}
