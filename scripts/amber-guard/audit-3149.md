# Locally produced amber-guard bindings (#3149)

Read at `main` f07cae7bc3. Scope: groups 3 and 4 of the
[#3124 inventory](https://github.com/hadron-memory/hadron-portal/issues/3124#issuecomment-7655123230):
38 unresolved entries, 41 occurrences, whose values come from maps, helpers, derived
values, local data, snippet arguments and one `classList.toggle`. No production colour or
markup changed, and no exception was removed: the guard still cannot resolve these bindings.

26 entries are kept. 12 can produce a low-contrast value and are filed as #3160.
None of the values is light-mode `text-amber-50…700`.

**Recount after #3147 merged.** All 38 entries are unchanged on the merged baseline. #3147
added three local class bindings on the landing page (`pillar.digitClass`,
`pillar.textClass`, `cap.textClass`). They are not in this list: their baseline entries
carry their own reasons, and the landing contrast test measures them.

## How the ratios were read

Each `(light / dark)` pair is computed from the Tailwind palette with the overrides in
`src/app.css`, taking the lower of the two usual backdrops of a theme for translucent fills.
The threshold is 4.5:1 for text and 3:1 for non-text graphics. Every low value, and the
marginal ones, was then measured in Chromium from the dev server's compiled CSS by putting
the site's exact classes on a probe element over the backdrop read from source. That is a
check of the colour pairs, not a drive of the routes. Ratios of passing values are computed
only.

Outside these entries, `CommandBar.svelte`'s row description (`text-zinc-400`, dark
`text-zinc-500`; 2.62 / 3.67) was seen while reading and is in the same report.

| File | Exact baseline signature | Count | Values (light / dark) | Disposition |
| --- | --- | ---: | --- | --- |
| `src/lib/components/AppRunsTable.svelte` | ``dynamic class @ class="min-h-11 rounded border px-3 focus-visible:outline-2 focus-visible:outline-indigo-500 {pressedClass(activePressed)}"`` | 1 | `pressedClass`: pressed white on indigo-600, dark white on indigo-500 (5.07 / 3.96); not pressed zinc-900 on white, dark zinc-100 on zinc-900 (17.73 / 16.11) | **Low contrast** (pressed, dark): #3160 |
| `src/lib/components/AppRunsTable.svelte` | ``dynamic class @ class="min-h-11 rounded border px-3 focus-visible:outline-2 focus-visible:outline-indigo-500 {pressedClass(allPressed)}"`` | 1 | same `pressedClass` values as the Active button (5.07 / 3.96 pressed; 17.73 / 16.11 not) | **Low contrast** (pressed, dark): #3160 |
| `src/lib/components/ChatThread.svelte` | ``dynamic class @ class="flex-shrink-0 w-8 h-8 rounded-full {color.avatar} flex items-center justify-center flex-shrink-0 mt-1"`` | 1 | avatar fill by sender order: slate-400/500, slate-500/600, slate-600/700, slate-700/800 (light/dark). The initial on it is the `color.avatar_text` entry | **Low contrast** (first sender fill, light): #3160 |
| `src/lib/components/ChatThread.svelte` | ``dynamic class @ class="text-xs font-semibold {color.avatar_text}"`` | 1 | always `text-white dark:text-white`; on the four fills 2.63 / 4.77, 4.77 / 7.56, 7.56 / 10.34, 10.34 / 14.66 | **Low contrast** (first sender, light): #3160 |
| `src/lib/components/CommandBar.svelte` | ``dynamic class @ class="h-1.5 w-1.5 shrink-0 rounded-full {TINT.amber.dot}"`` | 1 | `bg-amber-500`: a decorative 6px dot beside the row's text; no text | Kept |
| `src/lib/components/CommandBar.svelte` | ``dynamic class @ class="h-1.5 w-1.5 shrink-0 rounded-full {TINT[row.command.tint].dot}"`` | 1 | `bg-blue-500`, `bg-violet-500`, `bg-emerald-500`, `bg-amber-500` or `bg-rose-500`: a decorative dot beside the row's text; no text | Kept |
| `src/lib/components/CommandBar.svelte` | ``dynamic class @ class={containerClass}`` | 1 | layout classes plus a border, fill and ring: tint 300/50 light or 700/950 dark (blue, violet, emerald, amber, rose), or zinc when untinted. No text colour | Kept |
| `src/lib/components/ElementSelector.svelte` | ``dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-medium {typeBadgeColor(el.type)}"`` | 1 | topic blue-700 on blue-100 (5.59 / 5.74); conversation amber-800 on amber-100 (6.41 / 6.30); stage and every other type zinc-600 on zinc-100, dark zinc-400 on zinc-800 (7.02 / 5.66) | Kept |
| `src/lib/components/NodeActionsMenu.svelte` | ``dynamic class @ class={itemClass}`` | 2 | danger item red-600, dark red-400 (4.56 / 6.13; on hover 4.34 / 5.16); other items zinc-700, dark zinc-200 (9.50 / 11.75 on hover) | **Low contrast** (danger on hover, light): #3160 |
| `src/lib/components/NodeApprovalBadge.svelte` | ``dynamic class @ class="rounded-full px-2 py-0.5 font-medium {toneClass}"`` | 1 | pass/approved/signed emerald-700 on emerald-50, dark emerald-300 (5.09 / 11.12); attention amber-800 on amber-50, dark amber-300 (6.88 / 11.73); otherwise zinc-600 on zinc-100, dark zinc-400 on zinc-800 (7.02 / 5.66) | Kept |
| `src/lib/components/NodeSignatures.svelte` | ``dynamic class @ class="rounded-full px-1.5 font-medium {toneClass(r.tone)}"`` | 1 | pass/approved/signed emerald-700 on emerald-50, dark emerald-300 (5.09 / 11.12); attention amber-800 on amber-50, dark amber-300 (6.88 / 11.73); otherwise zinc-600 on zinc-100, dark zinc-400 on zinc-800 (7.02 / 5.66) | Kept |
| `src/lib/components/NodeSignatures.svelte` | ``dynamic class @ class="rounded-full px-2 py-0.5 font-medium {toneClass(view.tone)}"`` | 1 | pass/approved/signed emerald-700 on emerald-50, dark emerald-300 (5.09 / 11.12); attention amber-800 on amber-50, dark amber-300 (6.88 / 11.73); otherwise zinc-600 on zinc-100, dark zinc-400 on zinc-800 (7.02 / 5.66) | Kept |
| `src/lib/components/NodeStatusIcons.svelte` | ``dynamic class @ class="relative inline-flex h-7 w-7 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 pointer-coarse:h-11 pointer-coarse:w-11 {discClass(kind, state.look)}"`` | 1 | icon-only button. Done: approval emerald-700 (4.73 / 10.76), signature sky-700 (5.10 / 9.37); attention amber-800 (6.41 / 11.34); not set zinc-400, dark zinc-500 (2.62 / 4.12, needs 3:1 as a non-text graphic) | **Low contrast** (not set, light): #3160 |
| `src/lib/components/NodeValidationBadge.svelte` | ``dynamic class @ class="rounded-full px-2 py-0.5 text-xs font-medium {toneClass}"`` | 1 | pass/approved/signed emerald-700 on emerald-50, dark emerald-300 (5.09 / 11.12); attention amber-800 on amber-50, dark amber-300 (6.88 / 11.73); otherwise zinc-600 on zinc-100, dark zinc-400 on zinc-800 (7.02 / 5.66) | Kept |
| `src/lib/components/TabRow.svelte` | ``dynamic class @ class={style('')}`` | 1 | base and fit classes set no colour. Selected indigo-600, dark indigo-400 (4.86 / 5.64); unselected zinc-500, dark zinc-400 (4.62 / 6.74), darker on hover | Kept |
| `src/lib/components/TabRow.svelte` | ``dynamic class @ class={style(item.id)}`` | 2 | same `style()` values as the More button | Kept |
| `src/lib/components/TerminalStatus.svelte` | ``dynamic class @ class="inline-block max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium {tone}"`` | 1 | `tone`: dark-state red (6.86 / 8.40), locked amber (6.41 / 10.40), busy indigo (5.59 / 7.02), otherwise zinc (9.50 / 10.07) | Kept |
| `src/lib/components/TerminalStatus.svelte` | ``dynamic class @ class="max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium {tone}"`` | 1 | same `tone` values (6.86 / 8.40, 6.41 / 10.40, 5.59 / 7.02, 9.50 / 10.07) | Kept |
| `src/lib/components/WorkerBadge.svelte` | ``dynamic class @ class="inline-flex items-center rounded-full bg-indigo-100 px-1.5 py-0.5 font-medium text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 {textSize}"`` | 1 | `textSize` is `text-[10px]` or `text-xs`, a size only; the literal colours beside it are 5.59 / 7.02 | Kept |
| `src/lib/components/WorkerBadge.svelte` | ``dynamic class @ class="inline-flex items-center rounded-full bg-zinc-200 px-1.5 py-0.5 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 {textSize}"`` | 1 | `textSize` is `text-[10px]` or `text-xs`, a size only; the literal colours beside it are 6.10 / 5.66 | Kept |
| `src/lib/components/agent-tasks/TaskFindings.svelte` | ``dynamic class @ class="{classes} [unicode-bidi:isolate]"`` | 1 | four literal arguments: zinc-800, dark zinc-200 (14.26 / 13.98); zinc-600, dark zinc-300 (7.40 / 11.99); two that set only font and wrapping and inherit their colour | Kept |
| `src/lib/components/agent-tester/DriftReport.svelte` | ``dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide {verdictClass(r.drift.verdict)}"`` | 1 | six verdict chips: emerald, red and zinc pairs; lowest 4.73 light, 5.24 dark | Kept |
| `src/lib/components/agent-tester/FixtureList.svelte` | ``dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide {verdictBadgeClass(f.capturedVerdict)}"`` | 1 | pass emerald-700 (4.73 / 6.38); fail red-700 (5.26 / 5.24); none zinc-500 on zinc-100, dark zinc-400 (4.39 / 5.66, 10px) | **Low contrast** (no verdict, light): #3160 |
| `src/lib/components/agent-tester/RunSummary.svelte` | ``dynamic class @ class="rounded-full px-2 py-0.5 font-medium {tally.class}"`` | 1 | passed emerald (4.73 / 9.63); failed red (5.26 / 7.94); not evaluated and errored zinc (7.02 / 5.66) | Kept |
| `src/lib/components/agent-tester/VerdictBadge.svelte` | ``dynamic class @ class="rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide {badgeClass}"`` | 1 | white on emerald-600 (3.65 both), red-600 (4.76) or zinc-500 (4.83) | **Low contrast** (pass, both themes): #3160 |
| `src/lib/components/agent-tester/VerdictBadge.svelte` | ``dynamic class @ class="rounded-md border p-3 text-sm {containerClass}"`` | 1 | border and fill only: emerald, red or zinc, 50 light and 950/900 dark. No text colour | Kept |
| `src/lib/components/assets/AssetTable.svelte` | ``dynamic class @ class="rounded-full px-2 py-0.5 text-xs font-medium {scanChipClass[row.scanStatus]}"`` | 1 | clean emerald (4.73 / 9.63); pending amber-800 (6.41 / 9.97); blocked red (5.26 / 7.94) | Kept |
| `src/lib/components/org/SigningStatus.svelte` | ``dynamic class @ class="inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium {badge.cls}"`` | 1 | off zinc (9.50 / 10.07); enforced green-800 on green-50 (6.78 / 13.64); not enforced amber-800 on amber-50 (6.88 / 13.35) | Kept |
| `src/routes/+layout.svelte` | ``dynamic classList @ document.documentElement.classList.toggle('dark', dark)`` | 1 | adds or removes the `dark` class on the document element: the theme switch itself, no colour value | Kept |
| `src/routes/+page.svelte` | ``dynamic class @ class="mb-3 inline-block rounded-full px-3 py-1 text-xs font-medium {uc.color}"`` | 1 | four use-case chips: indigo (5.59 / 7.18), sky (5.10 / 9.24), amber-800 (6.41 / 10.62), emerald (4.73 / 10.20) | Kept |
| `src/routes/app/account/api-keys/+page.svelte` | ``dynamic class @ class={labelInputClass}`` | 1 | the page's `inputClass`, plus `border-red-500 focus:border-red-500` on error: typed text passes; placeholder zinc-400, dark zinc-500 (2.56 / 3.67) | **Low contrast** (placeholder, both themes): #3160 |
| `src/routes/app/agents/[id]/+page.svelte` | ``dynamic class @ class="rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 {roleChipClass(m.role)}"`` | 1 | literal rgb values, so the app palette override does not apply: read-write (4.79 / 6.49), any other role (4.84 / 10.39). Disabled state is exempt | Kept |
| `src/routes/app/apps/[appId]/automations/[kind]/[ref]/+page.svelte` | ``dynamic class @ class="inline-block rounded-full px-2 py-0.5 text-xs font-medium {stateClass}"`` | 1 | adopted emerald-800 (6.68 / 9.98); changed red-800 (6.86 / 8.40); otherwise amber-900 (8.17 / 12.03) | Kept |
| `src/routes/app/commands/+layout.svelte` | ``dynamic class @ class={containerClass}`` | 1 | `space-y-6` or `max-w-3xl space-y-6`: layout only, no colour | Kept |
| `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte` | ``dynamic class @ class={jsonTokenClass[tok.type]}`` | 2 | key indigo (4.86 / 6.33); string emerald-600 (3.50 / 10.26); number amber-800, dark amber-400 (6.83 / 11.39); boolean and null purple (5.30 / 7.13); punctuation zinc-400, dark zinc-500 (2.51 / 4.12); plain inherits the block's zinc-800/300 | **Low contrast** (string light; punctuation both themes): #3160 |
| `src/routes/app/memories/[id]/nodes/[nodeId]/revisions/[revisionId]/+page.svelte` | ``dynamic class @ class="block px-4 {rowClass[line.kind]}"`` | 1 | same zinc (10.02 / 13.45); added emerald-900 on emerald-100 (8.53 / 11.82); removed red-900 on red-100 (8.24 / 11.14) | Kept |
| `src/routes/app/orgs/[id]/memories/+page.svelte` | ``dynamic class @ class="inline-block max-w-full rounded px-1.5 py-0.5 text-xs [overflow-wrap:anywhere] {badgeClass(m)}"`` | 1 | personal amber-800 (6.41 / 6.30); system purple-700 (5.99 / 6.14); PUBLIC green-700 on green-100 (4.496 / 6.46); otherwise zinc (7.02 / 5.66) | **Low contrast** (PUBLIC, light, marginal): #3160 |
| `src/routes/app/search/+page.svelte` | ``dynamic class @ class="mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium {meta.cls}"`` | 1 | org purple (5.99 / 8.70), memory blue (5.59 / 8.26), node sky (5.10 / 8.71), agent green (4.496 / 11.40), app amber-800 (6.41 / 9.97), AI config rose (5.04 / 7.98), task indigo (5.59 / 7.02), user and unknown types zinc (8.25 both) | **Low contrast** (agent, light, marginal): #3160 |
