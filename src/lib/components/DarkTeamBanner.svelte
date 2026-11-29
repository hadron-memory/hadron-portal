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
  import { fmtDuration, isTeamHealth, wakeStats, type TeamHealthRead } from '$lib/team-health/present';

  let { appId }: { appId: string } = $props();

  // The read shown is the last answer that was readable: null until the
  // first one lands. A late answer from an earlier poll never clobbers a
  // newer one (the seq guard). A failed poll never overwrites an open `ok`
  // episode: one blipped read must not hide the red banner (the 2026-11-19
  // incident this banner exists for), so that episode holds until an `ok` or
  // `hidden` answer replaces it. Anything else a failed poll lands on is the
  // amber "couldn't check" — including after a `hidden` answer, which is not
  // held: a viewer the gate refused has no episode to protect. An answer whose
  // body is neither a valid ok nor a hidden — an error page's JSON, a schema
  // change — is unreadable and degrades the same way.
  let read = $state<TeamHealthRead | null>(null);
  let seq = 0;

  /** Mutates `read`: a failed or unreadable poll becomes `failed` unless an open episode is held. */
  function degradeToFailed(): void {
    if (read?.kind !== 'ok' || read.value.dark !== true) read = { kind: 'failed' };
  }

  async function poll(): Promise<void> {
    const mine = ++seq;
    try {
      const res = await fetch(`/app/apps/${encodeURIComponent(appId)}/team-health`, { headers: { accept: 'application/json' } });
      const next = (await res.json()) as TeamHealthRead;
      if (mine !== seq) return;
      if (next?.kind === 'hidden') read = { kind: 'hidden' };
      else if (next?.kind === 'ok' && isTeamHealth(next.value)) read = { kind: 'ok', value: next.value };
      else degradeToFailed();
    } catch {
      if (mine === seq) degradeToFailed();
    }
  }

  $effect(() => {
    // appId is a dependency on purpose: SvelteKit reuses this layout across
    // App navigations, and one App's answer must never show on another — the
    // reset drops whatever was held for the previous App (blind seat P2 on
    // #2718).
    void appId;
    read = null;
    void poll();
    const id = setInterval(() => void poll(), DARK_TEAM_BANNER_REFRESH_MS);
    // A teardown stops everything: the interval dies AND seq moves past every
    // in-flight answer, so a late response writes nothing after an unmount or
    // an App switch.
    return () => {
      clearInterval(id);
      seq++;
    };
  });

  const value = $derived(read?.kind === 'ok' ? read.value : null);
  // Gate reading 1: the banner shows exactly when the SERVER says `dark` — a
  // missing or unparsable episodeStart never hides it; it only omits the
  // clock line, which needs a finite start.
  const dark = $derived(value?.dark === true);
  const startMs = $derived(dark && value?.episodeStart != null ? Date.parse(value.episodeStart) : NaN);
  const hasStart = $derived(Number.isFinite(startMs));
  const stats = $derived(value ? wakeStats(value.workers) : { count: 0, oldestSeconds: null });
  // Reads `value` on purpose: a successful refresh replaces the read with a
  // new object, which re-runs this — `startMs` alone would not, because a
  // derived that recomputes to the same number cuts the chain and the clock
  // would freeze. A FAILED poll replaces nothing, so during a held outage the
  // clock stands still at its last successful refresh; it trails the wall
  // clock by up to the refresh interval plus however long the outage lasts.
  // Fine at this granularity: the server's `episodeStart` line is what the
  // reader acts on, and the next ok answer corrects the duration.
  const elapsed = $derived(value != null && hasStart ? Math.floor((Date.now() - startMs) / 1000) : 0);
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
  <div class="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200" data-testid="dark-team-banner">
    <!--
      The live region announces only STATIC content: the title and the roster
      link. The clock and wake lines below it (duration, wake ages) mutate on
      every refresh, so they sit outside every live region — a screen reader
      hears "This team is dark." once per episode, not the whole card re-read
      every minute (hrn:node:hadronmemory.com:hadron-portal:review:ticking-content-outside-live-region,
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
    {#if hasStart}
      <p class="mt-1" data-testid="dark-team-clock">
        {t('app.teamHealth.banner.since', 'Dark since {start} ({zone}) — {duration}.', {
          start: fmtRunTime(value!.episodeStart!),
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          duration: fmtDuration(elapsed),
        })}
      </p>
    {/if}
    {#if stats.count > 0}
      <p class={hasStart ? 'mt-1' : ''} data-testid="dark-team-wakes">{wakesText}</p>
    {/if}
  </div>
{:else if read?.kind === 'failed'}
  <div class="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="dark-team-banner-unknown">
    <LiveRegion deferFirst data-testid="dark-team-region">
      {t('app.teamHealth.banner.unknown', 'Couldn’t check whether this team is dark.')}
      <a href={rosterHref} class="ml-1 font-medium underline">{t('app.teamHealth.banner.link', 'Open roster')}</a>
    </LiveRegion>
  </div>
{/if}
