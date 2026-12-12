# External and runtime amber-guard baseline audit (#3119)

Baseline: `f07cae7bc389019205fb641171c12da3bcec07a3`. This is a snapshot of exact `file + kind + signature` keys and counted occurrences, not a proof of runtime contrast. Scope: dynamic HTML, attribute copying and spreads, imported class producers, and class-valued props/callbacks. All 107 entries (109 occurrences) retain their exceptions: 101 are **kept**, two identify the same **low-contrast candidate** in #3155, and four identify **low or marginal contrast candidates** in #3160. Deleting an exception alone makes the guard fail. Relaxing the guard without proving a producer would instead let an unproven path pass. The imported return values at this snapshot are recorded below; a change in another file can change a binding without changing its exception signature. See #3137 for guard limits.

The other baseline partition is #3124; 41 dynamic-style entries are #3136. The test-only handoff harness is included because current discovery includes harness files; its two spread inputs come from test props, not a production route. No production colours or markup changed in this audit. Caller-supplied class and callback rows stop at the receiving prop: call sites and their values were not traced or contrast-tested. No conclusion about product contrast is drawn for those rows; an unresolved value alone is not a defect. The remaining rows document producer paths, not a rendered contrast audit.

| File | Exact baseline signature | Count | Producer and disposition |
| --- | --- | ---: | --- |
| `src/lib/components/AgentChat.svelte` | `dynamic HTML @ {@html renderMarkdown(msg.content)}` | 1 | `msg.content` → `renderMarkdown` → `$lib/markdown/chat-markdown` → DOMPurify (agent chat). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/AppRunsTable.svelte` | `dynamic class @ class="inline-block max-w-full rounded px-2 py-1 [overflow-wrap:anywhere] {statusChipClass(run.status)}"` | 1 | `statusChipClass` in `src/lib/flow/runs.ts`. **Marginal contrast candidate:** completed state uses green-700 on green-100; #3160 tracks real-surface remeasurement (4.496:1 compiled-CSS probe, 4.503:1 token calculation). The exception stays because the guard does not follow this imported producer. |
| `src/lib/components/ChatThread.svelte` | `dynamic HTML @ {@html renderMarkdown(msg.content)}` | 1 | `msg.content` → `renderMarkdown` → `$lib/markdown/chat-markdown` → DOMPurify (chat thread). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/ChatThread.svelte` | `dynamic class @ class="flex flex-col {heightClass}"` | 1 | `heightClass` prop; default `flex-1 min-h-0`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/LiveOutcome.svelte` | `dynamic class @ class="[&:has(+_:last-child:empty)]:mb-0 {className}"` | 1 | `class` prop aliased to `className`, forwarded to `LiveRegion`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/LiveOutcome.svelte` | `dynamic class @ class="empty:m-0 {className}"` | 1 | `class` prop aliased to `className`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/LiveRegion.svelte` | `dynamic class @ class="idle:m-0 {className}"` | 1 | `class` prop aliased to `className`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/LiveRegion.svelte` | `spread attribute @ {...rest}` | 1 | `rest` from `$props()` in `LiveRegion`: typed data attributes, but spread is runtime. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/lib/components/MoveLocationInput.svelte` | `dynamic class @ class="{inputClass} font-mono text-xs {invalid ? 'border-red-500 focus:border-red-500' : ''}"` | 1 | `inputClass` prop; `invalid` selects a local border fragment. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/NodeClassBadge.svelte` | `dynamic class @ class="whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium {cls === 'instruction' ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'} {className}"` | 1 | `class` prop aliased to `className`; node-class tone fragments are local. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/NodeClassSwitch.svelte` | `dynamic class @ class="flex flex-col gap-1 {className}"` | 1 | `class` prop aliased to `className`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/NodeDiscussion.svelte` | `dynamic HTML @ {@html render(view.body)}` | 1 | `view.body` → `render` → `$lib/markdown/chat-markdown` → DOMPurify (discussion). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/NodeRoleCreateInput.svelte` | `dynamic class @ class="{inputClass} font-mono"` | 1 | `inputClass` prop, default empty. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/NodeRoleInput.svelte` | `dynamic class @ class="{inputClass} font-mono"` | 1 | `inputClass` prop, default empty. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/TeamChatThread.svelte` | `dynamic HTML @ {@html renderMarkdown(msg.body)}` | 1 | `msg.body` → `renderMarkdown` → `$lib/markdown/chat-markdown` → DOMPurify (team chat). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/TeamChatThread.svelte` | `dynamic class @ class="flex flex-col {heightClass}"` | 1 | `heightClass` prop. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/TeamChatThread.svelte` | `dynamic class @ class="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full hover:opacity-80 {avatarColorOf(label)}"` | 1 | `avatarColorOf` in `src/lib/components/team-chat-thread.ts`. **Demonstrated low-contrast candidate:** compiled-CSS probes put white initials below 4.5:1 on all six avatar backgrounds; filed #3155 for real-route verification and fix. The exception stays because the guard does not follow this imported producer. |
| `src/lib/components/TeamChatThread.svelte` | `dynamic class @ class="mt-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full {avatarColorOf(label)}"` | 1 | `avatarColorOf` in `src/lib/components/team-chat-thread.ts`. **Demonstrated low-contrast candidate:** compiled-CSS probes put white initials below 4.5:1 on all six avatar backgrounds; filed #3155 for real-route verification and fix. The exception stays because the guard does not follow this imported producer. |
| `src/lib/components/ViewToggle.svelte` | `dynamic class @ class="flex w-fit overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700 {className}"` | 1 | `class` prop aliased to `className`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/WorklogTable.svelte` | `dynamic class @ class="inline-block max-w-full [overflow-wrap:anywhere] rounded px-1.5 py-0.5 text-xs font-medium {actionClass(row.action)}"` | 1 | `actionClass` in `src/lib/components/worklog.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/lib/components/agent-tasks/TaskStateChips.svelte` | `dynamic class @ class={WAITING_CHIP_CLASS}` | 3 | `WAITING_CHIP_CLASS` in `src/lib/agent-tasks/status.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/lib/components/agent-tasks/TaskStateChips.svelte` | `dynamic class @ class={taskStateChipClass(state)}` | 1 | `taskStateChipClass` in `src/lib/agent-tasks/status.ts`. **Low-contrast candidate:** cancelled uses text-xs zinc-500 on zinc-100, calculated 4.39:1 in light mode; #3160 tracks route verification and fix. The exception stays because the guard does not follow this imported producer. |
| `src/lib/components/agent-tasks/TasksComposition.svelte` | `dynamic class @ class={rosterStateChipClass(row.member.state)}` | 1 | `rosterStateChipClass` in `src/lib/agent-tasks/roster.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/lib/components/agent-tasks/TasksRoster.svelte` | `dynamic class @ class={rosterStateChipClass(e.state)}` | 1 | `rosterStateChipClass` in `src/lib/agent-tasks/roster.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/lib/components/agent-tester/PersonaScript.svelte` | `dynamic HTML @ {@html renderMessageHtml(turn.message)}` | 1 | `turn.message` → `renderMessageHtml` → `$lib/markdown/chat-markdown` → DOMPurify (persona script). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/assets/AssetThumbnail.svelte` | `dynamic class @ class="{sizeClass} flex shrink-0 items-center justify-center rounded-md bg-zinc-100 dark:bg-zinc-800"` | 1 | `sizeClass` prop, default `size-8`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/assets/AssetThumbnail.svelte` | `dynamic class @ class="{sizeClass} shrink-0 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-800"` | 1 | `sizeClass` prop, default `size-8`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/assets/AssetThumbnail.svelte` | `dynamic class @ class="{sizeClass} shrink-0 rounded-md border border-zinc-200 bg-zinc-50 object-cover dark:border-zinc-800 dark:bg-zinc-900"` | 1 | `sizeClass` prop, default `size-8`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/spec-document/SpecDocumentView.svelte` | `dynamic HTML @ {@html html}` | 1 | `markdown` prop → `renderSpecDocument` from `$lib/markdown/spec-document-renderer` (DOMPurify) → `html`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/lib/components/table/DataTable.svelte` | `dynamic class @ class="bg-white hover:bg-zinc-50 dark:bg-zinc-950 dark:hover:bg-zinc-900 {rowClass ? rowClass(row.original) : ''}"` | 1 | `rowClass` callback prop applied to `row.original`. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/components/table/DataTable.svelte` | `spread attribute @ {...rowAttrs ? rowAttrs(row.original) : {}}` | 1 | `rowAttrs` callback prop applied to `row.original`. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/lib/components/table/ViewTabs.svelte` | `dynamic class @ class="flex flex-wrap items-center gap-2 {bordered ? 'border-b border-zinc-200 dark:border-zinc-800' : ''} {klass}"` | 1 | `class` prop aliased to `klass`; `bordered` selects a local fragment. **Kept:** caller-supplied classes are not closed by this source binding. |
| `src/lib/dashboard/DashboardEditor.svelte` | `spread attribute @ {...(widgetDataFor(widgetData, item) ?? {})}` | 1 | imported `widgetDataFor(widgetData, item)` → widget props. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/lib/dashboard/DashboardGrid.svelte` | `spread attribute @ {...(widgetDataFor(widgetData, placement) ?? {})}` | 1 | imported `widgetDataFor(widgetData, placement)` → widget props. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/lib/dashboard/DashboardGrid.svelte` | `spread attribute @ {...payload}` | 1 | `payload` from imported `widgetDataFor(result.data, placement)` → widget props. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/lib/markdown/spec-document-renderer.ts` | `dynamic setAttribute @ next.setAttribute(attr.name, attr.value)` | 1 | sanitized heading attributes copied by `shiftHeadingsDown` in `spec-document-renderer.ts`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/+layout.svelte` | `dynamic class @ class={APP_SHELL_CONTENT}` | 1 | `APP_SHELL_CONTENT` in `src/lib/layout/app-shell.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/routes/app/+layout.svelte` | `dynamic class @ class={APP_SHELL_ROW}` | 1 | `APP_SHELL_ROW` in `src/lib/layout/app-shell.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/routes/app/+layout.svelte` | `dynamic class @ class={appShellNavClass(menuOpen)}` | 1 | `appShellNavClass` in `src/lib/layout/app-shell.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/routes/app/account/+page.svelte` | `spread attribute @ {...$profileConstraints.email}` | 1 | `$profileConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/+page.svelte` | `spread attribute @ {...$profileConstraints.handle}` | 1 | `$profileConstraints.handle`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/+page.svelte` | `spread attribute @ {...$profileConstraints.name}` | 1 | `$profileConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/api-keys/+page.svelte` | `spread attribute @ {...$createConstraints.label}` | 1 | `$createConstraints.label`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/invite/+page.svelte` | `spread attribute @ {...$inviteConstraints.inviteEmail}` | 1 | `$inviteConstraints.inviteEmail`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/invite/+page.svelte` | `spread attribute @ {...$inviteConstraints.inviteGithub}` | 1 | `$inviteConstraints.inviteGithub`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/account/invite/+page.svelte` | `spread attribute @ {...$inviteConstraints.inviteName}` | 1 | `$inviteConstraints.inviteName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/agents/[id]/+page.svelte` | `spread attribute @ {...$agentSettingsConstraints.name}` | 1 | `$agentSettingsConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/agents/[id]/+page.svelte` | `spread attribute @ {...$agentSettingsConstraints.urnSlug}` | 1 | `$agentSettingsConstraints.urnSlug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/agents/[id]/definitions/[...loc]/+page.svelte` | `dynamic HTML @ {@html html}` | 1 | `data.node.content` → imported `renderNodeMarkdown` (DOMPurify) → `html` (definition page). **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/agents/[id]/test/+page.svelte` | `dynamic HTML @ {@html replyHtml}` | 1 | `result.reply` → imported `renderChatMarkdown` → DOMPurify → `replyHtml`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/agents/new/+page.svelte` | `spread attribute @ {...$constraints.displayName}` | 1 | `$constraints.displayName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/agents/new/+page.svelte` | `spread attribute @ {...$constraints.slug}` | 1 | `$constraints.slug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/+page.svelte` | `dynamic class @ class="rounded-lg border px-4 py-3 text-sm {releaseWorkerNotice.class}"` | 1 | `releaseNotice` in `src/routes/app/apps/[appId]/release-notice.ts` → `releaseWorkerNotice.class`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/routes/app/apps/[appId]/+page.svelte` | `spread attribute @ {...$appSettingsConstraints.anonymousTtlDays}` | 1 | `$appSettingsConstraints.anonymousTtlDays`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/+page.svelte` | `spread attribute @ {...$appSettingsConstraints.name}` | 1 | `$appSettingsConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/+page.svelte` | `spread attribute @ {...$appSettingsConstraints.sessionTimeoutSeconds}` | 1 | `$appSettingsConstraints.sessionTimeoutSeconds`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/+page.svelte` | `spread attribute @ {...$appSettingsConstraints.urn}` | 1 | `$appSettingsConstraints.urn`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/AppMembersPanel.svelte` | `spread attribute @ {...$addConstraints.role}` | 1 | `$addConstraints.role`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/[appId]/AppSecrets.svelte` | `spread attribute @ {...p}` | 1 | `p` from `shownPending` runtime data → `PendingChange` props. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/routes/app/apps/[appId]/runs/[runId]/+page.svelte` | `dynamic class @ class="rounded-full px-2.5 py-0.5 text-sm font-medium {statusChipClass(run.status)}"` | 1 | `statusChipClass` in `src/lib/flow/runs.ts`. **Marginal contrast candidate:** completed state uses green-700 on green-100; #3160 tracks real-surface remeasurement (4.496:1 compiled-CSS probe, 4.503:1 token calculation). The exception stays because the guard does not follow this imported producer. |
| `src/routes/app/apps/[appId]/secrets/[secretId]/+page.svelte` | `spread attribute @ {...p}` | 1 | `p` from `data.pending` runtime data → `PendingChange` props. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/routes/app/apps/[appId]/tasks/[taskId]/+page.svelte` | `dynamic class @ class="font-medium {outcomeClass(task.result.outcome)}"` | 1 | `outcomeClass` in `src/lib/agent-tasks/status.ts`. **Kept:** imported output is not resolved at this binding; a future producer change need not change this signature. |
| `src/routes/app/apps/new/+page.svelte` | `spread attribute @ {...$constraints.name}` | 1 | `$constraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/apps/new/+page.svelte` | `spread attribute @ {...$constraints.urn}` | 1 | `$constraints.urn`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/integrations/+page.svelte` | `spread attribute @ {...$integrationConstraints.readBranch}` | 1 | `$integrationConstraints.readBranch`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/integrations/+page.svelte` | `spread attribute @ {...$integrationConstraints.source}` | 1 | `$integrationConstraints.source`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/integrations/+page.svelte` | `spread attribute @ {...$integrationConstraints.writeBranch}` | 1 | `$integrationConstraints.writeBranch`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte` | `dynamic HTML @ {@html draftPreview.html}` | 1 | edited node draft → `parseNodeContent` → imported `renderNodeMarkdown` (DOMPurify) → `draftPreview.html`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte` | `dynamic HTML @ {@html renderedAbstractHtml}` | 1 | `node.abstract` → imported `renderNodeMarkdown` (DOMPurify) → `renderedAbstractHtml`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte` | `dynamic HTML @ {@html renderedHtml}` | 1 | node content body → imported `renderNodeMarkdown` (DOMPurify) → `renderedHtml`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/memories/[id]/nodes/[nodeId]/chat-handoff.harness.svelte` | `spread attribute @ {...a.props}` | 1 | `a.props` component prop in `chat-handoff.harness.svelte`; only imported by `chat-form-ids.client.test.ts`. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/routes/app/memories/[id]/nodes/[nodeId]/chat-handoff.harness.svelte` | `spread attribute @ {...b.props}` | 1 | `b.props` component prop in `chat-handoff.harness.svelte`; only imported by `chat-form-ids.client.test.ts`. **Kept:** the guard does not resolve or validate the spread keys and values at this binding. |
| `src/routes/app/memories/[id]/nodes/new/+page.svelte` | `spread attribute @ {...$constraints.loc}` | 1 | `$constraints.loc`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/nodes/new/+page.svelte` | `spread attribute @ {...$constraints.name}` | 1 | `$constraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/nodes/new/+page.svelte` | `spread attribute @ {...$constraints.nodeType}` | 1 | `$constraints.nodeType`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/settings/+page.svelte` | `spread attribute @ {...$settingsConstraints.displayName}` | 1 | `$settingsConstraints.displayName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/[id]/settings/+page.svelte` | `spread attribute @ {...$settingsConstraints.urnSlug}` | 1 | `$settingsConstraints.urnSlug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/new/+page.svelte` | `spread attribute @ {...$constraints.displayName}` | 1 | `$constraints.displayName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/memories/new/+page.svelte` | `spread attribute @ {...$constraints.slug}` | 1 | `$constraints.slug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/+page.svelte` | `spread attribute @ {...$profileConstraints.name}` | 1 | `$profileConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/+page.svelte` | `spread attribute @ {...$profileConstraints.urn}` | 1 | `$profileConstraints.urn`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/agents/install/[aid]/+page.svelte` | `spread attribute @ {...$installConstraints.name}` | 1 | `$installConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/agents/install/[aid]/+page.svelte` | `spread attribute @ {...$installConstraints.urn}` | 1 | `$installConstraints.urn`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/agents/new/+page.svelte` | `spread attribute @ {...$constraints.displayName}` | 1 | `$constraints.displayName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/agents/new/+page.svelte` | `spread attribute @ {...$constraints.slug}` | 1 | `$constraints.slug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/create-chatbot/+page.svelte` | `spread attribute @ {...$constraints.agentName}` | 1 | `$constraints.agentName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/create-chatbot/+page.svelte` | `spread attribute @ {...$constraints.agentSlug}` | 1 | `$constraints.agentSlug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/create-chatbot/+page.svelte` | `spread attribute @ {...$constraints.systemMemorySlug}` | 1 | `$constraints.systemMemorySlug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/exchange/[connectionId]/+page.svelte` | `dynamic HTML @ {@html sanitizeEmailHtml(msg.body)}` | 1 | exchange `msg.body` → browser-side `sanitizeEmailHtml` / DOMPurify. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/app/orgs/[id]/exchange/[connectionId]/+page.svelte` | `spread attribute @ {...$replyConstraints.body}` | 1 | `$replyConstraints.body`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/integrations/+page.svelte` | `spread attribute @ {...$githubAppConstraints.appId}` | 1 | `$githubAppConstraints.appId`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/integrations/+page.svelte` | `spread attribute @ {...$githubAppConstraints.privateKey}` | 1 | `$githubAppConstraints.privateKey`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/integrations/+page.svelte` | `spread attribute @ {...$githubInstallationConstraints.installationId}` | 1 | `$githubInstallationConstraints.installationId`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/members/+page.svelte` | `spread attribute @ {...$inviteConstraints.email}` | 1 | `$inviteConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/members/+page.svelte` | `spread attribute @ {...$inviteConstraints.name}` | 1 | `$inviteConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/memories/new/+page.svelte` | `spread attribute @ {...$constraints.displayName}` | 1 | `$constraints.displayName`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/memories/new/+page.svelte` | `spread attribute @ {...$constraints.slug}` | 1 | `$constraints.slug`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/[id]/runs/+page.svelte` | `dynamic class @ class="rounded-full px-2 py-0.5 text-xs font-medium {statusChipClass(run.status)}"` | 1 | `statusChipClass` in `src/lib/flow/runs.ts`. **Marginal contrast candidate:** completed state uses green-700 on green-100; #3160 tracks real-surface remeasurement (4.496:1 compiled-CSS probe, 4.503:1 token calculation). The exception stays because the guard does not follow this imported producer. |
| `src/routes/app/orgs/new/+page.svelte` | `spread attribute @ {...$constraints.name}` | 1 | `$constraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/orgs/new/+page.svelte` | `spread attribute @ {...$constraints.urn}` | 1 | `$constraints.urn`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/app/workers/[id]/+page.svelte` | `dynamic HTML @ {@html renderedBriefing}` | 1 | `data.worker.prompt` → `renderMarkdown` → imported `renderChatMarkdown` / DOMPurify → `renderedBriefing`. **Kept:** runtime content/attributes are not enumerated by the source guard; sanitization is not a contrast proof. |
| `src/routes/contact/+page.svelte` | `spread attribute @ {...$contactConstraints.email}` | 1 | `$contactConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/contact/+page.svelte` | `spread attribute @ {...$contactConstraints.message}` | 1 | `$contactConstraints.message`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/contact/+page.svelte` | `spread attribute @ {...$contactConstraints.name}` | 1 | `$contactConstraints.name`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/invite/[token]/+page.svelte` | `spread attribute @ {...$emailConstraints.email}` | 1 | `$emailConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/signin/+page.svelte` | `spread attribute @ {...$emailConstraints.email}` | 1 | `$emailConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |
| `src/routes/signup/+page.svelte` | `spread attribute @ {...$emailConstraints.email}` | 1 | `$emailConstraints.email`: constraints store returned by imported `superForm`, originating in form data/schema. **Kept:** runtime spread values are not proven by this source binding. |

## Constraints and trace boundary

The installed Superforms `InputConstraint` type (`sveltekit-superforms/dist/jsonSchema/constraints.d.ts`) declares `pattern`, `min`, `max`, `required`, `step`, `minlength` and `maxlength`, not class or style. Its schema constraint builder emits those validation keys. `superForm` also accepts `form.constraints` as runtime data, and the guard does not validate its keys; the source-level contract is not a runtime proof. Those entries remain kept. A separately reviewed, fail-closed way to recognize proven constraint-only spreads could reduce this baseline; coordinate with #3137 rather than treating all similarly named spreads as safe.

## Verification

`test-slot run -- pnpm test --project node scripts/amber-guard` passed 12 tests. A repository red control added `src/__amber_3119_red_control.svelte` containing `<p class={externalClass}>` and ran `test-slot run -- pnpm test --project node scripts/amber-guard/repository-baseline.test.ts`: it failed with `Unreviewed (1)` for that exact binding; the temporary file was removed and the focused suite passed. No exception was removed or narrowed. This audit is a dated snapshot, not an automatically maintained mirror of later baseline changes.


## Imported producers at the audit snapshot

The complete declarations below are copied from the baseline commit, including the shared constants needed to expand template results. Each recorded return comes from these local literals and the documented selection logic. A textual check finds no light-mode `text-amber-50` through `text-amber-700` among them; `avatarColorOf` returns background classes only; compiled-CSS Chromium probes with white initials found indigo 3.96:1, teal 3.67:1, amber 3.11:1, rose 3.75:1, sky 4.02:1 and violet 4.40:1. These were probe elements, not the real route; #3155 tracks verification and fix. Amber-800 is present in some outputs. A targeted Chromium probe applied 23 captured class strings containing both explicit text and background classes to synthetic elements on white (light) and zinc-900 (dark). Only green-700/green-100 (4.496:1 light) and cancelled-chip zinc-500/zinc-100 (4.392:1 light) fell below 4.5:1; #3160 tracks actual-route verification, including the green pair’s 4.503:1 token calculation. The probe did not render the real routes, inherited colours or other caller contexts; outputs without both explicit text and background classes were not contrast-measured. The guard still cannot follow a later producer change at the unchanged binding, so each imported binding remains kept.

### src/lib/flow/runs.ts

```ts
export function statusChipClass(status: ReceivedRunStatus): string {
  switch (runStatusDisplay(status)) {
    case 'COMPLETED':
      return 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300';
    case 'FAILED':
    case 'TIMED_OUT':
      return 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300';
    case 'RUNNING':
      return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300';
    case 'CANCELLED':
      return 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';
    case 'PENDING':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
    case 'unknown':
      return 'border border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300';
  }
}
```

### src/lib/components/team-chat-thread.ts

```ts
const AVATAR_COLORS = [
  'bg-indigo-500',
  'bg-teal-600',
  'bg-amber-600',
  'bg-rose-500',
  'bg-sky-600',
  'bg-violet-500',
] as const;

export function avatarColorOf(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
```

### src/lib/components/worklog.ts

```ts
const ACTION_CLASSES: Record<string, string> = {
  opened: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  merged: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  closed: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  reviewed: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  pushed: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
};

const ACTION_NEUTRAL = 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300';

export function actionClass(action: string): string {
  // #835 — `lookupOwn`, because the docblock above is exactly the contract a
  // bare index breaks. `action` is a FREE VERB on the worklog
  // (`hadron_record_work(action:)` accepts any string), so `constructor` and
  // `__proto__` are values a caller can genuinely record. Indexed directly they
  // are non-nullish, so `??` never reaches ACTION_NEUTRAL and the chip is
  // handed a function or Object.prototype as its class list.
  //
  // Lowercasing narrows but does not close it: `toString`/`valueOf` fold to
  // non-keys, `constructor` and `__proto__` are already lowercase.
  return lookupOwn(ACTION_CLASSES, action?.trim().toLowerCase()) ?? ACTION_NEUTRAL;
}
```

### src/lib/agent-tasks/status.ts

```ts
const CHIP = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap';

export function taskStateChipClass(state: TaskDisplayState): string {
  switch (state) {
    case 'backlog':
      // Dashed outline: parked, not in play.
      return `${CHIP} border border-dashed border-zinc-400 text-zinc-600 dark:border-zinc-500 dark:text-zinc-300`;
    case 'queued':
      return `${CHIP} border border-amber-400 text-amber-800 dark:border-amber-600 dark:text-amber-300`;
    case 'pending':
      return `${CHIP} bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200`;
    case 'started':
      return `${CHIP} bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200`;
    case 'finished':
      return `${CHIP} bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200`;
    case 'cancelled':
      return `${CHIP} bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400`;
    case 'unknown':
      return `${CHIP} border border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300`;
  }
}

export const WAITING_CHIP_CLASS = `${CHIP} border border-blue-300 text-blue-700 dark:border-blue-700 dark:text-blue-300`;

export function outcomeClass(outcome: string): string {
  if (outcome === 'failed') return 'text-red-700 dark:text-red-300';
  if (outcome === 'succeeded') return 'text-green-700 dark:text-green-300';
  return 'text-zinc-700 dark:text-zinc-300';
}
```

### src/lib/agent-tasks/roster.ts

```ts
const CHIP = 'inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-xs font-medium [overflow-wrap:anywhere]';

export function rosterStateChipClass(state: string): string {
  switch (state) {
    case 'YOUR_MOVE':
      return `${CHIP} bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200`;
    case 'UNAVAILABLE':
      return `${CHIP} bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200`;
    case 'ASSIGNED_NOT_STARTED':
      return `${CHIP} bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200`;
    case 'WAITING':
      return `${CHIP} border border-blue-300 text-blue-700 dark:border-blue-700 dark:text-blue-300`;
    case 'WORKING':
      return `${CHIP} bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200`;
    case 'AVAILABLE':
      return `${CHIP} bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-200`;
    default:
      return `${CHIP} border border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300`;
  }
}
```

### src/lib/layout/app-shell.ts

```ts
export const APP_SHELL_ROW = 'flex gap-4 px-4 py-8 sm:gap-8 sm:px-6';

export const APP_SHELL_CONTENT = 'min-w-0 flex-1';

export function appShellNavClass(menuOpen: boolean | null): string {
  return `sticky top-8 self-start w-48 shrink-0 flex-col ${menuOpen === null ? 'hidden sm:flex' : 'flex'}`;
}
```

### src/routes/app/apps/[appId]/release-notice.ts

```ts
const NEUTRAL = {
  role: 'status',
  class: 'border-zinc-300 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
} as const;

const CHROME: Record<ReleaseOutcome, { role: 'status' | 'alert'; class: string }> = {
  released: {
    role: 'status',
    class: 'border-green-300 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300',
  },
  'announcement-failed': {
    role: 'alert',
    class: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200',
  },
  'not-held': NEUTRAL,
};

export function releaseNotice(message: ReleaseWorkerMessage | undefined | null): ReleaseNotice | null {
  if (message?.type !== 'success') return null;
  // The `|| NEUTRAL` is not dead code the type system already rules out. This
  // message crosses a version boundary: it is composed by the ACTION and read by
  // whichever page bundle the browser happens to be running, so a deploy that
  // adds a fourth outcome reaches an open tab whose `CHROME` has three. The
  // lookup is then `undefined` at runtime while typed non-nullable, and reading
  // `.role` off it throws inside a `$derived` — taking the whole page down to
  // decorate a box. Unknown degrades to neutral, exactly as absent does.
  // #835 — `lookupOwn` for the same cross-version reason the comment above
  // gives. An inherited key is truthy, so `|| NEUTRAL` never fires and `chrome`
  // becomes a function whose `.role` and `.class` are both undefined: the
  // notice renders with no ARIA role, which is the a11y half of the very
  // degradation this fallback exists to prevent.
  const chrome = lookupOwn(CHROME, message.outcome) ?? NEUTRAL;
  return { text: message.text, role: chrome.role, class: chrome.class };
}
```
