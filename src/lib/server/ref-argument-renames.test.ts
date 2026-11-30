/**
 * portal#2743 (hadron-server#5280, hrn:node:hadronmemory.com:specs:cor:api:140:01): the server
 * renames reference arguments with no alias, so each request body must name the new argument and
 * carry the value in it. The callers are driven for real; each pin reads what the sent document
 * binds to the argument from the sent variables.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Kind, parse, valueFromASTUntyped, type OperationDefinitionNode } from 'graphql';
import { __resetRateLimit } from '$lib/server/rate-limit';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: vi.fn() }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

import { POST } from '../../routes/api/ai-configs/+server';
import { actions } from '../../routes/app/apps/[appId]/+page.server';
import { readAppQuestions } from './app-questions';
import { parseQuestionsFilter, questionsServerArgs } from '../../routes/app/apps/[appId]/questions/filters';
import { deletedEdgeEndpoints } from './deleted-edge-endpoints';

/** The arguments of the request's root field, as the server would receive them. */
function sentArguments(call: number): { field: string; args: Record<string, unknown> } {
  const [document, variables] = request.mock.calls[call] as [string, Record<string, unknown>];
  const operation = parse(document).definitions.find((d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION)!;
  const field = operation.selectionSet.selections[0];
  if (field.kind !== Kind.FIELD) throw new Error('expected a root field');
  const wire = JSON.parse(JSON.stringify(variables)) as Record<string, unknown>;
  const args: Record<string, unknown> = {};
  for (const a of field.arguments ?? []) {
    const value = valueFromASTUntyped(a.value, wire);
    if (value !== undefined) args[a.name.value] = value;
  }
  return { field: field.name.value, args };
}

const post = (body: unknown) =>
  POST({ request: { json: async () => body, signal: new AbortController().signal }, locals: { token: 'tok' }, url: new URL('http://localhost/api/ai-configs') } as never);

beforeEach(() => {
  __resetRateLimit();
  request.mockReset();
});

describe('AI config requests name the config by ref', () => {
  it('update', async () => {
    request.mockResolvedValue({ updateAiServiceConfig: { id: 'c1' } });
    await post({ action: 'update', id: 'c1', model: 'm', apiKeyAction: 'keep' });
    const sent = sentArguments(0);
    expect(sent.field).toBe('updateAiServiceConfig');
    expect(sent.args).toMatchObject({ ref: 'c1', model: 'm' });
    expect(sent.args).not.toHaveProperty('id');
  });

  it('delete', async () => {
    request.mockResolvedValue({ deleteAiServiceConfig: true });
    await post({ action: 'delete', id: 'c9' });
    expect(sentArguments(0)).toEqual({ field: 'deleteAiServiceConfig', args: { ref: 'c9' } });
  });

  it('test of a saved config, and its run-only fallback for an older chat probe', async () => {
    request
      .mockRejectedValueOnce(Object.assign(new Error('Unknown argument "chatProbe"'), {
        response: { errors: [{ message: 'Unknown argument "chatProbe" on field "Mutation.testAiServiceConfig".', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] },
      }))
      .mockResolvedValue({ testAiServiceConfig: { ok: true, error: null } });
    await post({ action: 'testSaved', id: 'c2' });
    expect(request).toHaveBeenCalledTimes(2);
    for (const call of [0, 1]) {
      const sent = sentArguments(call);
      expect(sent.field).toBe('testAiServiceConfig');
      expect(sent.args).toMatchObject({ ref: 'c2' });
      expect(sent.args).not.toHaveProperty('id');
    }
  });
});

describe('the chatbot AI config request names it by configRef', () => {
  const run = (configId: string) => {
    const fd = new FormData();
    fd.set('configId', configId);
    return actions.setChatbotAiConfig({ request: { formData: async () => fd }, params: { appId: 'app-1' }, locals: { token: 'tok' } } as never);
  };

  it.each([['cfg-1', 'cfg-1'], ['', null]])('form value %j is sent as configRef %j', async (value, configRef) => {
    request.mockResolvedValue({ setAppChatbotAiConfig: { id: 'app-1', chatbotAiConfigId: configRef } });
    await run(value);
    expect(sentArguments(0)).toEqual({ field: 'setAppChatbotAiConfig', args: { appRef: 'app-1', configRef } });
  });
});

describe('the deleted-edge request names the edges by edgeRefs', () => {
  it('sends the asked edge ids', async () => {
    request.mockResolvedValue({ recoveryEdges: { items: [], total: 0 } });
    await deletedEdgeEndpoints({ request } as never, 'mem-1', [{ id: 'e1', source: null, target: { id: 'b' } }]);
    expect(sentArguments(0)).toEqual({ field: 'recoveryEdges', args: { memoryRef: 'mem-1', edgeRefs: ['e1'], limit: 1 } });
  });
});

describe('the questions request names the assignee by assigneeRef', () => {
  it('keeps unassigned beside it', async () => {
    request.mockResolvedValue({ questions: { total: 0, items: [] } });
    const { filter } = parseQuestionsFilter(new URLSearchParams());
    await readAppQuestions({ request } as never, 'app-1', questionsServerArgs(filter, 'u1'));
    expect(sentArguments(0).args).toMatchObject({ appRef: 'app-1', assigneeRef: 'u1', unassigned: true });
  });
});
