import { t } from '$lib/i18n/t';
import { readTaskPriority } from './planning';
import { readReferences, referenceInput, sameReferences } from './references';
import { changedEndConditions } from './end-conditions';
import { readBaseRequirements, requirementsOverride, sameList, str, tagList } from './form-bases';

/**
 * portal#2161 (hadron-server#3244, hrn:node:hadronmemory.com:specs:cor:agt:050:02 "What a clone
 * does"): what the Clone form sends. `cloneAgentTask` copies the source's title, description,
 * source, tags, requirements, references, close-session-when-done, end conditions, priority, properties and
 * parent — an omitted input field keeps the source's value, a NAMED one (empty included)
 * overrides it. So the form works exactly like the Edit details form (portal#1357): every copied
 * field posts beside its BASE, the value the form pre-filled, and goes into the input only when
 * its base was posted AND the reader changed it. Merely opening and saving sends `{}`, and a
 * field the person EMPTIES is sent empty (`""`, `[]`, `null`) — never dropped as "unchanged",
 * which would silently copy the source's value back. The base-diff grammar itself is shared with
 * edit.ts through form-bases.ts.
 *
 * The parent posts one vocabulary, `cloneParent` beside `cloneParentBase`: `project` (a root
 * source; the server clones it as a project), `none` (a root under AT0 — also the truthful
 * pre-fill when the source's parent has ended or is AT0, since the server puts the clone under
 * AT0 then), or `parent:<id>`. Choosing `project` over a non-project base sends `project: true` (portal#2606); the
 * marker is never sent as `isProject`, and never as false: a clone of a top-level task stays marked,
 * and a clone given a parent drops it on the server's own rule. Only a CHANGE names a parent: `parentTaskRef: <id>` for a kept or
 * newly picked one, `parentTaskRef: null` for "No project".
 *
 * Not read here — not copied and not base-diffed: owner, assignee, status, startBy (the action
 * adds them as on a plain create), blockers and handle (not in the clone input at all).
 */
export type TaskClonePatch =
  | { input: Record<string, unknown> }
  | { invalid: { field: string; message: string } };

export function taskClonePatch(fd: FormData): TaskClonePatch {
  const input: Record<string, unknown> = {};

  if (fd.has('titleBase')) {
    const title = str(fd, 'title');
    if (!title) {
      return { invalid: { field: 'title', message: t('app.tasks.write.title-required', 'Give the task a title.') } };
    }
    if (title !== str(fd, 'titleBase')) input.title = title;
  }

  // Unlike the edit (whose null clears), the clone clears with the empty string the issue pins.
  if (fd.has('descriptionBase')) {
    const description = str(fd, 'description');
    if (description !== str(fd, 'descriptionBase')) input.description = description;
  }

  if (fd.has('sourceBase')) {
    const source = str(fd, 'source');
    if (source !== str(fd, 'sourceBase')) input.source = source;
  }

  if (fd.has('tagsBase')) {
    const tags = tagList(String(fd.get('tags') ?? ''));
    if (!sameList(tags, tagList(String(fd.get('tagsBase') ?? '')))) input.tags = tags;
  }

  if (fd.has('closeSessionWhenDoneBase')) {
    const was = fd.get('closeSessionWhenDoneBase');
    const now = fd.get('closeSessionWhenDone') === 'on';
    if ((was === 'true' || was === 'false') && now !== (was === 'true')) input.closeSessionWhenDone = now;
  }

  // portal#2944 (hadron-server#5910): the finish-by-children switch, sent only when the reader changed it.
  if (fd.has('finishWithChildBase')) {
    const was = fd.get('finishWithChildBase');
    const now = fd.get('finishWithChild') === 'on';
    if ((was === 'true' || was === 'false') && now !== (was === 'true')) input.finishWithChild = now;
  }

  // portal#2964 (hadron-server#5971): the end conditions, sent only when the reader changed them.
  const endConditions = changedEndConditions(fd);
  if (endConditions) input.endConditions = endConditions;

  if (fd.has('referencesBase')) {
    const was = readReferences(fd.get('referencesBase'));
    const now = readReferences(fd.get('references'));
    if (!was || !now) {
      return { invalid: { field: 'references', message: t('app.tasks.edit.references-unreadable', 'The references couldn’t be read. Reload the page and try again.') } };
    }
    if (!sameReferences(now, was)) input.references = now.map(referenceInput);
  }

  if (fd.has('cloneParentBase')) {
    const now = str(fd, 'cloneParent');
    if (now !== str(fd, 'cloneParentBase')) {
      if (now === 'none') input.parentTaskRef = null;
      else if (now.startsWith('parent:')) input.parentTaskRef = now.slice('parent:'.length);
      else if (now === 'project') input.project = true; // portal#2606: a top-level clone carries the marker
      // 'project' unchanged, or anything else a crafted post sends: no parent is named, and the
      // server applies its own copy rule.
    }
  }

  // 'copied' names nothing: a copied priority the caller may not set is silently left out, so the
  // form never promises one. A named priority is judged by the server as on a create.
  const priorityChoice = str(fd, 'priority');
  if (priorityChoice && priorityChoice !== 'copied') {
    const priority = readTaskPriority(priorityChoice);
    if (typeof priority === 'object') return { invalid: priority };
    if (priority !== undefined) input.priority = priority;
  }

  // Requirements are copied, so they diff against their base like every copied field — except
  // where the form HIDES the controls and the copy stands as it is: a backlog start, or a named
  // assignee (a task with an assignee has no matcher requirements). Hidden controls post nothing,
  // and reading them as "emptied" would send requirements: null, silently clearing the copy.
  const base = readBaseRequirements(fd.get('requirementsBase'));
  if (base && str(fd, 'start') !== 'backlog' && str(fd, 'assignee') === 'nobody') {
    const override = requirementsOverride(fd, base);
    if (override !== undefined) input.requirements = override;
  }

  return { input };
}
