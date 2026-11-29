import { describe, expect, it } from 'vitest';
import { buildSchema, parse, validate } from 'graphql';
import { readFileSync } from 'node:fs';
import { INSTALL_AGENT_INTO_APP_MUTATION } from '$lib/server/queries';
import { grantActorRefs } from './approval';
import type { Grant } from './types';

describe('install grant report and requester provenance', () => {
  it('selects the complete install report against the committed schema', () => {
    expect(INSTALL_AGENT_INTO_APP_MUTATION).toMatch(/grantRequests\s*\{/);
    for (const field of ['written', 'alreadyPending', 'skipped', 'requestNodeId', 'grantId', 'reason']) expect(INSTALL_AGENT_INTO_APP_MUTATION).toContain(field);
    expect(validate(buildSchema(readFileSync('schema/schema.graphql', 'utf8')), parse(INSTALL_AGENT_INTO_APP_MUTATION))).toEqual([]);
  });
  it('selects agent requester on grant reads and labels it independently', () => {
    expect(readFileSync('src/lib/server/app-grants.ts', 'utf8')).toContain('requestedByAgentId');
    const grant = { requestedByAgentId: 'agent-1' } as unknown as Grant;
    expect(grantActorRefs(grant)).toEqual([{ kind: 'AGENT', id: 'agent-1', labels: ['Requested by agent'] }]);
    expect(grantActorRefs({} as Grant)).toEqual([]);
  });
});

describe('malformed install report', () => {
  it('distinguishes an absent or malformed report from a valid empty one', async () => {
    const { readInstallGrantReport } = await import('./install-report');
    expect(readInstallGrantReport(undefined)).toBeUndefined();
    expect(readInstallGrantReport({ written: [], alreadyPending: [], skipped: [{ requestNodeId: 'n', reason: '' }] })).toBeUndefined();
    const empty = { written: [], alreadyPending: [], skipped: [] };
    expect(readInstallGrantReport(empty)).toEqual(empty);
  });
});
