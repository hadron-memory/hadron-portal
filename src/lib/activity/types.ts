import type { AgentTeamEvent } from '$lib/agent-tasks/types';

export const ACTIVITY_KINDS = ['all', 'tasks', 'alarms', 'availability', 'assignment', 'hosts', 'questions', 'app'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type ActivityEvent = AgentTeamEvent & { urn: string | null; taskId: string | null; taskHandle: string | null };

export type ActivityView =
  | { kind: 'ok'; events: ActivityEvent[]; filter: ActivityKind; selectedId: string | null; older: string | null; newer: string | null; paged: boolean }
  /** Missing, malformed and unreadable are one state (hrn:node:hadronmemory.com:specs:cor:api:180:01). */
  | { kind: 'event-not-found' }
  | { kind: 'hidden' }
  | { kind: 'failed' };

/** The one wording for an event link that opens nothing. */
export const EVENT_NOT_FOUND = 'Event not found, or you don’t have access.';
