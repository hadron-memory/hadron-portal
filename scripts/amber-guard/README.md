# Amber text guard

`pnpm test --project node scripts/amber-guard` runs the guard and its tests. The repository test is part of the ordinary node test project, so plain `pnpm test` runs it too.

The guard scans shipped `src/` and `static/` Svelte, TypeScript, JavaScript, HTML, CSS, JSON, Markdown, SVG and YAML files, including untracked files. It excludes test/spec files, declaration files and `src/lib/test/`; source symlinks and unparseable Svelte, scripts or JSON fail the run. It reports light-mode amber-50 through amber-700 text utilities in the tested literal, conditional, assembled and state-variant forms, and the tested CSS, inline-style and script uses of the overridden amber-300 through amber-700 hex colors. It does not infer that text is large or that a tinted ancestor makes a color safe: such a site must have an explicit, exact exception with a reason. Dark-only utility variants are outside this light-mode check. Comments and other non-rendered strings can also be candidates.

The tested dynamic Svelte class and style expressions, attribute spreads, dynamic HTML insertion, split/assembled text class expressions, JSX class expressions and programmatic class or text-color writes are reported as unresolved when they cannot be reduced to literals. `exceptions.json` explicitly tracks the existing unresolved expressions and counts, separately from weak-color exceptions. Those entries **are not evidence that runtime colors are safe**. The test emits a count (use Vitest's verbose reporter to see it); new or changed unresolved expressions, additional occurrences, missing reasons and stale exceptions fail. Remaining class and style audits are tracked in hadron-portal#3119, #3124 and #3136.

A static source scan cannot prove all runtime values: an existing allowlisted expression can receive a different value from an unchanged external source, imported helper, or component prop passed from a different site. Weak literals and common partial class construction are still scanned, but an arbitrarily generated runtime string can evade the static scan. Do not treat a green run as computed-style or accessibility verification; review dynamic producers and browser behavior where they matter.

HTML entities outside the tested `text-` prefix case may evade detection in HTML, SVG or Markdown. Direct CSS color matches can include dark-only rules, nested concatenations can produce duplicate findings, and a line-anchored exception may not notice removal of a supporting background on another line. These limits are tracked in #3119 and #3137.

## Handling a failure

1. Inspect the reported file and exact signature, its render context, inherited font size and background, conditional branches, and any class producer. A hit is a candidate, not by itself proof of a defect.
2. Fix a confirmed weak text site through its own gate. If it is pre-existing and this change is test-only, track it in an issue and add a precise exception naming that issue. Do not convert an amber-background badge merely to satisfy the guard.
3. For an amber-background badge, icon, input, or other non-applicable hit, record the exact occurrence and a reviewable reason. An amber background is not proof of sufficient contrast.
4. For an unresolved dynamic expression, resolve its possible classes where practical. If it cannot be resolved, record the exact expression, count, reason, and the remaining uncertainty; do not mark it safe by assumption.
5. Keep exceptions narrow: file, kind, normalized source signature, and exact count. The check rejects an empty reason, a stale entry, a missing occurrence, or an extra occurrence. Do not regenerate or bulk-accept the baseline without reviewing the diff and the affected producers.

The focused tests exercise new weak text, reordered classes, tinted-background exceptions, unknown dynamic expressions, script-built classes, direct colors, duplicate/stale exceptions, untracked source files and symlink refusal. Red controls for the repository test are recorded in the PR.
