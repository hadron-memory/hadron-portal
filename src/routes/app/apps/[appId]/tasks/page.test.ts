/**
 * portal#1052 — the board and the task page, rendered on the server.
 *
 * Read-only is a review criterion (Holger #10660): neither page renders a
 * write control, and the one quiet line says where writes happen.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { parseHandle } from '$lib/agent-tasks/handle';
import { selectsFieldPath } from '$lib/test/graphql-selection';
import { AGENT_TASK_DETAIL_QUERY } from '$lib/server/queries';

// The node lane has no $app/* (only the client lane aliases navigation).
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn(), beforeNavigate: () => {} }));
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: false, version: 'test' }));
vi.mock('$app/forms', () => ({ enhance: () => ({}) }));
import Board from './+page.svelte';
import TaskPage from './[taskId]/+page.svelte';

const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const holger = { id: 'u1', kind: 'USER' as const, name: 'Holger', urn: null };
const dara = { id: 'w-dara', kind: 'WORKER' as const, name: 'Dara', urn: 'hrn:worker:acme.com:team:dara' };

const task = (over: Record<string, unknown> = {}) => ({
  id: 't1', parentTaskId: null, title: 'Ship it', status: 'STARTED', queued: false, waitingOnChildren: false,
  source: null, owner: holger, assignee: dara, startBy: null, createdAt: '2026-10-15T10:00:00Z', updatedAt: null, tags: [],
  ...over,
});

function board(over: Record<string, unknown> = {}) {
  return render(Board as never, {
    props: {
      data: { app, filter: 'active', boardLimit: 200, loadedAt: '2026-10-16T01:00:00Z', impersonating: null,
        board: { kind: 'ok', value: { tasks: [], capped: false } }, ...over },
    },
  } as never).body;
}

/**
 * portal#1090 narrows #1127's read-only pin: the board may now link to New
 * task, and nothing else. No form renders on it, and Park never appears
 * (it is a task-page control, portal#1143).
 */
function expectBoardWrites(html: string) {
  // Uma's P3-3: New task is on the board, so the note says so.
  expect(html).toContain('Create a task with New task; direct it from its page, the CLI or MCP.');
  expect(html).toMatch(/href="\/app\/apps\/app-1\/tasks\/new"[^>]*>\s*New task/);
  expect(html).toMatch(/<form[^>]*method="GET"/);
  expect(html).not.toMatch(/\bPark\b/);
  expect(html).not.toMatch(/<button[^>]*>\s*(Assign|Reassign|Cancel|Ready|Make ready|Acknowledge)/i);
}

/** The task page's bar holds exactly these buttons, in order, and no form until a panel opens. */
function barButtons(html: string): string[] {
  const bar = html.match(/data-testid="task-actions"[\s\S]*?<\/div>/)?.[0] ?? '';
  return [...bar.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1].trim());
}

describe('board narrowing (portal#1427)', () => {
  const overdueBox = (html: string) => html.match(/<input[^>]*name="overdue"[^>]*>/)?.[0] ?? '';

  it('offers Overdue and a tag field, unset, when nothing is narrowed', () => {
    const html = board();
    expect(html).toContain('Tagged with all of');
    expect(html).toContain('Overdue only');
    expect(overdueBox(html)).not.toMatch(/\bchecked\b/);
    expect(overdueBox(html)).not.toMatch(/aria-disabled/);
    expect(html).toMatch(/name="tags"[^>]*value=""/);
  });

  it('shows the narrowing it was loaded with', () => {
    const html = board({ filter: 'queued', overdue: true, tags: ['ops', 'infra'] });
    expect(overdueBox(html)).toMatch(/\bchecked\b/);
    expect(html).toMatch(/name="tags"[^>]*value="ops, infra"/);
  });

  // Uma #48051: aria-disabled, not native disabled, so it stays focusable and the reason is heard.
  it('Overdue is aria-disabled and focusable, with its reason, in Ended and Backlog', () => {
    for (const filter of ['ended', 'backlog']) {
      const html = board({ filter });
      expect(overdueBox(html)).toMatch(/aria-disabled="true"/);
      expect(overdueBox(html)).not.toMatch(/\sdisabled\b/);
      expect(overdueBox(html)).toMatch(/aria-describedby="task-overdue-guidance"/);
      expect(html).toMatch(/id="task-overdue-guidance"[^>]*>\s*Overdue applies to Active, Queued and All tasks\./);
    }
    for (const filter of ['active', 'queued', 'all']) expect(overdueBox(board({ filter }))).not.toMatch(/aria-disabled/);
  });

  it('says so when Overdue was dropped for the bucket', () => {
    expect(board({ filter: 'ended', overdueDropped: true })).toContain('Overdue was turned off: it does not apply to Ended tasks.');
    expect(board({ filter: 'ended' })).not.toContain('Overdue was turned off');
  });

  it('status links, views and Clear keep the narrowing the right way', () => {
    const html = board({ filter: 'active', overdue: true, tags: ['ops'], text: 'x' });
    expect(html).toContain('href="/app/apps/app-1/tasks?status=ended&amp;text=x&amp;overdue=1&amp;tags=ops"');
    expect(html).toContain('href="/app/apps/app-1/tasks?text=x&amp;overdue=1&amp;tags=ops"');
    expect(html).toMatch(/href="\/app\/apps\/app-1\/tasks"[^>]*>\s*Clear/);
  });

  it('a filtered-empty board says the filters matched nothing, not that the App has no tasks', () => {
    const empty = { kind: 'ok', value: { tasks: [], capped: false } };
    expect(board({ filter: 'all', overdue: true, board: empty })).toContain('No tasks match these filters.');
    expect(board({ filter: 'all', tags: ['ops'], board: empty })).toContain('No tasks match these filters.');
    expect(board({ filter: 'all', board: empty })).toContain('No tasks in this App yet.');
  });

  it('a failed read stays an error with the narrowing on, never an empty board', () => {
    const html = board({ overdue: true, tags: ['ops'], board: { kind: 'failed' } });
    expect(html).toContain('Couldn’t load tasks.');
    expect(html).not.toContain('No tasks match these filters.');
  });
});

describe('board', () => {
  it('renders backlog, queued and pending as three different states', () => {
    const html = board({
      filter: 'all',
      board: { kind: 'ok', value: { capped: false, tasks: [
        task({ id: 'b', title: 'Parked one', status: 'BACKLOG', assignee: null }),
        task({ id: 'q', title: 'Queued one', status: 'PENDING', queued: true, assignee: null }),
        task({ id: 'p', title: 'Pending one', status: 'PENDING' }),
      ] } },
    });
    expect(html).toMatch(/data-state="backlog"[^>]*>Backlog</);
    expect(html).toMatch(/data-state="queued"[^>]*>Queued</);
    expect(html).toMatch(/data-state="pending"[^>]*>Pending</);
    expect(html).toContain('Nobody yet');
    expect(html).toContain('href="/app/apps/app-1/tasks/b"');
    expectBoardWrites(html);
  });

  it('a started task waiting on subtasks gets a second chip, never a status', () => {
    const html = board({ board: { kind: 'ok', value: { capped: false, tasks: [task({ waitingOnChildren: true })] } } });
    expect(html).toMatch(/data-state="started"[^>]*>Started</);
    expect(html).toContain('Waiting on subtasks');
  });

  it.each([
    ['active', 'No active tasks.'],
    ['backlog', 'No backlog tasks.'],
    ['queued', 'Nothing queued.'],
    ['ended', 'No ended tasks.'],
    ['all', 'No tasks in this App yet.'],
  ])('an empty %s filter says so, above a grid that stays mounted', (filter, text) => {
    const html = board({ filter });
    expect(html).toContain(text);
    expect(html).toContain('Search title and description');
  });

  it('marks the current filter, with Backlog as its own link', () => {
    const html = board({ filter: 'backlog' });
    expect(html).toMatch(/href="\/app\/apps\/app-1\/tasks\?status=backlog"[^>]*aria-current="page"/);
    expect(html).toMatch(/href="\/app\/apps\/app-1\/tasks"[^>]*>Active</);
  });

  it('offers no rows-per-page menu: the server pager is the only pagination (portal#3092)', () => {
    expect(board()).not.toMatch(/<option value="20"/);
  });

  it('a board with more pages names the range, the total and Next page (portal#3092)', () => {
    const html = board({ board: { kind: 'ok', value: { tasks: [task()], total: 230, hasMore: true, page: 1, pageSize: 50 } } });
    expect(html).toContain('Tasks shown: 1–1 of 230');
    expect(html).toContain('Next page');
    expect(html).not.toContain('There may be more');
  });

  it('a failed read is an alert, never an empty list', () => {
    const html = board({ board: { kind: 'failed' } });
    expect(html).toContain('Couldn’t load tasks.');
    expect(html).not.toContain('No active tasks.');
  });

  it('a non-participant sees the inline state, with no grid', () => {
    const html = board({ board: { kind: 'not-participant' }, impersonating: 'Mike' });
    expect(html).toContain('You don’t take part in this App’s tasks.');
    expect(html).toContain('You’re viewing as Mike');
    expect(html).not.toContain('Search tasks…');
  });
});

const detail = (over: Record<string, unknown> = {}) => ({
  ...task(), appId: 'app-1', description: null, requirements: null, createdBy: holger, createdByRunId: null,
  assignedAt: null, assignedBy: null, startedAt: null, finishedAt: null, cancelledAt: null, closeSessionWhenDone: true, finishWithChild: false, endConditions: [] as string[],
  result: null, sessionEndRequest: null, clonedFrom: null, ...over,
});

function taskPage(over: Record<string, unknown> = {}) {
  return render(TaskPage as never, {
    props: {
      data: { app, task: detail(), ancestors: [], ancestorsTruncated: false,
        canWrite: true, impersonating: null, created: false,
        // portal#2261: the first screen only. History, Review, Clones, the relations, the findings and the pickers
        // are read when shown (sections.client.test.ts), so a server render holds their loading lines, never their rows.
        tree: { kind: 'ok', value: { rows: [detail()], capped: false } }, ...over },
    },
  } as never).body;
}

describe('task page', () => {
  describe('Finishes with its children (portal#2944)', () => {
    it('says so when the task is finished by its children', () => {
      expect(taskPage({ task: detail({ finishWithChild: true }) })).toContain('Finishes by itself once every child task is finished');
    });
    it('says it stays open until finished by hand when it is not', () => {
      expect(taskPage({ task: detail({ finishWithChild: false }) })).toContain('Stays open until finished by hand');
    });
  });

  describe('Finishes only when (portal#2962)', () => {
    const box = (html: string) => html.match(/data-testid="task-end-conditions"[\s\S]*?<\/ul>/)?.[0] ?? '';

    it('lists both conditions by their plain wording, in the order the server sent, and never the enum names', () => {
      const html = taskPage({ task: detail({ endConditions: ['PR_FROZEN', 'SEATS_STARTED'] }) });
      expect(html).toContain('Finishes only when');
      const a = box(html).indexOf('PR head frozen');
      const b = box(html).indexOf('Review seats started');
      expect(a).toBeGreaterThan(-1);
      expect(b).toBeGreaterThan(a);
      expect(box(html)).not.toContain('PR_FROZEN');
      expect(box(html)).not.toContain('SEATS_STARTED');
    });
    it('shows the server order as sent, not a sort of its own', () => {
      const html = box(taskPage({ task: detail({ endConditions: ['SEATS_STARTED', 'PR_FROZEN'] }) }));
      expect(html.indexOf('Review seats started')).toBeLessThan(html.indexOf('PR head frozen'));
    });
    it('states each condition as the server judges it, never as reviewed or approved', () => {
      const html = box(taskPage({ task: detail({ endConditions: ['PR_FROZEN', 'SEATS_STARTED'] }) }));
      expect(html).toContain('The task’s PR has a frozen head.');
      expect(html).toContain('a review schedule, and every scheduled review seat has a current task started or finished at the latest frozen head.');
      expect(html).not.toMatch(/reviewed|approved/i);
    });
    it('shows one condition alone', () => {
      const html = taskPage({ task: detail({ endConditions: ['SEATS_STARTED'] }) });
      expect(html).toContain('Review seats started');
      expect(html).not.toContain('PR head frozen');
    });
    it('shows no section for an empty list', () => {
      const html = taskPage({ task: detail({ endConditions: [] }) });
      expect(html).not.toContain('Finishes only when');
      expect(html).not.toContain('task-end-conditions');
    });
    it('a row with no field renders no section and does not throw', () => {
      const t = detail() as Record<string, unknown>;
      delete t.endConditions;
      let html = '';
      expect(() => { html = taskPage({ task: t }); }).not.toThrow();
      expect(html).not.toContain('task-end-conditions');
    });
    it('a condition this build does not know shows raw, with no empty help line', () => {
      const html = box(taskPage({ task: detail({ endConditions: ['SOMETHING_NEW'] }) }));
      expect(html).toContain('SOMETHING_NEW');
      expect(html).not.toMatch(/<span[^>]*>\s*<\/span>/);
    });
    it('the detail query selects endConditions on the task', () => {
      expect(selectsFieldPath(AGENT_TASK_DETAIL_QUERY, 'AgentTaskDetail', ['agentTask', 'endConditions'])).toBe(true);
      expect(selectsFieldPath(AGENT_TASK_DETAIL_QUERY.replace(/^\s*endConditions$/m, ''), 'AgentTaskDetail', ['agentTask', 'endConditions'])).toBe(false);
    });
  });

  describe('Properties (portal#1340)', () => {
    const pre = (html: string) => (html.match(/data-testid="task-properties-value"[^>]*>([^<]*)</) ?? [])[1];
    const unescape = (h: string) => h.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

    it('a root and its child each show their OWN object', () => {
      const root = taskPage({ task: detail({ properties: { who: 'root' } }) });
      const child = taskPage({ task: detail({ id: 't2', parentTaskId: 't1', properties: { who: 'child' } }) });
      expect(JSON.parse(unescape(pre(root)))).toEqual({ who: 'root' });
      expect(JSON.parse(unescape(pre(child)))).toEqual({ who: 'child' });
    });

    it('a child with null shows the empty state even though its root has properties', () => {
      const rootRow = detail({ id: 't1', properties: { who: 'root-secret' } });
      const html = taskPage({
        task: detail({ id: 't2', parentTaskId: 't1', properties: null }),
        ancestors: [{ id: 't1', handle: 'AT1', title: 'Root', parentTaskId: null, properties: { who: 'root-secret' } }],
        tree: { kind: 'ok', value: { rows: [rootRow, detail({ id: 't2', parentTaskId: 't1', properties: null })], capped: false } },
      });
      expect(html).not.toContain('task-properties-value');
      expect(html).not.toContain('root-secret');
      expect(html).toContain('data-testid="task-properties-empty"');
    });

    it('a payload without the field is the empty state, and nothing is invented from status or tags', () => {
      const html = taskPage({ task: detail({ tags: ['ready', 'tier-p'] }) });
      expect(html).toContain('data-testid="task-properties-empty"');
      expect(html).not.toContain('task-properties-value');
    });

    it('is read-only: no inherited label, no properties form or edit control', () => {
      const html = taskPage({ task: detail({ properties: { a: 1 } }) });
      const section = html.slice(html.indexOf('id="task-properties"'), html.indexOf('id="subtasks"'));
      expect(section).not.toMatch(/inherit/i);
      expect(section).not.toMatch(/<(form|input|button|textarea)\b/);
      // portal#2261: the priority form lives in the deferred relations section (sections.client.test.ts).
      expect([...html.matchAll(/<form[^>]*action="([^"]+)"/g)].map((m) => m[1])).toEqual(['?/priority']); // the no-JS priority form (portal#2263 P2#4)
    });
  });

  it('shows the id and the CLI line that reads it, and says where the right to change it comes from', () => {
    const html = taskPage();
    expect(html).toContain('hadron team task get t1');
    expect(html).toContain('No subtasks');
    expect(html).toContain('You can change a task you own, or any task if you manage the App.');
    expect([...html.matchAll(/<form[^>]*action="([^"]+)"/g)].map((match) => match[1])).toEqual(['?/priority']); // the no-JS priority form (portal#2263 P2#4)
    expect(html).not.toMatch(/\bPark\b/);
  });

  it('a backlog task has no assignee, said in words', () => {
    const html = taskPage({ task: detail({ status: 'BACKLOG', assignee: null }) });
    expect(html).toMatch(/data-state="backlog"[^>]*>Backlog</);
    expect(html).toContain('None: backlog tasks have no assignee and aren’t matched');
  });

  it('a queued task says who it waits for, from its requirements', () => {
    const html = taskPage({
      task: detail({ status: 'PENDING', queued: true, assignee: null, requirements: { role: 'portal-engineer', familyIn: ['claude'], familyNotIn: null, excludeWorkerIds: null } }),
    });
    expect(html).toContain('Nobody yet: waiting for a worker with role portal-engineer, model family claude');
  });

  it('a task with a minimum tier says it in the waiting-for line; one without says nothing of tiers (portal#1523)', () => {
    const req = { role: null, familyIn: null, familyNotIn: null, excludeWorkerIds: null };
    const withTier = taskPage({ task: detail({ status: 'PENDING', queued: true, assignee: null, requirements: { ...req, minTier: 'high' } }) });
    expect(withTier).toContain('Nobody yet: waiting for a worker with a high-tier model or higher');
    const without = taskPage({ task: detail({ status: 'PENDING', queued: true, assignee: null, requirements: { ...req, role: 'qa-engineer' } }) });
    expect(without).not.toMatch(/tier/i);
  });

  it('the description is text: markup is escaped and only http(s) URLs link', () => {
    const html = taskPage({ task: detail({ description: '<b>hi</b> see https://example.com/x and javascript:alert(1)' }) });
    expect(html).toContain('&lt;b>hi&lt;/b>');
    expect(html).toContain('href="https://example.com/x"');
    expect(html).not.toContain('href="javascript:');
  });

  it('nests the subtasks below the task', () => {
    const html = taskPage({
      tree: { kind: 'ok', value: { capped: false, rows: [detail(), task({ id: 'c1', parentTaskId: 't1', title: 'Child one', status: 'BACKLOG', assignee: null })] } },
    });
    expect(html).toContain('href="/app/apps/app-1/tasks/c1"');
    expect(html).toContain('Child one');
    expect(html).not.toContain('No subtasks');
  });

  it('hedges the capped tree notice, and shows no notice without the cap (#1770)', () => {
    const capped = taskPage({ tree: { kind: 'ok', value: { rows: [detail()], capped: true } } });
    expect(capped).toContain('Showing the first 1000 tasks in this tree; deeper or later subtasks may not be shown.');
    expect(taskPage()).not.toContain('Showing the first 1000 tasks in this tree');
  });

  // Uma's P2-1 on #1127: an inline <a class="truncate"> never truncates, so a
  // long Source URL pushed the page sideways. Each source element is a block
  // bounded by its cell, and the facts' value tracks may shrink.
  it('a long source can’t widen the page', () => {
    const html = taskPage({ task: detail({ source: 'https://example.com/' + 'x'.repeat(300) }) });
    expect(html).toMatch(/<a href="https:\/\/example\.com\/x+"[^>]*class="block max-w-full truncate/);
    expect(html).toContain('md:grid-cols-[max-content_minmax(0,1fr)_max-content_minmax(0,1fr)]');
  });
});

// portal#1090 — the action bar (design §3). It follows the task's STATE only;
// authority is the server's, so every non-impersonating participant sees it.
describe('task page action bar (#1090)', () => {
  it.each([
    [{ status: 'BACKLOG', assignee: null }, ['Make ready', 'Assign…', 'Edit details', 'Cancel…']],
    [{ status: 'PENDING', queued: true, assignee: null }, ['Assign…', 'Park…', 'Edit details', 'Cancel…']],
    [{ status: 'PENDING', queued: false }, ['Reassign…', 'Edit details', 'Cancel…']],
    [{ status: 'STARTED' }, ['Reassign…', 'Edit details', 'Cancel…']],
  ])('%j offers %j', (over, buttons) => {
    const html = taskPage({ task: detail(over) });
    expect(barButtons(html)).toEqual(buttons);
    // portal#1143: Park is offered for an unassigned PENDING task and nowhere else.
    expect(html.includes('Park…')).toBe(buttons.includes('Park…'));
  });

  it.each(['FINISHED', 'CANCELLED'])('an ended task (%s) offers nothing and says so', (status) => {
    const html = taskPage({ task: detail({ status }) });
    expect(barButtons(html)).toEqual([]);
    expect(html).toContain('An ended task can’t be changed.');
  });

  it('an impersonation session gets one muted line and no buttons', () => {
    const html = taskPage({ task: detail({ status: 'BACKLOG', assignee: null }), canWrite: false, impersonating: 'Mike' });
    expect(barButtons(html)).toEqual([]);
    expect(html).toContain('Viewing as Mike: changes are switched off in a support session.');
  });

  it('a just-created task says so in a status line', () => {
    // The status region is persistent (LiveRegion); the message is the box inside it.
    expect(taskPage({ created: true })).toMatch(/role="status"[^>]*>(?:<!--[^>]*-->|<p[^>]*>)*[^<]*Task created\./);
  });
});

describe('board New task (#1090)', () => {
  it('is hidden in an impersonation session', () => {
    // The note names New task (Uma's P3-3); the LINK is what an impersonation session must not get.
    expect(board({ impersonating: 'Mike' })).not.toMatch(/href="\/app\/apps\/app-1\/tasks\/new"/);
  });
});

// portal#1349: the immutable handle beside the title, on every task surface.
describe('task handles', () => {
  const H = 'AT3.405';

  // portal#1415 item 1: the chip's accessible name is CONTENT — a visually
  // hidden "Task handle" prefix — not an aria-label attribute, whose support
  // on a generic <code> is uneven. The pins match what an AT actually reads.
  // `MARK` tolerates the {#if} comment markers Svelte's SSR puts between the
  // tag and the span; the \s* is the &nbsp; that keeps "handle" and the value
  // from running together as one word.
  const esc = (s: string) => s.replaceAll('.', '\\.');
  const MARK = '(?:<!--.*?-->)*';
  const HANDLE_CHIP = (h: string) =>
    new RegExp(`<code[^>]*data-task-handle[^>]*>${MARK}<span class="[^"]*\\bsr-only\\b[^"]*"[^>]*>Task handle\\s*</span>${MARK}${esc(h)}</code>`);
  const CRUMB_CHIP = (h: string) =>
    new RegExp(`<code[^>]*data-crumb-chip[^>]*>${MARK}<span class="[^"]*\\bsr-only\\b[^"]*"[^>]*>Task handle\\s*</span>${MARK}${esc(h)}</code>`);

  it('board: title stays the link text, the handle is a quiet chip, and the link points at the handle', () => {
    const html = board({ board: { kind: 'ok', value: { capped: false, tasks: [task({ id: 'abc', handle: H })] } } });
    expect(html).toContain(`href="/app/apps/app-1/tasks/${H}"`);
    expect(html).toContain(`href="/app/apps/app-1/tasks/${H}#subtasks"`);
    expect(html).toMatch(HANDLE_CHIP('AT3.405'));
    expect(html).not.toMatch(/<code[^>]*data-task-handle[^>]*\saria-label/);
    expect(html).not.toContain('tasks/abc');
  });

  it('board: a row with no handle links by id and draws no chip — never an invented one', () => {
    const html = board({ board: { kind: 'ok', value: { capped: false, tasks: [task({ id: 'abc' })] } } });
    expect(html).toContain('href="/app/apps/app-1/tasks/abc"');
    expect(html).not.toContain('data-task-handle');
  });

  it('a 64-character, 16-deep handle gets truncation styling in the chip but is whole in title and name', () => {
    // The server's bounds (64 characters, 16 segments); a layout test would need a browser.
    const long = 'AT' + [...Array(15).fill('100'), '10'].join('.');
    expect(long).toHaveLength(64);
    expect(long.slice(2).split('.')).toHaveLength(16);
    expect(parseHandle(long)?.handle).toBe(long);
    const html = board({ board: { kind: 'ok', value: { capped: false, tasks: [task({ handle: long })] } } });
    expect(html).toMatch(/data-task-handle/);
    expect(html).toContain(`title="${long}"`);
    expect(html).toMatch(new RegExp(`class="[^"]*\\btruncate\\b[^"]*"[^>]*title="${long.replaceAll('.', '\\.')}"`));
  });

  it('detail: handle chip by the title, three copy values with VISIBLE names (handle, id, CLI), id not the only addressable thing', () => {
    const html = taskPage({ task: detail({ id: 'abc', handle: H }) });
    expect(html).toMatch(HANDLE_CHIP('AT3.405'));
    expect(html).toContain('aria-label="Copy the task handle"');
    expect(html).toContain('aria-label="Copy the task id"');
    expect(html).toContain('aria-label="Copy the CLI command that reads this task"');
    // portal#1415 item 2: three "Copy" buttons need visible names a sighted
    // reader can tell apart — Handle, ID, CLI — not aria-labels alone.
    expect(html).toMatch(/<span[^>]*data-copy-name[^>]*>\s*Handle\s*<\/span>/);
    expect(html).toMatch(/<span[^>]*data-copy-name[^>]*>\s*ID\s*<\/span>/);
    expect(html).toMatch(/<span[^>]*data-copy-name[^>]*>\s*CLI\s*<\/span>/);
    expect(html).toMatch(/<code[^>]*>AT3\.405<\/code>/);
    expect(html).toMatch(/<code[^>]*>abc<\/code>/);
  });

  it('detail: breadcrumb ancestors and the parent link point at their handles', () => {
    const html = taskPage({
      task: detail({ id: 'abc', handle: 'AT3.405', parentTaskId: 'p1' }),
      ancestors: [{ id: 'r1', handle: 'AT3', title: 'Root' }, { id: 'p1', handle: 'AT3.4', title: 'Parent' }],
    });
    expect(html).toContain('href="/app/apps/app-1/tasks/AT3"');
    expect(html.match(/href="\/app\/apps\/app-1\/tasks\/AT3\.4"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain('tasks/p1');
    expect(html).not.toContain('tasks/r1');
  });

  // Greta LOCAL P2 on portal#1375: the handles must be SEEN, not only routed to.
  // Root AT91, parent AT92, current AT93; strip attributes so hrefs can't satisfy it.
  it('detail: each known ancestor and the Parent fact show their handle beside the title', () => {
    const html = taskPage({
      task: detail({ id: 'c', handle: 'AT93', title: 'Current', parentTaskId: 'p' }),
      ancestors: [{ id: 'r', handle: 'AT91', title: 'Root' }, { id: 'p', handle: 'AT92', title: 'Parent' }],
    });
    const nav = html.match(/<nav aria-label="Breadcrumb"[\s\S]*?<\/nav>/)![0];
    expect(nav).toMatch(CRUMB_CHIP('AT91'));
    expect(nav).toMatch(CRUMB_CHIP('AT92'));
    expect(nav).not.toMatch(/<code[^>]*data-crumb-chip[^>]*\saria-label/);
    const parentFact = html.slice(html.indexOf('>Parent</dt>'), html.indexOf('</dd>', html.indexOf('>Parent</dt>')));
    expect(parentFact).toMatch(HANDLE_CHIP('AT92'));
    // The sr-only prefix is announced but not SEEN: drop it before asserting
    // the visual order is the title then the handle.
    expect(parentFact.replace(/<span[^>]*sr-only[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]*>/g, ' ')).toMatch(/Parent\s+AT92/);
  });

  it('detail: an unread parent stays neutral, with no handle chip', () => {
    const html = taskPage({ task: detail({ id: 'c', handle: 'AT93', parentTaskId: 'p' }), ancestors: [], ancestorsTruncated: true });
    const parentFact = html.slice(html.indexOf('>Parent</dt>'), html.indexOf('</dd>', html.indexOf('>Parent</dt>')));
    expect(parentFact).toContain('Parent task');
    expect(parentFact).not.toContain('data-task-handle');
    expect(html).not.toContain('data-crumb-chip');
  });

  it('detail: the subtask tree links its rows by handle and shows their chips', () => {
    const child = detail({ id: 'c1', handle: 'AT3.405.1', parentTaskId: 'abc', title: 'Child' });
    const html = taskPage({ task: detail({ id: 'abc', handle: H }), tree: { kind: 'ok', value: { rows: [detail({ id: 'abc', handle: H }), child], capped: false } } });
    expect(html).toContain('href="/app/apps/app-1/tasks/AT3.405.1"');
    expect(html).toMatch(HANDLE_CHIP('AT3.405.1'));
  });

  it('AT0 is shown with its handle and title but offers no write control, with a plain explanation', () => {
    const html = taskPage({ task: detail({ id: 'z0', handle: 'AT0', title: 'No project', status: 'BACKLOG', assignee: null }), canWrite: true });
    expect(html).toContain('No project');
    expect(html).toMatch(HANDLE_CHIP('AT0'));
    expect(html).toContain('data-testid="project-zero-note"');
    expect(barButtons(html)).toEqual([]);
    expect(html).not.toMatch(/<form/);
  });

  // Celine QA P2 on portal#1375: AT0 must not borrow the support-session line.
  // Pinned both ways: AT0 never shows it, a real support session still does.
  it('AT0 never says "Viewing as … support session" to a normal viewer, writer or not', () => {
    for (const canWrite of [true, false]) {
      const html = taskPage({ task: detail({ id: 'z0', handle: 'AT0', title: 'No project', status: 'BACKLOG', assignee: null }), canWrite });
      expect(html).not.toContain('Viewing as');
      expect(html).not.toContain('task-actions-off');
      expect(html).toContain('data-testid="project-zero-note"');
    }
    const support = taskPage({ task: detail({ id: 'abc', handle: 'AT3' }), canWrite: false, impersonating: 'Mike' });
    expect(support).toContain('Viewing as Mike: changes are switched off in a support session.');
  });

  // portal#1414 (gate: Xanthos 6512531270): the server answers agentTaskTree(AT0) with
  // null by design (AT0 is not a tree root). That is neutral on AT0 only; any other
  // null (a race with deletion or revoked access) and any failed read keep the alert.
  const subtasks = (html: string) => html.slice(html.indexOf('id="subtasks"'), html.indexOf('</section>', html.indexOf('id="subtasks"')));
  const at0 = () => detail({ id: 'z0', handle: 'AT0', title: 'No project', status: 'BACKLOG', assignee: null });

  it('AT0: a null tree is a neutral note, not a failure', () => {
    const s = subtasks(taskPage({ task: at0(), tree: { kind: 'ok', value: null } }));
    expect(s).toContain('data-testid="project-zero-tree"');
    // Uma UX P2: say where AT0.<n> tasks are (the board), not that AT0 has none.
    expect(s).toContain('Tasks that belong to no project are listed on the');
    expect(s).toMatch(/<a href="\/app\/apps\/[^"]+\/tasks"[^>]*>Tasks page<\/a>, not under this one\./);
    // portal#1415 B: the link is marked by more than colour, at rest (not only on hover).
    const link = s.match(/<a href="\/app\/apps\/[^"]+\/tasks"[^>]*>/)![0];
    expect(link.split(/\s+/)).toContain('underline');
    expect(s).not.toContain('role="alert"');
    expect(s).not.toContain('Couldn’t load the subtasks.');
  });

  // portal#1415 A: one sentence is one message, so a translation can place the link anywhere.
  it('AT0 note: one i18n key with a {link} placeholder, not lead/link/tail', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./[taskId]/+page.svelte', import.meta.url), 'utf8');
    expect(src).not.toMatch(/app\.tasks\.tree\.project-zero\.(lead|tail)/);
    expect(src).toContain("'app.tasks.tree.project-zero'");
    expect(src).toContain('{link}');
  });

  it('a null tree on any other task, and a failed read on any task, keep the alert', () => {
    for (const [task, tree] of [
      [detail({ id: 'abc', handle: 'AT3' }), { kind: 'ok', value: null }],
      [detail({ id: 'abc', handle: 'AT3' }), { kind: 'failed' }],
      [at0(), { kind: 'failed' }],
    ] as const) {
      const s = subtasks(taskPage({ task, tree }));
      expect(s).toContain('role="alert"');
      expect(s).toContain('Couldn’t load the subtasks.');
      expect(s).not.toContain('project-zero-tree');
    }
  });

  it('a task that is not AT0 keeps its actions for a writer', () => {
    const html = taskPage({ task: detail({ id: 'abc', handle: 'AT3', status: 'BACKLOG', assignee: null }), canWrite: true });
    expect(html).not.toContain('project-zero-note');
    expect(barButtons(html).length).toBeGreaterThan(0);
  });
});

describe('task page: Review section (portal#1697)', () => {
  const H = 'c'.repeat(40);
  const review = { kind: 'ok', value: { readiness: { ready: true, head: H, slots: [] }, seat: null } };

  it('a task whose review has not been read shows no Review section, only its (still empty) loading region', () => {
    const html = taskPage();
    expect(html).not.toContain('task-review-heading');
    // portal#2388: the label region is server-rendered EMPTY and takes 'Loading review…' after the first paint
    // in the browser (LiveRegion deferFirst; pinned in first-read-announcement-2388.client.test.ts), so the
    // markup holds the region and no text.
    expect(html).not.toContain('Loading review…');
    // ...and the region itself IS in the markup: a regression that stops rendering it must fail here too (#2641 blind P2).
    expect(html).toMatch(/<div[^>]*data-testid="lazy-section-region-review"[^>]*role="status"[^>]*>(<!--[^>]*-->|\s)*<\/div>/);
  });
});

// portal#3133: with no JavaScript the server render IS the form. A picker rendered as "Anyone"
// under a filtered URL drops the filter on the next Search. No effect runs here, by design.
describe('owner and assignee pickers on the server render (portal#3133)', () => {
  const candidates = {
    workers: [{ id: 'w1', name: 'Dara', role: null, urn: null }, { id: 'w2', name: 'Iris', role: null, urn: null }],
    people: [{ id: 'p1', handle: 'ada', name: 'Ada' }, { id: 'p2', handle: 'bo', name: 'Bo' }],
    peopleWithheld: false, peopleFailed: false,
  };
  /** What a browser with no script would submit for the picker: its option marked selected. */
  function submitted(html: string, name: 'owner' | 'assignee') {
    const select = html.match(new RegExp(`<select[^>]*id="task-board-${name}"[\\s\\S]*?</select>`))![0];
    const selected = [...select.matchAll(/<option[^>]*>/g)].map((m) => m[0]).filter((o) => /\sselected[=\s>]/.test(o));
    expect(selected, `one selected ${name} option`).toHaveLength(1);
    return selected[0].match(/value="([^"]*)"/)![1];
  }
  const typed = (html: string, name: 'owner' | 'assignee') =>
    html.match(new RegExp(`<input[^>]*name="${name}Other"[^>]*>`))?.[0].match(/value="([^"]*)"/)?.[1];

  it.each([
    ['listed workers', 'worker:w1', 'worker:w2'],
    ['unlisted workers', 'worker:gone1', 'worker:gone2'],
    ['listed people', 'user:p1', 'user:p2'],
  ])('selects the URL’s party for %s', (_case, owner, assignee) => {
    const html = board({ owner, assignee, candidates });
    expect(submitted(html, 'owner')).toBe(owner);
    expect(submitted(html, 'assignee')).toBe(assignee);
  });

  it('keeps a person outside the list as "Someone else…" with the reference typed', () => {
    const html = board({ owner: 'user:zed', assignee: 'user:kim', candidates });
    expect(submitted(html, 'owner')).toBe('other');
    expect(submitted(html, 'assignee')).toBe('other');
    expect(typed(html, 'owner')).toBe('zed');
    expect(typed(html, 'assignee')).toBe('kim');
  });

  it('leaves "Anyone" selected with no party', () => {
    const html = board({ candidates });
    expect(submitted(html, 'owner')).toBe('');
    expect(submitted(html, 'assignee')).toBe('');
  });
});
