import { t } from '$lib/i18n/t';
import { sameSet, str, tagList } from './form-bases';
import type { TaskEndCondition } from './types';

/** The server's closed enum, in its declaration order: the order the forms offer and send. */
export const END_CONDITIONS: readonly TaskEndCondition[] = ['PR_FROZEN', 'SEATS_STARTED'];

/**
 * portal#2962: a known condition shows its plain wording, never the enum name. A value this build does not know (a
 * server ahead of it) shows raw with no help line, so no condition is hidden. A new member of `TaskEndCondition`
 * fails the exhaustiveness check here at compile time.
 */
export const endConditionLabel = (c: TaskEndCondition): string => {
  switch (c) {
    case 'PR_FROZEN': return t('app.tasks.end-condition.pr-frozen', 'PR head frozen');
    case 'SEATS_STARTED': return t('app.tasks.end-condition.seats-started', 'Review seats started');
    default: return String(c satisfies never);
  }
};

export const endConditionHelp = (c: TaskEndCondition): string => {
  switch (c) {
    case 'PR_FROZEN': return t('app.tasks.end-condition.pr-frozen-help', 'The task’s PR has a frozen head.');
    case 'SEATS_STARTED':
      return t('app.tasks.end-condition.seats-started-help', 'The task’s PR has a frozen head and a review schedule, and every scheduled review seat has a current task started or finished at the latest frozen head.');
    default: { c satisfies never; return ''; }
  }
};

/**
 * portal#2964: what an edit or clone form's boxes changed, or undefined when they changed nothing or the form posted
 * no base. A change is the whole new list (`[]` when all are unticked). Order is not a change.
 */
export function changedEndConditions(fd: FormData): string[] | undefined {
  if (!fd.has('endConditionsBase')) return undefined;
  const was = tagList(str(fd, 'endConditionsBase'));
  const now = postedEndConditions(fd);
  return sameSet(now, was) ? undefined : now;
}

/** The ticked boxes. The server owns the enum and refuses a value it doesn't know. */
export function postedEndConditions(fd: FormData): string[] {
  return [...new Set(fd.getAll('endConditions').map((v) => String(v).trim()).filter(Boolean))];
}
