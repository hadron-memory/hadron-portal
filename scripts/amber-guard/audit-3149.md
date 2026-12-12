# Locally produced amber-guard bindings (#3149)

Read at `main` f07cae7bc3. Scope: groups 3 and 4 of the
[#3124 inventory](https://github.com/hadron-memory/hadron-portal/issues/3124#issuecomment-7655123230):
38 unresolved entries, 41 occurrences, whose values come from maps, helpers, derived
values, local data, snippet arguments and one `classList.toggle`. No production colour or
markup changed.

**All 38 exceptions stay in the baseline**, whatever their disposition: the guard still
cannot resolve these bindings. None of the values is light-mode `text-amber-50…700`.

**Recount after #3147 merged.** All 38 entries are unchanged on the merged baseline. #3147
added three local class bindings on the landing page (`pillar.digitClass`,
`pillar.textClass`, `cap.textClass`). They are not in this list: their baseline entries
carry their own reasons, and the landing contrast test measures them.

## Dispositions

| Disposition | Meaning | Entries |
| --- | --- | ---: |
| Every value passes | Each value listed for the entry meets its threshold in both themes on the backdrops measured | 20 |
| Low contrast, #3160 | At least one value, or text drawn on a fill the binding sets, is below its threshold | 14 |
| No ratio | The binding sets only layout, the theme class, or a decorative dot beside a text label | 4 |

"Kept" is not a disposition here: the exception is kept in every case. "Low contrast" says the
binding needs a colour fix, which #3160 carries.

Each entry first quotes the strings its binding returns, then measures the colour cases they lead
to. Where a string sets no colour of its own, the measured text and fill are the ones it inherits
or changes.

Thresholds: 4.5:1 for text, 3:1 for a non-text graphic (marked `(3:1)`). Failing figures are bold.
Disabled states are exempt and not listed.

## How each ratio was measured

Every figure below was measured in Chromium against the colour variables of the dev server's
compiled stylesheet: the value's fill (if it sets one) is composited over the backdrop read
from source, then the text colour over that. Where a value can sit on more than one backdrop
(a plain, hovered or card surface), the lower ratio is given. Figures are truncated to two
decimals, so a value just under 4.5 reads as 4.49. Classes are listed as written in source,
so each row can be recomputed. This measures the colour pairs; the real routes were not driven.

`CommandBar.svelte`'s palette row description (`text-zinc-400`, dark `text-zinc-500`) is
outside these entries. It was seen while reading and is in #3160.

## Entries

### 1. `src/lib/components/AppRunsTable.svelte`

`` dynamic class @ class="min-h-11 rounded border px-3 focus-visible:outline-2 focus-visible:outline-indigo-500 {pressedClass(activePressed)}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- pressed: `border-indigo-600 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500`
- not pressed: `border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pressed | text-white bg-indigo-600 dark:bg-indigo-500 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.07 | **3.96** |
| not pressed | text-zinc-900 bg-white dark:bg-zinc-900 dark:text-zinc-100 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 17.72 | 16.12 |

### 2. `src/lib/components/AppRunsTable.svelte`

`` dynamic class @ class="min-h-11 rounded border px-3 focus-visible:outline-2 focus-visible:outline-indigo-500 {pressedClass(allPressed)}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- pressed: `border-indigo-600 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500`
- not pressed: `border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pressed | text-white bg-indigo-600 dark:bg-indigo-500 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.07 | **3.96** |
| not pressed | text-zinc-900 bg-white dark:bg-zinc-900 dark:text-zinc-100 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 17.72 | 16.12 |

### 3. `src/lib/components/ChatThread.svelte`

`` dynamic class @ class="flex-shrink-0 w-8 h-8 rounded-full {color.avatar} flex items-center justify-center flex-shrink-0 mt-1" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- sender 1: `bg-slate-400 dark:bg-slate-500`
- sender 2: `bg-slate-500 dark:bg-slate-600`
- sender 3: `bg-slate-600 dark:bg-slate-700`
- sender 4: `bg-slate-700 dark:bg-slate-800`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| sender 1: white initial on slate-400 / slate-500 | text-white bg-slate-400 dark:bg-slate-500 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **2.63** | 4.76 |
| sender 2: white initial on slate-500 / slate-600 | text-white bg-slate-500 dark:bg-slate-600 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.76 | 7.58 |
| sender 3: white initial on slate-600 / slate-700 | text-white bg-slate-600 dark:bg-slate-700 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.58 | 10.36 |
| sender 4: white initial on slate-700 / slate-800 | text-white bg-slate-700 dark:bg-slate-800 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 10.36 | 14.62 |

### 4. `src/lib/components/ChatThread.svelte`

`` dynamic class @ class="text-xs font-semibold {color.avatar_text}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- every sender: `text-white dark:text-white`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| sender 1: white initial on slate-400 / slate-500 | text-white bg-slate-400 dark:bg-slate-500 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **2.63** | 4.76 |
| sender 2: white initial on slate-500 / slate-600 | text-white bg-slate-500 dark:bg-slate-600 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.76 | 7.58 |
| sender 3: white initial on slate-600 / slate-700 | text-white bg-slate-600 dark:bg-slate-700 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.58 | 10.36 |
| sender 4: white initial on slate-700 / slate-800 | text-white bg-slate-700 dark:bg-slate-800 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 10.36 | 14.62 |

### 5. `src/lib/components/CommandBar.svelte`

`` dynamic class @ class="h-1.5 w-1.5 shrink-0 rounded-full {TINT.amber.dot}" ``

Count 1. **No text or meaningful graphic colour, no ratio.**

Produces, verbatim:

- always: `bg-amber-500`


### 6. `src/lib/components/CommandBar.svelte`

`` dynamic class @ class="h-1.5 w-1.5 shrink-0 rounded-full {TINT[row.command.tint].dot}" ``

Count 1. **No text or meaningful graphic colour, no ratio.**

Produces, verbatim:

- blue: `bg-blue-500`
- violet: `bg-violet-500`
- emerald: `bg-emerald-500`
- amber: `bg-amber-500`
- rose: `bg-rose-500`


### 7. `src/lib/components/CommandBar.svelte`

`` dynamic class @ class={containerClass} ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- always (base): `flex items-stretch overflow-hidden rounded-md border transition-colors`
- blue, dark: `border-blue-700/70 bg-blue-950/40`
- blue, light: `border-blue-300 bg-blue-50`
- blue, ring when activated: `ring-blue-500/40`
- violet, dark: `border-violet-700/70 bg-violet-950/40`
- violet, light: `border-violet-300 bg-violet-50`
- violet, ring when activated: `ring-violet-500/40`
- emerald, dark: `border-emerald-700/70 bg-emerald-950/40`
- emerald, light: `border-emerald-300 bg-emerald-50`
- emerald, ring when activated: `ring-emerald-500/40`
- amber, dark: `border-amber-700/70 bg-amber-950/40`
- amber, light: `border-amber-300 bg-amber-50`
- amber, ring when activated: `ring-amber-500/40`
- rose, dark: `border-rose-700/70 bg-rose-950/40`
- rose, light: `border-rose-300 bg-rose-50`
- rose, ring when activated: `ring-rose-500/40`
- no tint, activated, dark: `border-zinc-500 bg-zinc-900 ring-1 ring-zinc-500`
- no tint, activated, light: `border-zinc-400 bg-white ring-1 ring-zinc-300`
- idle, dark: `border-zinc-700 bg-zinc-800/70`
- idle, light: `border-zinc-200 bg-zinc-100`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| idle: typed text | bg-zinc-100 / dark bg-zinc-800/70; text-zinc-900 / text-zinc-100 | white | zinc-950 | 16.12 | 15.30 |
| idle: placeholder and argument hint | bg-zinc-100 / dark bg-zinc-800/70; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.38** | **3.48** |
| idle: clear icon | bg-zinc-100 / dark bg-zinc-800/70; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.38** (3:1) | 3.48 |
| idle: run icon | bg-zinc-100 / dark bg-zinc-800/70; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.38** (3:1) | 6.41 |
| activated, no tint: typed text | bg-white / dark bg-zinc-900; text-zinc-900 / text-zinc-100 | white | zinc-950 | 17.72 | 16.12 |
| activated, no tint: placeholder and argument hint | bg-white / dark bg-zinc-900; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.62** | **3.67** |
| activated, no tint: clear icon | bg-white / dark bg-zinc-900; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.62** (3:1) | 3.67 |
| activated, no tint: run icon | bg-white / dark bg-zinc-900; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.62** (3:1) | 6.75 |
| blue tint: typed text | bg-blue-50 / dark bg-blue-950/40; text-zinc-900 / text-zinc-100 | white | zinc-950 | 16.28 | 16.62 |
| blue tint: placeholder and argument hint | bg-blue-50 / dark bg-blue-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.41** | **3.78** |
| blue tint: clear icon | bg-blue-50 / dark bg-blue-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.41** (3:1) | 3.78 |
| blue tint: run icon | bg-blue-50 / dark bg-blue-950/40; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.41** (3:1) | 6.96 |
| violet tint: typed text | bg-violet-50 / dark bg-violet-950/40; text-zinc-900 / text-zinc-100 | white | zinc-950 | 16.15 | 16.98 |
| violet tint: placeholder and argument hint | bg-violet-50 / dark bg-violet-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.39** | **3.86** |
| violet tint: clear icon | bg-violet-50 / dark bg-violet-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.39** (3:1) | 3.86 |
| violet tint: run icon | bg-violet-50 / dark bg-violet-950/40; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.39** (3:1) | 7.11 |
| emerald tint: typed text | bg-emerald-50 / dark bg-emerald-950/40; text-zinc-900 / text-zinc-100 | white | zinc-950 | 16.82 | 16.76 |
| emerald tint: placeholder and argument hint | bg-emerald-50 / dark bg-emerald-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.48** | **3.81** |
| emerald tint: clear icon | bg-emerald-50 / dark bg-emerald-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.48** (3:1) | 3.81 |
| emerald tint: run icon | bg-emerald-50 / dark bg-emerald-950/40; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.48** (3:1) | 7.02 |
| amber tint: typed text | bg-amber-50 / dark bg-amber-950/40; text-zinc-900 / text-zinc-100 | white | zinc-950 | 17.08 | 16.82 |
| amber tint: placeholder and argument hint | bg-amber-50 / dark bg-amber-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.52** | **3.83** |
| amber tint: clear icon | bg-amber-50 / dark bg-amber-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.52** (3:1) | 3.83 |
| amber tint: run icon | bg-amber-50 / dark bg-amber-950/40; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.52** (3:1) | 7.05 |
| rose tint: typed text | bg-rose-50 / dark bg-rose-950/40; text-zinc-900 / text-zinc-100 | white | zinc-950 | 16.13 | 17.23 |
| rose tint: placeholder and argument hint | bg-rose-50 / dark bg-rose-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.38** | **3.92** |
| rose tint: clear icon | bg-rose-50 / dark bg-rose-950/40; text-zinc-400 / text-zinc-500 | white | zinc-950 | **2.38** (3:1) | 3.92 |
| rose tint: run icon | bg-rose-50 / dark bg-rose-950/40; text-zinc-400 / text-zinc-400 | white | zinc-950 | **2.38** (3:1) | 7.22 |

### 8. `src/lib/components/ElementSelector.svelte`

`` dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-medium {typeBadgeColor(el.type)}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- topic: `bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300`
- conversation: `bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300`
- stage, and any other type: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| topic | bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.59 | 5.71 |
| conversation | bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.36 | 6.28 |
| stage, and any other type | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 9. `src/lib/components/NodeActionsMenu.svelte`

`` dynamic class @ class={itemClass} ``

Count 2. **Low contrast, filed as #3160.**

Produces, verbatim:

- always (base): `block w-full px-3 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800`
- danger: `text-red-600 dark:text-red-400`
- otherwise: `text-zinc-700 dark:text-zinc-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| danger | text-red-600 dark:text-red-400 | white | zinc-900 | 4.76 | 6.13 |
| danger, hover | text-red-600 bg-zinc-100 dark:bg-zinc-800 dark:text-red-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **4.33** | 5.15 |
| other | text-zinc-700 dark:text-zinc-200 | white | zinc-900 | 10.43 | 13.96 |
| other, hover | text-zinc-700 bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-200 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 9.48 | 11.74 |

### 10. `src/lib/components/NodeApprovalBadge.svelte`

`` dynamic class @ class="rounded-full px-2 py-0.5 font-medium {toneClass}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- approved: `bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`
- attention: `bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
- otherwise: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| approved | text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 | 11.09 |
| attention | text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.83 | 11.78 |
| any other tone | text-zinc-600 bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 11. `src/lib/components/NodeSignatures.svelte`

`` dynamic class @ class="rounded-full px-1.5 font-medium {toneClass(r.tone)}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- signed: `bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`
- attention: `bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
- otherwise: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| signed | text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 | 11.09 |
| attention | text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.83 | 11.78 |
| any other tone | text-zinc-600 bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 12. `src/lib/components/NodeSignatures.svelte`

`` dynamic class @ class="rounded-full px-2 py-0.5 font-medium {toneClass(view.tone)}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- signed: `bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`
- attention: `bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
- otherwise: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| signed | text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 | 11.09 |
| attention | text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.83 | 11.78 |
| any other tone | text-zinc-600 bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 13. `src/lib/components/NodeValidationBadge.svelte`

`` dynamic class @ class="rounded-full px-2 py-0.5 text-xs font-medium {toneClass}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- pass: `bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300`
- attention: `bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300`
- otherwise: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pass | text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 | 11.09 |
| attention | text-amber-800 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.83 | 11.78 |
| any other tone | text-zinc-600 bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 14. `src/lib/components/NodeStatusIcons.svelte`

`` dynamic class @ class="relative inline-flex h-7 w-7 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 pointer-coarse:h-11 pointer-coarse:w-11 {discClass(kind, state.look)}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- approval done: `bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300`
- signature done: `bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300`
- attention: `bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300`
- not set: `text-zinc-400 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:bg-zinc-800`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| approval done | bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 4.72 (3:1) | 10.64 |
| signature done | bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 (3:1) | 9.45 |
| attention | bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.36 (3:1) | 11.41 |
| not set | text-zinc-400 dark:text-zinc-500 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | **2.51** (3:1) | 3.67 |
| not set, hover | text-zinc-400 bg-zinc-100 dark:text-zinc-500 dark:bg-zinc-800 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **2.38** (3:1) | 3.08 |

### 15. `src/lib/components/TabRow.svelte`

`` dynamic class @ class={style('')} ``

Count 1. **Every value passes.**

Produces, verbatim:

- every tab (base): `pointer-coarse:min-h-11 border-b-2 px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-indigo-500 focus-visible:outline-offset-[-2px]`
- selected and wider than the column: `min-w-0 max-w-full whitespace-normal break-words text-left`
- otherwise (fit): `shrink-0 whitespace-nowrap`
- selected: `border-indigo-500 text-indigo-600 dark:text-indigo-400`
- not selected: `border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| selected | text-indigo-600 dark:text-indigo-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 4.85 | 5.63 |
| not selected | text-zinc-500 dark:text-zinc-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 4.62 | 6.75 |
| not selected, hover | text-zinc-700 dark:text-zinc-200 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 9.99 | 13.96 |

The item buttons, item links and the More button are children of one row element and set no resting or hover fill of their own, so each sits directly on the page or card surface the row is placed on. All four surfaces are measured.

### 16. `src/lib/components/TabRow.svelte`

`` dynamic class @ class={style(item.id)} ``

Count 2. **Every value passes.**

Produces, verbatim:

- every tab (base): `pointer-coarse:min-h-11 border-b-2 px-4 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-indigo-500 focus-visible:outline-offset-[-2px]`
- selected and wider than the column: `min-w-0 max-w-full whitespace-normal break-words text-left`
- otherwise (fit): `shrink-0 whitespace-nowrap`
- selected: `border-indigo-500 text-indigo-600 dark:text-indigo-400`
- not selected: `border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| selected | text-indigo-600 dark:text-indigo-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 4.85 | 5.63 |
| not selected | text-zinc-500 dark:text-zinc-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 4.62 | 6.75 |
| not selected, hover | text-zinc-700 dark:text-zinc-200 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 9.99 | 13.96 |

The item buttons, item links and the More button are children of one row element and set no resting or hover fill of their own, so each sits directly on the page or card surface the row is placed on. All four surfaces are measured.

### 17. `src/lib/components/TerminalStatus.svelte`

`` dynamic class @ class="inline-block max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium {tone}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- dark: `bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300`
- locked: `bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300`
- busy: `bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300`
- otherwise: `bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| dark | bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.85 | 8.42 |
| locked | bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.36 | 10.40 |
| busy | bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.59 | 7.05 |
| any other state | bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 9.48 | 10.08 |

### 18. `src/lib/components/TerminalStatus.svelte`

`` dynamic class @ class="max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium {tone}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- dark: `bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300`
- locked: `bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300`
- busy: `bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300`
- otherwise: `bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| dark | bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.85 | 8.42 |
| locked | bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.36 | 10.40 |
| busy | bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.59 | 7.05 |
| any other state | bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 9.48 | 10.08 |

### 19. `src/lib/components/WorkerBadge.svelte`

`` dynamic class @ class="inline-flex items-center rounded-full bg-indigo-100 px-1.5 py-0.5 font-medium text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 {textSize}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- size xs: `text-[10px]`
- otherwise: `text-xs`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| size xs (text-[10px]) or sm (text-xs): same colours | bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.59 | 7.05 |

### 20. `src/lib/components/WorkerBadge.svelte`

`` dynamic class @ class="inline-flex items-center rounded-full bg-zinc-200 px-1.5 py-0.5 font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 {textSize}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- size xs: `text-[10px]`
- otherwise: `text-xs`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| size xs (text-[10px]) or sm (text-xs): same colours | bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.08 | 5.67 |

### 21. `src/lib/components/agent-tasks/TaskFindings.svelte`

`` dynamic class @ class="{classes} [unicode-bidi:isolate]" ``

Count 1. **Every value passes.**

Produces, verbatim:

- finding text: `select-text whitespace-pre-wrap break-words text-zinc-800 dark:text-zinc-200`
- severity: `[overflow-wrap:anywhere] font-mono`
- finding id: `break-all font-mono`
- finding text in the disposition form: `line-clamp-3 select-text whitespace-pre-wrap break-words text-sm text-zinc-600 dark:text-zinc-300`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| finding text (its own colour) | text-zinc-800 dark:text-zinc-200 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 14.27 | 13.96 |
| severity (inherits the table cell colour) | text-zinc-600 dark:text-zinc-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 7.39 | 6.75 |
| finding id (inherits the table cell colour) | text-zinc-600 dark:text-zinc-400 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 7.39 | 6.75 |
| finding text in the disposition form | text-zinc-600 dark:text-zinc-300 | white, zinc-50 (lowest on zinc-50) | zinc-950, zinc-900 (lowest on zinc-900) | 7.39 | 11.99 |

### 22. `src/lib/components/agent-tester/DriftReport.svelte`

`` dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide {verdictClass(r.drift.verdict)}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- still-passing: `bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300`
- still-failing: `bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300`
- newly-passing: `bg-emerald-200 text-emerald-800 ring-1 ring-emerald-400 dark:bg-emerald-800 dark:text-emerald-100`
- newly-failing: `bg-red-200 text-red-800 ring-1 ring-red-400 dark:bg-red-800 dark:text-red-100`
- no-baseline and unevaluated: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| still-passing | bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.72 | 6.32 |
| still-failing | bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.26 | 5.22 |
| newly-passing | bg-emerald-200 text-emerald-800 dark:bg-emerald-800 dark:text-emerald-100 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.95 | 6.70 |
| newly-failing | bg-red-200 text-red-800 dark:bg-red-800 dark:text-red-100 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.74 | 6.85 |
| no-baseline | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |
| unevaluated | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 23. `src/lib/components/agent-tester/FixtureList.svelte`

`` dynamic class @ class="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide {verdictBadgeClass(f.capturedVerdict)}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- pass: `bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300`
- fail: `bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300`
- otherwise: `bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pass | bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.72 | 6.32 |
| fail | bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.26 | 5.22 |
| no verdict | bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **4.39** | 5.67 |

### 24. `src/lib/components/agent-tester/RunSummary.svelte`

`` dynamic class @ class="rounded-full px-2 py-0.5 font-medium {tally.class}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- passed: `bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300`
- failed: `bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300`
- not evaluated and errored: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| passed | bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 4.72 | 9.69 |
| failed | bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.26 | 7.94 |
| not evaluated | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |
| errored | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 25. `src/lib/components/agent-tester/VerdictBadge.svelte`

`` dynamic class @ class="rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide {badgeClass}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- pass: `bg-emerald-600 text-white`
- fail: `bg-red-600 text-white`
- otherwise: `bg-zinc-500 text-white`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pass | bg-emerald-600 text-white | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **3.65** | **3.65** |
| fail | bg-red-600 text-white | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.76 | 4.76 |
| unevaluated | bg-zinc-500 text-white | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 4.82 | 4.82 |

### 26. `src/lib/components/agent-tester/VerdictBadge.svelte`

`` dynamic class @ class="rounded-md border p-3 text-sm {containerClass}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- pass: `border-emerald-300 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950`
- fail: `border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950`
- otherwise: `border-zinc-300 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| pass fill: assertion detail | bg-emerald-50 dark:bg-emerald-950; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.90 | 10.27 |
| pass fill: assertion mode and rationale summary | bg-emerald-50 dark:bg-emerald-950; text-zinc-500 dark:text-zinc-400 | white | zinc-950 | 4.58 | 5.78 |
| pass fill: summary on hover | bg-emerald-50 dark:bg-emerald-950; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.90 | 10.27 |
| pass fill: judge rationale | bg-emerald-50 dark:bg-emerald-950; text-zinc-600 dark:text-zinc-400 | white | zinc-950 | 7.32 | 5.78 |
| fail fill: assertion detail | bg-red-50 dark:bg-red-950; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.53 | 10.94 |
| fail fill: assertion mode and rationale summary | bg-red-50 dark:bg-red-950; text-zinc-500 dark:text-zinc-400 | white | zinc-950 | **4.41** | 6.16 |
| fail fill: summary on hover | bg-red-50 dark:bg-red-950; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.53 | 10.94 |
| fail fill: judge rationale | bg-red-50 dark:bg-red-950; text-zinc-600 dark:text-zinc-400 | white | zinc-950 | 7.05 | 6.16 |
| unevaluated fill: assertion detail | bg-zinc-50 dark:bg-zinc-900; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.99 | 11.99 |
| unevaluated fill: assertion mode and rationale summary | bg-zinc-50 dark:bg-zinc-900; text-zinc-500 dark:text-zinc-400 | white | zinc-950 | 4.62 | 6.75 |
| unevaluated fill: summary on hover | bg-zinc-50 dark:bg-zinc-900; text-zinc-700 dark:text-zinc-300 | white | zinc-950 | 9.99 | 11.99 |
| unevaluated fill: judge rationale | bg-zinc-50 dark:bg-zinc-900; text-zinc-600 dark:text-zinc-400 | white | zinc-950 | 7.39 | 6.75 |
| unevaluated fill: did-not-run note | bg-zinc-50 dark:bg-zinc-900; text-zinc-500 dark:text-zinc-400 | white | zinc-950 | 4.62 | 6.75 |

### 27. `src/lib/components/assets/AssetTable.svelte`

`` dynamic class @ class="rounded-full px-2 py-0.5 text-xs font-medium {scanChipClass[row.scanStatus]}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- CLEAN: `bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300`
- PENDING: `bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300`
- BLOCKED: `bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| CLEAN | bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 4.72 | 9.69 |
| PENDING | bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.36 | 10.05 |
| BLOCKED | bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.26 | 7.94 |

### 28. `src/lib/components/org/SigningStatus.svelte`

`` dynamic class @ class="inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium {badge.cls}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- off: `border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300`
- enforced: `border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200`
- otherwise: `border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| off | bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 9.48 | 10.08 |
| required and enforced | bg-green-50 text-green-800 dark:bg-green-950/50 dark:text-green-200 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.81 | 13.67 |
| required, not enforced | bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.83 | 13.32 |

### 29. `src/routes/+page.svelte`

`` dynamic class @ class="mb-3 inline-block rounded-full px-3 py-1 text-xs font-medium {uc.color}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- Engineering & product: `bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300`
- Support & customer success: `bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300`
- Onboarding & training: `bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300`
- Consultants & agencies: `bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| Engineering & product | bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 | white | zinc-900 | 5.59 | 7.26 |
| Support & customer success | bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300 | white | zinc-900 | 5.09 | 9.33 |
| Onboarding & training | bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 | white | zinc-900 | 6.36 | 10.73 |
| Consultants & agencies | bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 | white | zinc-900 | 4.72 | 10.09 |

### 30. `src/routes/app/account/api-keys/+page.svelte`

`` dynamic class @ class={labelInputClass} ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- always (inputClass): `w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500`
- label error: `border-red-500 focus:border-red-500`
- no error: the empty string

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| typed text, with or without the error border | bg-white text-zinc-900 dark:bg-zinc-900 dark:text-white | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 17.72 | 17.72 |
| placeholder, with or without the error border | bg-white text-zinc-400 dark:bg-zinc-900 dark:text-zinc-500 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **2.62** | **3.67** |

### 31. `src/routes/app/agents/[id]/+page.svelte`

`` dynamic class @ class="rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 {roleChipClass(m.role)}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- read-write: `[border-color:rgb(134,239,172)] [background-color:rgb(240,253,244)] [color:rgb(21,128,61)] dark:[border-color:rgb(22,101,52)] dark:[background-color:rgb(20,83,45)] dark:[color:rgb(134,239,172)]`
- any other role: `[border-color:rgb(252,211,77)] [background-color:rgb(255,251,235)] [color:rgb(180,83,9)] dark:[border-color:rgb(120,53,15)] dark:[background-color:rgb(69,26,3)] dark:[color:rgb(252,211,77)]`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| read-write | text rgb(21,128,61) on rgb(240,253,244); dark rgb(134,239,172) on rgb(20,83,45) | white | zinc-950 | 4.79 | 6.48 |
| any other role | text rgb(180,83,9) on rgb(255,251,235); dark rgb(252,211,77) on rgb(69,26,3) | white | zinc-950 | 4.84 | 10.39 |

### 32. `src/routes/app/apps/[appId]/automations/[kind]/[ref]/+page.svelte`

`` dynamic class @ class="inline-block rounded-full px-2 py-0.5 text-xs font-medium {stateClass}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- ADOPTED: `bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300`
- CHANGED: `bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300`
- otherwise: `bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| ADOPTED | bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.70 | 9.97 |
| CHANGED | bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.85 | 8.42 |
| any other state | bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 8.13 | 12.05 |

### 33. `src/routes/app/commands/+layout.svelte`

`` dynamic class @ class={containerClass} ``

Count 1. **No text or meaningful graphic colour, no ratio.**

Produces, verbatim:

- wide command: `space-y-6`
- otherwise: `max-w-3xl space-y-6`


### 34. `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte`

`` dynamic class @ class={jsonTokenClass[tok.type]} ``

Count 2. **Low contrast, filed as #3160.**

Produces, verbatim:

- key: `text-indigo-600 dark:text-indigo-400`
- string: `text-emerald-600 dark:text-emerald-400`
- number: `text-amber-800 dark:text-amber-400`
- boolean and null: `text-purple-600 dark:text-purple-400`
- punct: `text-zinc-400 dark:text-zinc-500`
- plain: the empty string

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| key | text-indigo-600 dark:text-indigo-400 | zinc-50 | zinc-950 | 4.85 | 6.33 |
| string | text-emerald-600 dark:text-emerald-400 | zinc-50 | zinc-950 | **3.50** | 10.26 |
| number | text-amber-800 dark:text-amber-400 | zinc-50 | zinc-950 | 6.79 | 11.39 |
| boolean | text-purple-600 dark:text-purple-400 | zinc-50 | zinc-950 | 5.30 | 7.12 |
| null | text-purple-600 dark:text-purple-400 | zinc-50 | zinc-950 | 5.30 | 7.12 |
| punct | text-zinc-400 dark:text-zinc-500 | zinc-50 | zinc-950 | **2.51** | **4.12** |
| plain (empty class, inherits the block) | text-zinc-800 dark:text-zinc-300 | zinc-50 | zinc-950 | 14.27 | 13.46 |

### 35. `src/routes/app/memories/[id]/nodes/[nodeId]/revisions/[revisionId]/+page.svelte`

`` dynamic class @ class="block px-4 {rowClass[line.kind]}" ``

Count 1. **Every value passes.**

Produces, verbatim:

- same: `text-zinc-700 dark:text-zinc-300`
- added: `bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200`
- removed: `bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| same | text-zinc-700 dark:text-zinc-300 | zinc-50 | zinc-950 | 9.99 | 13.46 |
| added | bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200 | zinc-50 | zinc-950 | 8.47 | 11.87 |
| removed | bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200 | zinc-50 | zinc-950 | 8.22 | 11.12 |

### 36. `src/routes/app/orgs/[id]/memories/+page.svelte`

`` dynamic class @ class="inline-block max-w-full rounded px-1.5 py-0.5 text-xs [overflow-wrap:anywhere] {badgeClass(m)}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- personal: `bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300`
- system: `bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300`
- PUBLIC: `bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300`
- otherwise: `bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| personal | bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 6.36 | 6.28 |
| system | bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 5.98 | 6.16 |
| PUBLIC | bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | **4.4957** | 6.46 |
| any other | bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 7.02 | 5.67 |

### 37. `src/routes/+layout.svelte`

`` dynamic classList @ document.documentElement.classList.toggle('dark', dark) ``

Count 1. **No text or meaningful graphic colour, no ratio.**

Produces, verbatim:

- toggled by the `dark` flag: `dark`


### 38. `src/routes/app/search/+page.svelte`

`` dynamic class @ class="mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium {meta.cls}" ``

Count 1. **Low contrast, filed as #3160.**

Produces, verbatim:

- organization: `bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300`
- memory: `bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300`
- node: `bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300`
- agent: `bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300`
- app: `bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300`
- aiServiceConfig: `bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300`
- agentTask: `bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300`
- user, and any unknown type: `bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200`

Measured:

| Case | Text and fill | Light backdrops | Dark backdrops | Light | Dark |
| --- | --- | --- | --- | ---: | ---: |
| organization | bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.98 | 8.72 |
| memory | bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.59 | 8.25 |
| node | bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.09 | 8.70 |
| agent | bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | **4.4957** | 10.18 |
| app | bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 6.36 | 10.05 |
| aiServiceConfig | bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.02 | 8.00 |
| agentTask | bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-900) | 5.59 | 7.05 |
| user, and any unknown type | bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200 | white, zinc-50 (lowest on white) | zinc-950, zinc-900 (lowest on zinc-950) | 8.22 | 8.22 |
