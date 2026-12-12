import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { Kind, parse, visit } from 'graphql';
import { ORG_LISTED_AGENTS_QUERY } from '$lib/server/queries';
import { testerLinkEligibility, TESTER_OWNED_AGENT_IDS_QUERY } from './link-eligibility';

const request = vi.fn();
const client = { request } as unknown as GraphQLClient;
const personal = { id: 'target', organizationId: null };
beforeEach(() => { request.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('Tester link owner scope (#2100)', () => {
  it('uses the server owner-only filter and selects only IDs', () => {
    const doc = parse(TESTER_OWNED_AGENT_IDS_QUERY);
    const fields: string[] = [];
    visit(doc, { Field(node) {
      fields.push(node.name.value);
      if (node.name.value === 'agents') {
        expect(node.arguments?.find((a) => a.name.value === 'filter')?.value).toMatchObject({
          kind: Kind.OBJECT,
          fields: [{ name: { value: 'ownedByMe' }, value: { kind: Kind.BOOLEAN, value: true } }],
        });
      }
    } });
    expect(fields).toEqual(['agents', 'items', 'id', 'total']);
  });

  it.each([false, null])('does not ask for ownership when management is %s', async (manage) => {
    expect(await testerLinkEligibility(client, personal, manage)).toBe(manage);
    expect(request).not.toHaveBeenCalled();
  });

  describe('org-owned Agent mirrors the Tester reach (#2187, #3063)', () => {
    const orgOwned = { id: 'target', organizationId: 'org-a' };
    const gqlError = (code: string) => Object.assign(new Error('INJECTED-SECRET'), { response: { errors: [{ message: 'x', extensions: { code } }], status: 200 } });
    const ownedList = (ids: string[]) => ({ agents: { items: ids.map((id) => ({ id })), total: ids.length } });
    /** The org's agents list (or its failure) and the owned-by-me list, routed by document. */
    const serve = ({ listed = [], orgError, owned = [] }: { listed?: string[]; orgError?: Error; owned?: string[] }) => {
      request.mockImplementation(async (query: string) => {
        if (query === ORG_LISTED_AGENTS_QUERY) {
          if (orgError) throw orgError;
          return { organization: { id: 'org-a', name: 'Org', agents: listed.map((id) => ({ id })) } };
        }
        if (query === TESTER_OWNED_AGENT_IDS_QUERY) return ownedList(owned);
        throw new Error(`Unexpected query: ${query.slice(0, 40)}`);
      });
    };
    const askedOwned = () => request.mock.calls.some(([q]) => q === TESTER_OWNED_AGENT_IDS_QUERY);

    it('reads ONE organization by ref, never the list of organizations', async () => {
      serve({ listed: ['target'] });
      await testerLinkEligibility(client, orgOwned, true);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(ORG_LISTED_AGENTS_QUERY, { ref: 'org-a' });
    });

    it('hides the link when neither the org list nor the owned list shows the Agent (PERSONAL, non-creator manager)', async () => {
      serve({ listed: ['someone-elses'] });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBe(false);
      expect(request).toHaveBeenCalledWith(TESTER_OWNED_AGENT_IDS_QUERY, { limit: 200, offset: 0 });
    });

    it("falls back to the owned list like the Tester's second step", async () => {
      serve({ listed: [], owned: ['target'] });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBe(true);
    });

    it('a failed owned read is unknown, not hidden-as-false', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      request.mockImplementation(async (query: string) => {
        if (query === ORG_LISTED_AGENTS_QUERY) return { organization: { id: 'org-a', name: 'Org', agents: [] } };
        throw new Error('private upstream details');
      });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBeNull();
    });

    it('a failed org read is unknown, never not-listed (an outage must not read as a refusal)', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      serve({ orgError: new Error('org outage'), owned: ['target'] });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBeNull();
      expect(askedOwned()).toBe(false);
    });

    // hrn:node:hadronmemory.com:specs:cor:api:120:01: a caller outside the organization gets FORBIDDEN, not null.
    it('treats FORBIDDEN from the org read as not listed, and still asks the owned list', async () => {
      serve({ orgError: gqlError('FORBIDDEN'), owned: [] });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBe(false);
      expect(askedOwned()).toBe(true);
    });

    it('shows the link when the org agents list includes the Agent (creator, or ORGANIZATION/PUBLIC)', async () => {
      serve({ listed: ['target'] });
      expect(await testerLinkEligibility(client, orgOwned, true)).toBe(true);
      expect(askedOwned()).toBe(false);
    });

    it.each([false, null])('keeps %s when management is not proven, with no lookup at all', async (manage) => {
      serve({ listed: ['target'] });
      expect(await testerLinkEligibility(client, orgOwned, manage)).toBe(manage);
      expect(request).not.toHaveBeenCalled();
    });

    // #2187 (Marco #118995): only the boolean true is eligible, like the Tester's
    // canManageStrict (`canManage === true`); any other truthy value is not proof.
    it.each([1, 'true', {}, 'yes', undefined])('treats a non-boolean management value (%j) as unknown (null), with no lookup', async (manage) => {
      expect(await testerLinkEligibility(client, orgOwned, manage as never)).toBeNull();
      expect(await testerLinkEligibility(client, personal, manage as never)).toBeNull();
      expect(request).not.toHaveBeenCalled();
    });

    it('makes no owned read when the org list shows the Agent', async () => {
      serve({ listed: ['target'] });
      await testerLinkEligibility(client, orgOwned, true);
      expect(askedOwned()).toBe(false);
    });
  });

  it('admits the owner through ownedByMe, including a platform admin who owns it', async () => {
    request.mockResolvedValue({ agents: { items: [{ id: personal.id }], total: 1 } });
    expect(await testerLinkEligibility(client, personal, true)).toBe(true);
    expect(request).toHaveBeenCalledWith(TESTER_OWNED_AGENT_IDS_QUERY, { limit: 200, offset: 0 });
  });

  it.each([{ items: [] }, { items: [{ id: 'other-agent' }] }])('does not treat a manager as owner from $items', async ({ items }) => {
    request.mockResolvedValue({ agents: { items, total: items.length } });
    expect(await testerLinkEligibility(client, personal, true)).toBe(false);
  });

  it('finds an owner on a later short page rather than silently hiding the link', async () => {
    request.mockResolvedValueOnce({ agents: { items: [{ id: 'other' }], total: 2 } })
      .mockResolvedValueOnce({ agents: { items: [{ id: personal.id }], total: 2 } });
    expect(await testerLinkEligibility(client, personal, true)).toBe(true);
    expect(request.mock.calls.map(([, vars]) => vars)).toEqual([{ limit: 200, offset: 0 }, { limit: 200, offset: 1 }]);
  });

  it.each([false, true])('a failed ownership page is unknown, not not-owned (later=%s)', async (later) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (later) request.mockResolvedValueOnce({ agents: { items: [{ id: 'other' }], total: 2 } });
    request.mockRejectedValueOnce(new Error('private upstream details'));
    expect(await testerLinkEligibility(client, personal, true)).toBeNull();
    expect(warn).toHaveBeenCalledWith('[agent-page] Tester ownership read failed; link eligibility unknown');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private upstream details');
  });
});
