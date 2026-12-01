import { t } from '$lib/i18n/t';

/**
 * portal#1701 — the plain words for a refused schedule write. The portal adds no gate of its own: the server decides
 * (create needs an org admin; edit and resume need an org admin, and the stored run-as user too when the schedule has
 * one, which a CLI-made schedule does and a portal-made one does not; any org admin
 * may pause). These say who to ask, and nothing of how the server decided.
 */
export type ScheduleOp = 'create' | 'edit' | 'pause' | 'resume';
/**
 * `agent-required` is RUN_AGENT_REQUIRED and `no-agent-installed` is BOOT_PROMPT_NOT_SET (hadron-server#3911,
 * hrn:node:hadronmemory.com:specs:cor:agt:040:10): a schedule names its Agent like a manual run does, and the server says when it cannot.
 */
export type ScheduleRefusal = 'forbidden' | 'not-found' | 'invalid' | 'agent-required' | 'no-agent-installed';

export function refusalText(op: ScheduleOp, reason: ScheduleRefusal, creatorOnly = false): string {
  if (reason === 'not-found') return t('app.automations.refusal.not-found', 'That schedule is not there any more. It may have been removed.');
  if (reason === 'no-agent-installed') return t('app.automations.refusal.no-agent-installed', 'No Agent is installed in this App, so there is nothing to run a schedule. Install an Agent in the App, then try again.');
  if (reason === 'agent-required') {
    if (op === 'resume') return t('app.automations.refusal.agent-required-resume', 'This schedule has no Agent, and the App has several. Change it, choose an Agent, then start it again.');
    return t('app.automations.refusal.agent-required', 'This App has several Agents. Choose an Agent to run this schedule, then try again.');
  }
  if (reason === 'invalid') return t('app.automations.refusal.invalid', 'That could not be saved. Check what runs and when, then try again.');
  switch (op) {
    case 'create':
      return t('app.automations.refusal.create', 'Only an organization admin can create a schedule. Ask one of your organization\'s admins.');
    case 'edit':
      if (!creatorOnly) return t('app.automations.refusal.edit-admin', 'Only an organization admin can change a schedule. Ask one of your organization\'s admins.');
      return t('app.automations.refusal.edit', 'Only the organization admin who created this schedule can change it. Ask them, or pause it: any organization admin can.');
    case 'resume':
      if (!creatorOnly) return t('app.automations.refusal.resume-admin', 'Only an organization admin can start a schedule again. Ask one of your organization\'s admins.');
      return t('app.automations.refusal.resume', 'Only the organization admin who created this schedule can start it again. Ask them.');
    case 'pause':
      return t('app.automations.refusal.pause', 'Only an organization admin can pause a schedule. Ask one of your organization\'s admins.');
  }
}
