/**
 * #1262 — clone an Agent into an organization the caller administers.
 *
 * Path: /app/agents/[id]/clone. The source is read through the same
 * owner-accessible `agent(ref:)` the detail page uses, so an unreadable source
 * is a plain 404. The target list is a hint (OWNER/ADMIN orgs from the layout's
 * membership list); the server's own ADMIN gate is authoritative on submit.
 */
import { runWithGrantReport } from '$lib/server/door-grant-report';
import { cloneAgentDoor } from '$lib/server/door-mutations';
import { mustReadBeforeLeaving, type DoorGrantOutcome } from '$lib/grants/door-report';
import { error, fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { t } from '$lib/i18n/t';
import { zod4 } from 'sveltekit-superforms/adapters';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode, gqlErrorBody } from '$lib/server/gqlError';
import { AGENT_PUBLIC_QUERY } from '$lib/server/queries';
import { eligibleCloneTargets } from '$lib/agents/clone';
import { cloneRefusal } from '$lib/server/clone-refusal';
import type { Agent, Organization } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { cloneAgentSchema } from './schema';

const adapter = zod4(cloneAgentSchema);

export const load: PageServerLoad = async ({ params, locals, parent }) => {
  const client = gqlClient(locals.token);
  const [{ agent }, layout] = await Promise.all([
    client
      .request<{ agent: Pick<Agent, 'id' | 'urn' | 'name' | 'description' | 'organizationId' | 'visibility'> | null }>(AGENT_PUBLIC_QUERY, { ref: params.id })
      .catch((err: unknown) => {
        // Only typed not-found/forbidden refusals read as "no such Agent";
        // anything else (transport, internal) stays a distinguishable 500.
        const code = extractGqlErrorCode(err);
        if (code && ['NOT_FOUND', 'AGENT_NOT_FOUND', 'FORBIDDEN', 'PERMISSION_DENIED'].includes(code)) return { agent: null };
        throw error(500, gqlErrorBody(err, 'Failed to load agent'));
      }),
    parent() as Promise<{ user?: { id: string } | null; navOrgs?: Organization[] }>,
  ]);
  if (!agent) throw error(404, 'Agent not found or no longer available');
  const targets = eligibleCloneTargets(layout.navOrgs ?? [], layout.user?.id).map((o) => ({ id: o.id, urn: o.urn, name: o.name }));
  return {
    agent,
    targets,
    form: await superValidate({ target: targets.length === 1 ? targets[0].id : '', name: '', slug: '' }, adapter, { errors: false }),
  };
};

export const actions: Actions = {
  default: async ({ request, params, locals }) => {
    const form = await superValidate(await request.formData(), adapter);
    if (!form.valid) return fail(400, { form });
    const { target, name, slug } = form.data;
    let cloned: { entity: { id: string }; grantOutcome: DoorGrantOutcome };
    try {
      cloned = await runWithGrantReport<{ id: string }>(gqlClient(locals.token), cloneAgentDoor(), {
        source: params.id,
        target,
        ...(name ? { name } : {}),
        ...(slug ? { slug } : {}),
      });
    } catch (err) {
      const r = cloneRefusal(err);
      if (r.field) {
        form.errors = { ...form.errors, [r.field]: [r.text] };
      } else {
        form.message = r.action ? { type: 'error', text: r.text, action: r.action } : { type: 'error', text: r.text };
      }
      form.valid = false;
      return fail(r.status, { form, blockers: r.blockers ?? [] });
    }
    const createdHref = `/app/agents/${encodeURIComponent(cloned.entity.id)}`;
    // portal#2979: the report is the only copy, so a report with something in it is read before leaving.
    if (mustReadBeforeLeaving(cloned.grantOutcome)) {
      return message(form, { type: 'success', text: t('agent.clone.created', 'Agent cloned.'), grantOutcome: cloned.grantOutcome, createdHref });
    }
    redirect(303, createdHref);
  },
};
