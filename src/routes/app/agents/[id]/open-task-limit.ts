import { t } from '$lib/i18n/t';

/**
 * portal#2925 (hadron-server#5769, hrn:node:hadronmemory.com:specs:cor:agt:060:05): `Agent.openTaskLimit` is a whole number from 1 to 100. The control and
 * the action share this, so the reason a value is refused reads the same before and after the server. The server's own
 * check stays the authority (BAD_USER_INPUT); this only keeps an obviously wrong value off the wire.
 */
export const OPEN_TASK_LIMIT_MIN = 1;
export const OPEN_TASK_LIMIT_MAX = 100;

export type OpenTaskLimitParse = { ok: true; value: number } | { ok: false; reason: string };

export function parseOpenTaskLimit(raw: unknown): OpenTaskLimitParse {
  const text = typeof raw === 'string' ? raw.trim() : '';
  // ASCII digits only: no sign, fraction, exponent, separator or full-width digit.
  if (/^[0-9]{1,6}$/.test(text)) {
    const value = Number(text);
    if (value >= OPEN_TASK_LIMIT_MIN && value <= OPEN_TASK_LIMIT_MAX) return { ok: true, value };
  }
  return { ok: false, reason: t('agent.open-task-limit.error.invalid', 'Enter a whole number from 1 to 100.') };
}
