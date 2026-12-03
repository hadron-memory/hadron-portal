import { redirect, fail, isRedirect, error } from '@sveltejs/kit';
import { ROLE_CHATBOT_CONVERSATION, ROLE_CHATBOT_PROMPT, ROLE_CHATBOT_STAGE } from '$lib/definition-nodes';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode, gqlErrorTextForBranching, takenMemoryUrnText, extractGqlError } from '$lib/server/gqlError';
import { requireNonConsumer } from '$lib/server/guards';
import {
  CREATE_MEMORY_MUTATION,
  CREATE_AGENT_MUTATION,
  DELETE_MEMORY_MUTATION,
  ADD_MEMORY_TO_AGENT_MUTATION,
  ORG_CHROME_QUERY,
} from '$lib/server/queries';
import type { Organization, Memory } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { createChatbotSchema } from './schema';
import { t } from '$lib/i18n/t';
import { limitMessage, limitRefusal } from '$lib/server/limit-refusal';

// Best effort: delete what the failed submit created, newest first. A delete
// the server refuses is reported by slug, never swallowed.
async function rollBackMemories(
  client: ReturnType<typeof gqlClient>,
  created: { id: string; slug: string }[],
): Promise<string[]> {
  const left: string[] = [];
  for (const m of [...created].reverse()) {
    try {
      await client.request(DELETE_MEMORY_MUTATION, { ref: m.id });
    } catch {
      left.push(m.slug);
    }
  }
  return left;
}

const createChatbotFormAdapter = zod4(createChatbotSchema);

export const load: PageServerLoad = async ({ params, locals, parent }) => {
  await requireNonConsumer(parent);
  const data = await gqlClient(locals.token).request<{ organization: Organization | null }>(
    ORG_CHROME_QUERY, { ref: params.id },
  ).catch(() => { throw error(404, 'Organization not found'); });
  if (!data.organization) throw error(404, 'Organization not found');
  const form = await superValidate({}, createChatbotFormAdapter, { errors: false });
  return { org: data.organization, form };
};

export const actions: Actions = {
  default: async ({ request, params, locals }) => {
    const form = await superValidate(await request.formData(), createChatbotFormAdapter);
    if (!form.valid) return fail(400, { form });

    const client = gqlClient(locals.token);

    const agentName = form.data.agentName;
    const agentSlug = form.data.agentSlug;
    const agentDescription = form.data.agentDescription || null;

    // Spec 035: the form's visibility drives the AGENT (AgentVisibility:
    // PUBLIC | ORGANIZATION | PERSONAL). The memories it creates take
    // MemoryVisibility (no PERSONAL), so map PERSONAL -> ORGANIZATION for the
    // createMemory calls. (The system memory's visibility is moot — createAgent
    // nulls it when it promotes the memory to class='system'.)
    const visibility = form.data.visibility;
    const memoryVisibility = visibility === 'PERSONAL' ? 'ORGANIZATION' : visibility;

    const includeKnowledge = form.data.includeKnowledge;
    const knowledgeMemoryName = form.data.knowledgeMemoryName;
    const knowledgeMemorySlug = form.data.knowledgeMemorySlug;
    const systemMemorySlug = form.data.systemMemorySlug;

    // #2661: the memories this submit has created so far, so a refused later
    // step can take them back (or name them when it cannot). Once the agent
    // exists the memories belong to it, and nothing is rolled back.
    const created: { id: string; slug: string }[] = [];
    let createdAgentId: string | null = null;
    try {
      const systemDisplayName = `${agentName} System`;

      // 1. Create the system memory (conversation designs, prompts). It is
      // created as a regular (knowledge) memory here; createAgent below
      // promotes it to class='system' when it's attached as systemMemoryId
      // (spec 035 — the system memory is identified by `class`, not the dropped
      // `type` column, and its visibility is nulled on promotion). Once
      // promoted it gets filtered out of the main memory list and can't be
      // deleted directly.
      // Always create it ORGANIZATION (the most restrictive non-null knowledge
      // visibility), NOT the agent's visibility: a PUBLIC agent would otherwise
      // briefly expose its prompts/design in a PUBLIC memory, and leave a PUBLIC
      // orphan if createAgent fails before the promotion nulls it. The value is
      // moot post-promotion, so the safe floor costs nothing.
      const systemResult = await client.request<{ createMemory: Memory }>(CREATE_MEMORY_MUTATION, {
        orgRef: params.id,
        slug: systemMemorySlug,
        name: systemDisplayName,
        shortDescription: systemDisplayName,
        visibility: 'ORGANIZATION',
      });
      const systemMemoryId = systemResult.createMemory.id;
      created.push({ id: systemMemoryId, slug: systemMemorySlug });

      // 2. Optionally create the knowledge memory (read-only domain content)
      let knowledgeMemoryId: string | null = null;
      if (includeKnowledge) {
        const knowledgeResult = await client.request<{ createMemory: Memory }>(CREATE_MEMORY_MUTATION, {
          orgRef: params.id,
          slug: knowledgeMemorySlug,
          name: knowledgeMemoryName,
          shortDescription: knowledgeMemoryName,
          visibility: memoryVisibility,
        });
        knowledgeMemoryId = knowledgeResult.createMemory.id;
        created.push({ id: knowledgeMemoryId, slug: knowledgeMemorySlug });
      }

      // 3. Create the agent
      const agentResult = await client.request<{ createAgent: { id: string } }>(CREATE_AGENT_MUTATION, {
        orgRef: params.id,
        // #2647: the typed slug (when set) goes as `slug`; `name` is the display name.
        ...(agentSlug ? { slug: agentSlug } : {}),
        name: agentName,
        description: agentDescription,
        systemMemoryRef: systemMemoryId,
        visibility,
      });
      const agentId = agentResult.createAgent.id;
      createdAgentId = agentId;

      // 4. Add the knowledge memory to the agent if included.
      // Note: the system memory is NOT added as a memory item — it is
      // linked exclusively via Agent.systemMemoryId (set on createAgent).
      // Per-user memories are created on-demand by startChat.
      // #948: `read`, as the wizard tells the user ("Read-only"). A chatbot
      // answers FROM its knowledge; per-user facts go to the user memory and
      // designs to the system memory, so nothing here needs to write it.
      if (knowledgeMemoryId) {
        await client.request(ADD_MEMORY_TO_AGENT_MUTATION, {
          agentRef: agentId, memoryRef: knowledgeMemoryId, role: 'read',
        });
      }

      // 6. Create initial conversation scaffold in system memory.
      // hadron-server#460: createNode is create-only and refuses a live loc with
      // NodeLocConflictError. The system memory is fresh, but createAgent seeds the
      // `conversations` and `prompts` parents (hadron-server#3833, #5390), so those
      // two may already exist. #2754: a present skeleton parent is skipped, never
      // updated (an update could retype it or give it a role, hrn:node:hadronmemory.com:specs:cor:dmo:020:04). A
      // server that seeds nothing still gets them created. Any other conflict refuses.
      const CREATE_NODE = /* GraphQL */ `mutation C($input: CreateNodeInput!) { createNode(input: $input) { id } }`;
      const SKELETON_PARENTS = new Set(['conversations', 'prompts']);
      const CREATE = async (query: string, vars: { input: { loc: string } & Record<string, unknown> }) => {
        try {
          return await client.request(query, vars);
        } catch (e) {
          if (SKELETON_PARENTS.has(vars.input.loc) && extractGqlErrorCode(e) === 'NodeLocConflictError') return null;
          throw e;
        }
      };

      // conversations parent
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'conversations', name: 'conversations', nodeType: 'system',
        description: 'Conversation designs',
      }});

      // setup conversation
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'conversations:setup', role: ROLE_CHATBOT_CONVERSATION, name: 'setup', nodeType: 'system',
        description: 'First-time user setup',
        data: { isSetup: true, stageOrder: ['onboard'] },
      }});

      // onboard stage
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'conversations:setup:onboard', role: ROLE_CHATBOT_STAGE, name: 'onboard', nodeType: 'system',
        description: 'Onboarding stage',
        data: {
          promptRef: 'prompts:setup:onboard',
          extractionSpec: [
            { field: 'memory.name', description: "The user's name", shape: 'string' },
          ],
        },
      }});

      // prompts parent
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts', name: 'prompts', nodeType: 'system',
        description: 'Prompt templates',
      }});

      // setup prompts
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:setup', name: 'setup', nodeType: 'system',
      }});

      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:setup:onboard', role: ROLE_CHATBOT_PROMPT, name: 'onboard', nodeType: 'system',
        content: `You are ${agentName}.\n\nWelcome the user and learn about them.\nAsk for their name to get started.\n\nRespond using the 'respond' tool.`,
      }});

      // partials
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:partials', name: 'partials', nodeType: 'system',
        description: 'Shared prompt fragments',
      }});

      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:partials:metadata-spec', role: ROLE_CHATBOT_PROMPT, name: 'metadata-spec', nodeType: 'system',
        content: "Always respond using the 'respond' tool. Include:\n- message: your response to the user\n- data: any new information you learned\n- next_stage: null to stay, or the next stage name to transition\n- onTrack: true if the conversation is still on track, false if the user's question doesn't fit this stage",
      }});

      // fallback conversation — used when routing can't match any conversation
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'conversations:fallback', role: ROLE_CHATBOT_CONVERSATION, name: 'fallback', nodeType: 'system',
        description: 'Fallback when no conversation matches the user\'s request',
        data: {
          isFallback: true,
          stageOrder: ['no-match'],
          goalDescriptions: ['The user is asking about something this agent cannot help with'],
        },
      }});
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'conversations:fallback:no-match', role: ROLE_CHATBOT_STAGE, name: 'no-match', nodeType: 'system',
        data: { promptRef: 'prompts:fallback:no-match' },
      }});
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:fallback', name: 'fallback', nodeType: 'system',
      }});
      await CREATE(CREATE_NODE, { input: {
        memoryRef: systemMemoryId, loc: 'prompts:fallback:no-match', role: ROLE_CHATBOT_PROMPT, name: 'no-match', nodeType: 'system',
        content: `You are ${agentName}. The user asked about something outside your current capabilities.\n\nApologize honestly and briefly explain what you can help with. If appropriate, suggest they try rephrasing their question or offer to connect them with a person who can help.\n\nRespond using the 'respond' tool. Set onTrack to true.`,
      }});

      // Redirect to the agent detail page
      redirect(303, `/app/agents/${agentId}`);
    } catch (e: unknown) {
      if (isRedirect(e)) throw e;
      // The agent exists, so the user can see it: say so, and where it is,
      // rather than showing a bare refusal that reads as "nothing happened".
      if (createdAgentId) {
        // A limit refusal keeps its own wording, status and link (as before
        // the agent existed); the partial-creation note wraps either reason.
        const limit = limitRefusal(e);
        const base = limit
          ? limitMessage(limit)
          : { type: 'error' as const, text: extractGqlError(e, 'Failed to finish setting up the chatbot', []) };
        return message(form, {
          ...base,
          text: t(
            'create-chatbot.partial',
            '{name} was created, but setting it up did not finish. {reason} Open it at /app/agents/{id} to continue.',
            { name: agentName, reason: base.text, id: createdAgentId },
          ),
        }, { status: limit?.status ?? 500 });
      }
      const leftBehind = await rollBackMemories(client, created);
      const limit = limitRefusal(e);
      if (limit) return message(form, limitMessage(limit), { status: limit.status });
      const msg = extractGqlError(e, 'Failed to create chatbot agent', ["AGENT_URN_TAKEN"]);
      if (leftBehind.length) {
        return message(form, {
          type: 'error',
          text: t(
            'create-chatbot.left-behind',
            '{reason} These memories were created and could not be removed: {slugs}.',
            { reason: msg, slugs: leftBehind.join(', ') },
          ),
        }, { status: 500 });
      }
      if (extractGqlErrorCode(e) === 'AGENT_URN_TAKEN' || /agent with URN/i.test(gqlErrorTextForBranching(e, ['AGENT_URN_TAKEN']))) return setError(form, 'agentSlug', msg, { status: 409 });
      // #2660: a taken memory slug is a coded CONFLICT naming the URN; put it on the field whose slug it names.
      const taken = takenMemoryUrnText(e);
      if (taken) {
        if (taken.includes(systemMemorySlug)) return setError(form, 'systemMemorySlug', taken, { status: 409 });
        if (knowledgeMemorySlug && taken.includes(knowledgeMemorySlug)) {
          return setError(form, 'knowledgeMemorySlug', taken, { status: 409 });
        }
        return message(form, { type: 'error', text: taken }, { status: 409 });
      }
      return message(form, { type: 'error', text: msg }, { status: 500 });
    }
  },
};
