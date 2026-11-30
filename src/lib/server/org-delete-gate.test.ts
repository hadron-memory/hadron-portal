/**
 * portal#2842 — the org Memories and Apps lists offer Delete only to a viewer the
 * server's delete gate admits. The server's gates (hadron-server
 * resolvers.mutation.memory.ts deleteMemory → requireOrgAction 'memory.delete';
 * resolvers.mutation.app.ts deleteApp → requireOwnerOrOrgRole 'ADMIN') admit a
 * platform ADMIN/OWNER and an org ADMIN/OWNER; a CONTRIBUTOR or READER is refused.
 * The viewer's own OrgMember.role is always readable (#384). `null` is "could not
 * tell": it never hides the control, because the server stays the gate.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadOrgDeleteGate, orgDeleteGate } from './org-delete-gate';
import { ORG_VIEWER_ROLE_QUERY } from './queries';

const me = { id: 'u-me', roles: [] as string[] };
const locals = (over: Record<string, unknown> = {}) => ({ user: me, impersonation: null, ...over }) as never;
const members = (role: string | null, others: Array<{ id: string; role: string | null }> = []) => ({
  organization: {
    members: [...others.map((o) => ({ role: o.role, user: { id: o.id } })), { role, user: { id: 'u-me' } }],
  },
});
const clientReturning = (data: unknown) => ({ request: vi.fn().mockResolvedValue(data) }) as never;

describe('orgDeleteGate: the role predicate', () => {
  it.each([['ADMIN'], ['OWNER']])('%s may delete', (role) => {
    expect(orgDeleteGate(role, false)).toBe(true);
  });
  it.each([['CONTRIBUTOR'], ['READER']])('%s may not delete', (role) => {
    expect(orgDeleteGate(role, false)).toBe(false);
  });
  it('a platform admin may delete whatever the org role', () => {
    expect(orgDeleteGate('READER', true)).toBe(true);
    expect(orgDeleteGate(null, true)).toBe(true);
  });
  it('an unknown role is unknown, never a refusal', () => {
    expect(orgDeleteGate(null, false)).toBeNull();
    expect(orgDeleteGate('SOMETHING_NEW', false)).toBeNull();
  });
});

describe('loadOrgDeleteGate: reads the viewer’s own role', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for this org and finds the viewer’s own row among withheld ones', async () => {
    const client = { request: vi.fn().mockResolvedValue(members('CONTRIBUTOR', [{ id: 'u-x', role: null }])) };
    expect(await loadOrgDeleteGate(client as never, 'org-1', locals())).toBe(false);
    expect(client.request).toHaveBeenCalledWith(ORG_VIEWER_ROLE_QUERY, { ref: 'org-1' });
  });
  it('an ADMIN gets true', async () => {
    expect(await loadOrgDeleteGate(clientReturning(members('ADMIN')), 'org-1', locals())).toBe(true);
  });
  it('a platform admin who is not a member gets true', async () => {
    const data = { organization: { members: [{ role: null, user: { id: 'u-x' } }] } };
    expect(await loadOrgDeleteGate(clientReturning(data), 'org-1', locals({ user: { id: 'u-me', roles: ['ADMIN'] } }))).toBe(true);
  });
  it('an impersonated session carries no platform bypass', async () => {
    const l = locals({ user: { id: 'u-me', roles: ['ADMIN'] }, impersonation: { sessionId: 's', actorUserId: 'a', orgId: 'org-1' } });
    expect(await loadOrgDeleteGate(clientReturning(members('READER')), 'org-1', l)).toBe(false);
  });
  it('a failed read is unknown, not a refusal', async () => {
    const client = { request: vi.fn().mockRejectedValue(new Error('boom')) } as never;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadOrgDeleteGate(client, 'org-1', locals())).toBeNull();
  });
  it('a viewer with no row and no platform role is unknown', async () => {
    const data = { organization: { members: [] } };
    expect(await loadOrgDeleteGate(clientReturning(data), 'org-1', locals())).toBeNull();
  });
  it('a null member list is unknown, and is not logged as a failed read (#2850)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Deliberately outside the schema (members is [OrgMember!]!): the guard is for a malformed reply.
    const client = { request: vi.fn().mockResolvedValue({ organization: { members: null } }) };
    expect(await loadOrgDeleteGate(client as never, 'org-1', locals())).toBeNull();
    // Positive control: silence counts only if the read ran.
    expect(client.request).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});
