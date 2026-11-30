/**
 * portal#2751: the copy for a form POST that failed before any ActionResult came back
 * (`hrn:node:hadronmemory.com:hadron-portal:review:user-strings-through-t-helper`).
 *
 * The outcome of such a POST is UNKNOWN: the request may have reached the server and done its work. So the copy
 * says what we could not confirm, never that it failed, and a create points the person at where the result would
 * show before they submit again (a second create can make a duplicate, or a derived slug can iterate to `-2`).
 */
import { t } from './t';

export const postFailureStrings = {
  /** A create: the person checks before submitting again. `checkIn` names where the new thing would appear. */
  create: (what: string, checkIn: string): string =>
    t('form.post-failure.create', "We couldn't confirm that {what} was created. Check {checkIn} before you try again, or it may be created twice.", { what, checkIn }),
  /** A change that is safe to repeat; `what` is the whole clause, such as "the memory was detached". */
  change: (what: string): string =>
    t('form.post-failure.change', "We couldn't confirm that {what}. You can try again.", { what }),
  /** A send (an invitation, a message) that nobody can look up afterwards: no retry invitation, a duplicate warning. */
  send: (what: string): string =>
    t('form.post-failure.send', "We couldn't confirm that {what}. Sending it again may deliver it twice.", { what }),
};
