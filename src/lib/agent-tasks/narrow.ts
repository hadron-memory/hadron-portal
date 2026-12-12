import type { BoardFilter } from './status';

/**
 * portal#1427 — what the board narrows by besides its status bucket and text:
 * Overdue and tags. Both AND with the bucket and the search, and both live in
 * the URL.
 *
 * Overdue is the server's definition (hadron-server#4220, implementing #2654:
 * a pending, not-started task past its start-by, or a pending-or-started task
 * past its finish-by and not ended; backlog never — all on the database clock);
 * the portal never recomputes it from `startBy` to filter. Tags mean ALL of the
 * listed tags, because every other control on the board narrows and a second
 * tag should too.
 */
export type BoardNarrow = {
  overdue: boolean;
  tags: string[];
  unresolved: boolean;
  /**
   * portal#3092: a party the owner or assignee must be, as the picker spells it: `worker:<id>` or
   * `user:<id or handle>`. Absent when unset (a worker or a person, never both kinds at once).
   */
  owner?: string;
  assignee?: string;
};

export const NO_NARROW: BoardNarrow = { overdue: false, tags: [], unresolved: false };

/**
 * portal#1643 (hadron-server#2663): "unresolved findings" narrows to FINISHED tasks with at least one
 * finding no one has disposed of yet, in the existing App read scope and before paging. Only the
 * Ended and All buckets can hold a finished task, so the others could only ever show an empty board.
 */
export function unresolvedApplies(filter: BoardFilter): boolean {
  return filter === 'ended' || filter === 'all';
}

/** Overdue excludes ended and backlog tasks, so those buckets could only ever show an empty board. */
export function overdueApplies(filter: BoardFilter): boolean {
  return filter === 'active' || filter === 'queued' || filter === 'all';
}

/** The longest party reference the filter sends; the server's own bound is the authority. */
const PARTY_REF_MAX = 200;

/**
 * portal#3092: one party filter from a URL, in the spelling the picker's native form sends. The list
 * choice arrives as `worker:<id>` / `user:<id>`; "Someone else…" arrives as `other` with a typed
 * handle in `<name>Other`, and is a person (every worker of the App is in the list). Anything that
 * names no party is unset, never an error.
 */
export function parsePartyParam(params: URLSearchParams, name: 'owner' | 'assignee'): string | undefined {
  const choice = (params.get(name) ?? '').trim();
  if (choice === 'other') {
    const ref = (params.get(`${name}Other`) ?? '').trim().replace(/^@/, '');
    return ref && ref.length <= PARTY_REF_MAX ? `user:${ref}` : undefined;
  }
  const m = /^(worker|user):(.+)$/.exec(choice);
  return m && m[2].length <= PARTY_REF_MAX ? choice : undefined;
}

/** A party filter as the server's AgentTaskPartyInput. */
export function partyInput(choice: string): { worker: string } | { user: string } {
  return choice.startsWith('worker:') ? { worker: choice.slice(7) } : { user: choice.slice(5) };
}

/** A comma-separated list: trimmed, blanks and repeats dropped, order kept. */
export function parseTags(raw: string | null): string[] {
  return [...new Set((raw ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
}

/**
 * The narrowing a URL asks for, read defensively like `parseBoardFilter`:
 * Overdue is on only for the exact value `1`. In a bucket where it cannot
 * match it is dropped, and `overdueDropped` lets the page say so.
 */
export function parseNarrow(params: URLSearchParams, filter: BoardFilter): { narrow: BoardNarrow; overdueDropped: boolean; unresolvedDropped: boolean } {
  const asked = params.get('overdue') === '1';
  const overdue = asked && overdueApplies(filter);
  const askedUnresolved = params.get('unresolved') === '1';
  const unresolved = askedUnresolved && unresolvedApplies(filter);
  const owner = parsePartyParam(params, 'owner');
  const assignee = parsePartyParam(params, 'assignee');
  return {
    narrow: { overdue, tags: parseTags(params.get('tags')), unresolved, ...(owner ? { owner } : {}), ...(assignee ? { assignee } : {}) },
    overdueDropped: asked && !overdue,
    unresolvedDropped: askedUnresolved && !unresolved,
  };
}

/** The server arguments: only what is set, and `overdue` only ever as `true`. */
export function narrowArgs(n: BoardNarrow): {
  overdue?: true; tagsAll?: string[]; unresolvedFindings?: true; rootsOnly?: false;
  owner?: { worker: string } | { user: string }; assignee?: { worker: string } | { user: string };
} {
  return {
    ...(n.owner ? { owner: partyInput(n.owner) } : {}),
    ...(n.assignee ? { assignee: partyInput(n.assignee) } : {}),
    ...(n.overdue ? { overdue: true as const } : {}),
    ...(n.tags.length ? { tagsAll: n.tags } : {}),
    // A finished subtask carries findings too, and the board reads roots only: list them across the tree.
    ...(n.unresolved ? { unresolvedFindings: true as const, rootsOnly: false as const } : {}),
  };
}
