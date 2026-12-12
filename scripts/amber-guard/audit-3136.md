# Dynamic `style` binding inventory (#3136)

Baseline: `main` at `0e16dcafd5`. **40 entries, 40 occurrences.** The issue counted 41 at `f07cae7bc3`; #3147 then removed the `brandColors[1]` text binding and made the `pillar.color` and `cap.color` text bindings conditional.

This is an inventory read from source, with scope for follow-up work. No style, exception or reason changed, and every entry keeps its exception. No page was driven in a browser. A change in a producer can change what a binding renders without changing its signature (#3137).

## Result

- **Can set text `color`:** 4 entries. One (`TopicGraph`) takes a closed, dark-on-light pair. Three are the landing page's amber text, already tracked in #3140.
- **New contrast defect:** none demonstrated.
- **Custom properties** (`--col-w`, `--table-desktop-w`, `--phone-table-w`, `--phone-end-w`, `--scroll-cue-pin`, `--span`, `--row-span`) inherit to descendants, but the readers found in `src/` use them for width, offset or grid span, not for colour.
- **User-controlled CSS text:** none found. Two boundaries have no runtime check (slice D). They are not equally strong: `UsageEventsTable`'s `maxHeight` prop accepts any `string`, while the dashboard spans are limited to integers by the schema on read, but not to a range.

## Notes

- **T, column sizes.** `columnSizing` is restored from a saved view in the viewer's own localStorage, and `normalizeView` checks only that it is an object. In `@tanstack/table-core` 9.1.2, `column_getSize` returns `Math.min(Math.max(minSize, size), maxSize)`, which is always a number (possibly `NaN`), so no string reaches the style. A malformed saved size gives `NaN`, and one such column also makes the table total `NaN`. CSS does not accept `NaNpx`, so the browser drops that declaration, and no fallback was found on the restore path. In a headless Chromium sample of a fixed-layout table with inline widths, the column with `NaNpx` shrank to 13 px beside 200 px and 100 px columns, and the table lost its full width. The portal's own pages, and the `DataTable` custom-property form, were not driven.
- **S, dashboard spans.** The save action clamps `span` and `rowSpan` (`clampInt`). The read path (`toPlacements`) passes the server's values through; their type rests on the schema's `Int!`.
- **C, computed contrast** of `#0d1117` on the six `TopicGraph` badge backgrounds: 7.1:1 to 10.7:1. Computed from the hex values, not measured in a browser.
- **D, `TopicGraph` lookup.** The badge reads `domainColors[selectedTopic.domain].bg` with no fallback (the canvas code in the same file uses `?? defaultColor`). The map is built from `data.topics`, so a topic selected from the current data has a key. `selectedTopic` is not refreshed when `data` changes without a remount, so a domain that has left the map makes the badge throw. It can happen: `MemoryBrowser` re-mounts the graph by node count and filters, so a same-sized node page reaches the mounted graph. Reproduced in a component test, not in a running app; filed as #3178.

## Follow-up slices

### A. Geometry (27 entries)

Widths, heights, offsets and padding from numbers, constants or literals.
**Acceptance:** each reason says what was checked here (the declarations and the type of each value), and the guard still fails on a new or changed binding.
**Depends on:** #3137 first, if it changes how entries are keyed.

| File | Exact baseline signature | Count | Producer | Render context | Declarations that can result | Type and trust boundary |
| --- | --- | ---: | --- | --- | --- | --- |
| `src/lib/components/AgentList.svelte` | `dynamic style @ style="table-layout: fixed; width: max(100%, {table.getCenterTotalSize() + (onremove ? 80 : 0)}px);"` | 1 | `table.getCenterTotalSize()`: sum of TanStack column sizes (note T) plus 80 or 0 | agent list `<table>` | `table-layout`, `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/AgentList.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | agent list header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/flow/ConversationCanvas.svelte` | `dynamic style @ style="height: {height}px; width: 100%;"` | 1 | `height` prop ← `canvasHeight`, `bind:clientHeight` in the agent conversations page | canvas wrapper `<div>` | `height`, `width` | number from the DOM; prop typed `number` |
| `src/lib/components/flow/FlowCanvas.svelte` | `dynamic style @ style="height: {height}px; width: 100%;"` | 1 | `height` prop ← `canvasHeight`, `bind:clientHeight` in the node flow page | canvas wrapper `<div>` | `height`, `width` | number from the DOM; prop typed `number` |
| `src/lib/components/MemoryBrowser.svelte` | `dynamic style @ style="width: {treeWidth}px; max-width: 100%; max-height: var(--memory-browser-h); max-height: calc(100dvh - 320px);"` | 1 | `treeWidth`: 256, then drag clamped to 150–500 | tree pane of the memory browser | `width`, `max-width`, `max-height` | number from pointer events |
| `src/lib/components/NodeActionsMenu.svelte` | `` dynamic style @ style={fixed ? `top: ${menuPos.top}px; left: ${menuPos.left}px;` : undefined} `` | 1 | `menuPos` from `getBoundingClientRect` and window size; `undefined` unless `fixed` | menu popup | `top`, `left` | numbers from the DOM |
| `src/lib/components/NodeList.svelte` | `dynamic style @ style="table-layout: fixed; width: max(100%, {table.getCenterTotalSize() + (orderable ? 32 : 0)}px);"` | 1 | `table.getCenterTotalSize()`: sum of TanStack column sizes (note T) plus 32 or 0 | node list `<table>` | `table-layout`, `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/NodeList.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | node list header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/NodeTable.svelte` | `dynamic style @ style="table-layout: fixed; width: max(100%, {table.getCenterTotalSize()}px);"` | 1 | `table.getCenterTotalSize()`: sum of TanStack column sizes (note T) | node `<table>` | `table-layout`, `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/NodeTable.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | node table header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/SelectAgent.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | picker header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/SelectMemory.svelte` | `` dynamic style @ style={clearTop === null ? undefined : `padding-top: max(10vh, ${clearTop}px);`} `` | 1 | `clearTop`: `getBoundingClientRect().bottom` of the host plus a constant, or null | picker overlay | `padding-top` | number from the DOM |
| `src/lib/components/SelectMemory.svelte` | `dynamic style @ style="--col-w: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | picker header cell; read by `sm:w-(--col-w)` | `--col-w` (a width) | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/SelectOrg.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | picker header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/table/ColumnToggle.svelte` | `dynamic style @ style="width: {COLUMN_MENU_WIDTH_PX}px"` | 1 | constant `COLUMN_MENU_WIDTH_PX` = 176 | column menu | `width` | constant |
| `src/lib/components/table/DataTable.svelte` | `` dynamic style @ style={phoneEndColumnWidth !== undefined ? `--scroll-cue-pin: ${phoneEndColumnWidth}px;` : undefined} `` | 1 | `phoneEndColumnWidth`: constant 170 or `undefined` | wrapper of every `DataTable` | `--scroll-cue-pin` (an offset) | constant |
| `src/lib/components/table/DataTable.svelte` | `dynamic style @ style="max-height: {scrollerMaxHeight};"` | 1 | `scrollerMaxHeight`: `'none'`, a literal `max(…)`, or `fillPx` + `px` | `DataTable` scroller | `max-height` | closed literals or a measured number |
| `src/lib/components/table/DataTable.svelte` | `` dynamic style @ style="--table-desktop-w: {desktopTableWidth}; --phone-table-w: {phoneTableWidth};{phoneEndColumnWidth !== undefined ? ` --phone-end-w: ${phoneEndColumnWidth}px;` : ''}" `` | 1 | `max(100%, Npx)` or `100%` from column sizes (note T); constant 170 | `DataTable` `<table>` | `--table-desktop-w`, `--phone-table-w`, `--phone-end-w` (all widths) | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/table/DataTable.svelte` | `dynamic style @ style="--col-w: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | `DataTable` header cell; read by `w-[var(--col-w)]` | `--col-w` (a width) | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/table/UsageEventsTable.svelte` | `dynamic style @ style="table-layout: fixed; width: max(100%, {table.getCenterTotalSize()}px);"` | 1 | `table.getCenterTotalSize()`: sum of TanStack column sizes (note T) | usage events `<table>` | `table-layout`, `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/table/UsageEventsTable.svelte` | `dynamic style @ style="width: {header.getSize()}px;"` | 1 | `header.getSize()`: TanStack column size (note T) | usage events header cell | `width` | number; viewer's saved views in localStorage can set the input, coerced by `Math.min`/`Math.max` |
| `src/lib/components/table/ViewTabs.svelte` | `dynamic style @ style="top: {menuPos.top}px; left: {menuPos.left}px;"` | 1 | `menuPos` from the tab rectangle and `window.innerWidth` | saved-view menu | `top`, `left` | numbers from the DOM |
| `src/lib/components/TreeView.svelte` | `` dynamic style @ style="padding-left: {depth * 16 + 4}px{pinnedAt === null ? '' : `; position: absolute; left: 0; right: 0; top: ${pinnedAt * ROW_HEIGHT + 4}px`}" `` | 1 | `depth`, `pinnedAt` (tree position), `ROW_HEIGHT`; appended fragment is a literal | tree row | `padding-left`, `position`, `left`, `right`, `top` | numbers; the `;` separators are literals in this file |
| `src/lib/components/TreeView.svelte` | `dynamic style @ style="padding-top: {windowRange.first * ROW_HEIGHT + 4}px; padding-bottom: {Math.max(0, flatRows.length - windowRange.last) * ROW_HEIGHT + 8}px"` | 1 | `windowRange`, `flatRows.length`, `ROW_HEIGHT` | virtualised tree container | `padding-top`, `padding-bottom` | numbers from scroll state |
| `src/lib/components/UsageActivityChart.svelte` | `dynamic style @ style="left: {tooltipLeft(hover)}px"` | 1 | `tooltipLeft(hover)`: arithmetic on the measured plot width | chart tooltip | `left` | number |
| `src/routes/app/apps/[appId]/+page.svelte` | `dynamic style @ style={chatFullView ? undefined : 'height: calc(100vh - 280px); height: calc(100dvh - 280px);'}` | 1 | `chatFullView` chooses `undefined` or one literal string | team chat panel | `height` (twice) | closed |
| `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte` | `dynamic style @ style="left: {historyMenuX}px; top: {historyMenuY}px;"` | 1 | `historyMenuX/Y` from the button rectangle | history menu | `left`, `top` | numbers from the DOM |

### B. Landing page brand literals (7 entries)

**Acceptance:** after #3140, amber text takes ramp classes with `dark:` stops (`hrn:node:hadronmemory.com:specs:cor:brd:010:01`), with no new hex or side palette; the remaining bindings (borders, fills, tile tint) have reasons that name them as non-text.
**Depends on:** #3140.

| File | Exact baseline signature | Count | Producer | Render context | Declarations that can result | Type and trust boundary |
| --- | --- | ---: | --- | --- | --- | --- |
| `src/routes/+page.svelte` | `dynamic style @ style="color: {brandColors[4]};"` | 1 | `brandColors[4]` = `#fb8500` | 16 px semibold `<h3>` "Make AI genuinely useful" on `bg-zinc-50` | **`color`** | literal; low contrast in light mode, tracked in #3140 |
| `src/routes/+page.svelte` | `dynamic style @ style="border-top: 3px solid {pillar.color};"` | 1 | `pillar.color`: `brandColors[1]`, `[3]`, `[4]` | top border of a pillar card | `border-top` | literal |
| `src/routes/+page.svelte` | `dynamic style @ style="background: {pillar.color};"` | 1 | `pillar.color` | step-number circle; its digit takes `pillar.digitClass` | `background` | literal; digit contrast is pinned by `landing-contrast.client.test.ts` (#3142) |
| `src/routes/+page.svelte` | `` dynamic style @ style={pillar.textClass ? undefined : `color: ${pillar.color}`} `` | 1 | `pillar.color`, only when `textClass` is unset: `brandColors[3]`, `[4]` | 12 px step label on a pillar card | **`color`** | literal; low contrast in light mode, tracked in #3140 |
| `src/routes/+page.svelte` | `dynamic style @ style="border-left-color: {cap.color};"` | 1 | `cap.color`: `brandColors[0]`–`[4]` | left border of a capability card | `border-left-color` | literal |
| `src/routes/+page.svelte` | `` dynamic style @ style={cap.textClass ? undefined : `color: ${cap.color}`} `` | 1 | `cap.color`, only when `textClass` is unset: `brandColors[4]`, `[3]` | 16 px capability `<h3>` | **`color`** | literal; low contrast in light mode, tracked in #3140 |
| `src/routes/+page.svelte` | `dynamic style @ style="background: {client.color}14;"` | 1 | `client.color` (a `brandColors` literal) with the alpha suffix `14` | tinted tile behind an emoji glyph, client cards without a screenshot | `background` | literal |

### C. Closed data-colour palettes (3 entries)

Categorical colours, outside the brand palette spec.
**Acceptance:** a test pins the `TopicGraph` badge at 4.5:1 or better for all six pairs; each reason names its closed set. Moving these into the brand ramps is a UX decision and is not part of this slice.
**Depends on:** nothing. The missing-domain throw is #3178, not part of this slice.

| File | Exact baseline signature | Count | Producer | Render context | Declarations that can result | Type and trust boundary |
| --- | --- | ---: | --- | --- | --- | --- |
| `src/lib/components/MemoryBrowser.svelte` | `dynamic style @ style="background: {memoryReadOnlyMap[urn] ? '#8b949e' : (memoryColorMap[urn] ?? '#8b949e')};"` | 1 | `'#8b949e'`, or `memoryColorMap[urn]` from the six literals in `memoryColors` | 8 px dot beside a memory name in the filter list; no text inside | `background` | closed set; the memory URN (server data) is only the lookup key |
| `src/lib/components/TopicGraph.svelte` | `dynamic style @ style="background: {domainColors[selectedTopic.domain].bg}; color: {domainColors[selectedTopic.domain].font};"` | 1 | `domainColors[domain]`: one of six literal `{bg, font}` pairs; `font` is always `#0d1117` | domain badge (12 px semibold) in the selected-topic panel | `background`, **`color`** (note C) | closed values; the key is the domain, which `MemoryBrowser` sets to a node type, a memory name or `'all'`. The lookup finds it for a topic picked from the current data, and can miss after `data` changes (note D, #3178) |
| `src/lib/components/UsageActivityChart.svelte` | `dynamic style @ style="fill: var(--series-{key})"` | 1 | `key` from the literal `['reads', 'writes']` | SVG end-point circle | `fill` | closed set; `--series-*` are literals in the component |

### D. Boundaries with no runtime check (3 entries)

**Acceptance:**

- `maxHeight` is checked at run time, so it cannot carry a second declaration. A narrower TypeScript type is not enough, and neither is a `style:max-height` directive alone: Svelte 5.56.4's server render writes a `;` in the value through. A test passes a value holding a second declaration and shows that the second property is absent, in server and client render.
- Dashboard spans are clamped on read as they are on save. Tests cover missing, non-numeric and out-of-range values.
- Reasons updated.

**Depends on:** nothing. This changes production code, so it needs its own gate.

| File | Exact baseline signature | Count | Producer | Render context | Declarations that can result | Type and trust boundary |
| --- | --- | ---: | --- | --- | --- | --- |
| `src/lib/components/table/UsageEventsTable.svelte` | `dynamic style @ style="max-height: {maxHeight};"` | 1 | `maxHeight` prop, default `'calc(100vh - 23rem)'`; the one caller does not pass it | usage events scroller | `max-height` today; **any declarations** if a caller passes a string with `;` | **open**: the prop is typed `string` |
| `src/lib/dashboard/DashboardEditor.svelte` | `dynamic style @ style="--span: {item.span}; --row-span: {item.rowSpan}"` | 1 | `span`, `rowSpan` from the server layout (note S), the widget registry, or the editor's numeric `<select>` | widget slot in the editor; read by `grid-column` / `grid-row` | `--span`, `--row-span` (grid counts) | server integer (`Int!` in the schema); no runtime check on read |
| `src/lib/dashboard/DashboardGrid.svelte` | `dynamic style @ style="--span: {placement.span}; --row-span: {placement.rowSpan ?? 1}"` | 1 | `span`, `rowSpan` from the server layout (note S), the widget registry, or `DEFAULT_PLACEMENTS` | widget slot; read by `grid-column` / `grid-row` | `--span`, `--row-span` (grid counts) | server integer (`Int!` in the schema); no runtime check on read |
