/** hadron-portal#2837: the Info tab's `validate` action over `validateMemory`. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

import * as route from './+page.server';

type Result = { status?: number; data?: Record<string, unknown> } & Record<string, unknown>;
const run = async () => {
  const actions = (route as unknown as { actions?: Record<string, (e: never) => Promise<unknown>> }).actions;
  expect(actions?.validate, 'the Info route has a validate action').toBeTypeOf('function');
  return (await actions!.validate!({ params: { id: 'mem-real' }, locals: { token: 'tok' } } as never)) as Result;
};
const f = (kind: string, n: number) => ({ kind, nodeId: `id${n}`, nodeLoc: `l${n}`, nodeUrn: `hrn:node:a.com:m:l${n}`, detail: `detail ${n}` });
const report = (over: Record<string, unknown> = {}) => ({
  validateMemory: { ok: true, nodesChecked: 3, totalFindings: 0, totalInformational: 0, truncated: false, findings: [], skippedChecks: [], ...over },
});
const refusal = (code: string, message: string) => ({ response: { errors: [{ message, extensions: { code } }] } });

beforeEach(() => {
  mockRequest.mockReset();
});

describe('memory Info `validate` action (#2837)', () => {
  it('asks once for the route memory at limit 1000, selecting the verdict', async () => {
    mockRequest.mockResolvedValueOnce(report());
    await run();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [doc, vars] = mockRequest.mock.calls[0]! as [string, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-real', limit: 1000 });
    expect(doc).toMatch(/^\s*ok\s*$/m);
  });

  it('keys the verdict on ok, never on a zero problem count', async () => {
    mockRequest.mockResolvedValueOnce(report({ ok: false, skippedChecks: [{ check: 'STALE_ABSTRACT', reason: 'encrypted' }] }));
    const r = await run();
    expect(r.validation).toMatchObject({ ok: false, totalProblems: 0, skipped: [{ check: 'STALE_ABSTRACT', reason: 'encrypted' }] });
  });

  it('separates informational declarations from problems and hides no kind', async () => {
    const kinds = ['BROKEN_REF', 'SPARSE', 'STALE_ABSTRACT', 'EMBED_FAILED', 'GIT_MIRROR_FAILED', 'SCHEMA'];
    mockRequest.mockResolvedValueOnce(report({ ok: false, totalFindings: 6, totalInformational: 1, findings: [...kinds.map(f), f('INDEX_TRUNCATED', 9)] }));
    const v = (await run()).validation as { problems: Array<{ kind: string }>; declarations: Array<{ kind: string }> };
    expect(v.problems.map((p) => p.kind)).toEqual(kinds);
    expect(v.declarations.map((p) => p.kind)).toEqual(['INDEX_TRUNCATED']);
  });

  it('carries a capped list with its true totals', async () => {
    mockRequest.mockResolvedValueOnce(report({ ok: false, totalFindings: 1500, totalInformational: 4, truncated: true, findings: [f('SCHEMA', 1), f('SPARSE', 2)] }));
    expect((await run()).validation).toMatchObject({ truncated: true, totalProblems: 1500, totalDeclarations: 4 });
  });

  it.each([
    ['MEMORY_NOT_FOUND', 'Memory not found: mem-real', 404],
    ['FORBIDDEN', 'Forbidden: you may not validate this memory', 403],
  ])('passes a %s refusal through verbatim, with no report', async (code, message, status) => {
    mockRequest.mockRejectedValueOnce(refusal(code, message));
    const r = await run();
    expect(r.status).toBe(status);
    expect(r.data).toEqual({ validationError: message });
  });

  it('never shows a transport error or an unknown fault as server copy', async () => {
    mockRequest.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.1:4000'));
    const r = await run();
    expect(r.status).toBe(500);
    expect(String(r.data?.validationError)).not.toContain('ECONNREFUSED');
  });
});
