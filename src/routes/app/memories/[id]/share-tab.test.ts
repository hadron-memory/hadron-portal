/**
 * #668 / @codex P1 on #839 — the Sharing TAB is gated on the same predicate as
 * the page it leads to.
 *
 * Caught by a mutation, not by review: with the page gate fixed and this test
 * absent, reverting the layout to offer the tab to everyone left the whole
 * suite green. The page would then explain itself correctly to a stranger who
 * clicked — but the portal would still be advertising a tab whose only honest
 * content is "you cannot see this".
 *
 * The two gates must not drift apart, so both call `canSeeShares` and both
 * are pinned in both directions.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { createRawSnippet } from 'svelte';

const pathname = vi.hoisted(() => ({ value: '/app/memories/mem-1/info' }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({
      get url() {
        return new URL(`https://example.test${pathname.value}`);
      },
      params: { id: 'mem-1' },
      route: { id: null }, status: 200, error: null, data: {}, form: null,
    }),
  };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn() }));

import Layout from './+layout.svelte';

const SHARING_TAB = `href="/app/memories/mem-1/share"`;

const OWNER = { id: 'owner-1', handle: 'holger', name: 'Holger', githubUsername: null, avatarUrl: null, roles: [] as string[] };
const STRANGER = { ...OWNER, id: 'someone-else' };

function renderLayout(opts: {
  user?: typeof OWNER;
  memoryClass?: string;
  userId?: string | null;
  organizationId?: string | null;
  org?: Record<string, unknown> | null;
  orgReadFailed?: boolean;
  canWriteMemory?: boolean;
  impersonation?: { adminId: string } | null;
  /** The server's `Memory.canSeeShares`. Defaults to what the server answers for the principal. */
  canSeeShares?: boolean | null;
}) {
  const graph = {
    id: 'mem-1',
    name: 'Notes',
    urn: 'hrn:mem:acme.com:notes',
    class: opts.memoryClass ?? 'personal',
    userId: opts.userId === undefined ? 'owner-1' : opts.userId,
    organizationId: opts.organizationId ?? null,
    isEncrypted: false,
    tags: [],
    canSeeShares: opts.canSeeShares === undefined ? (opts.userId === undefined && !opts.impersonation && (opts.user ?? OWNER).id === 'owner-1') : opts.canSeeShares,
  };
  return render(Layout, {
    props: {
      data: {
        graph,
        org: opts.org ?? null,
        orgReadFailed: opts.orgReadFailed ?? false,
        user: opts.user ?? OWNER,
        canWriteMemory: opts.canWriteMemory ?? false,
        impersonation: opts.impersonation ?? null,
      } as never,
      children: createRawSnippet(() => ({ render: () => '<div>tab body</div>' })),
    } as never,
  }).body;
}

describe('#668 Sharing tab visibility', () => {
  it('offers it to the memory’s principal', () => {
    expect(renderLayout({})).toContain(SHARING_TAB);
  });

  it('withholds it from anyone else — the #839 P1', () => {
    const html = renderLayout({ user: STRANGER });
    expect(html).not.toContain(SHARING_TAB);
    // The rest of the tab strip is intact, but a non-principal also gets no
    // owner-only Settings surface (#1846 review).
    expect(html).toContain(`href="/app/memories/mem-1/nodes"`);
    expect(html).not.toContain(`href="/app/memories/mem-1/settings"`);
  });

  it('withholds it from a platform admin who is not the owner (#2824, hrn:node:hadronmemory.com:specs:cor:dmo:060:08)', () => {
    // The server answers `[]` to a platform admin, so the tab's only honest content would be "you cannot see this".
    expect(renderLayout({ user: { ...STRANGER, roles: ['ADMIN'] } })).not.toContain(SHARING_TAB);
    expect(renderLayout({ user: { ...STRANGER, roles: ['OWNER'] } })).not.toContain(SHARING_TAB);
  });

  it('withholds it from the owner while an admin impersonates them (#2824, hrn:node:hadronmemory.com:specs:cor:acl:100:03)', () => {
    expect(renderLayout({ impersonation: { adminId: 'admin-1' } })).not.toContain(SHARING_TAB);
    expect(renderLayout({ impersonation: null })).toContain(SHARING_TAB);
  });

  it('withholds it on a system memory even from the principal (#755 shape)', () => {
    const html = renderLayout({ memoryClass: 'system' });
    expect(html).not.toContain(SHARING_TAB);
  });

  it('withholds it on an org-owned memory, which has no principal to be', () => {
    // `userId: null` — the org-admin fallback does not apply to shares, since
    // shares exist only on personal (user-owned) memories.
    const html = renderLayout({ userId: null, memoryClass: 'knowledge' });
    expect(html).not.toContain(SHARING_TAB);
  });

  it('withholds member chrome from an org-owned non-member (#1846)', () => {
    const nonmember = renderLayout({
      user: STRANGER, userId: null, memoryClass: 'knowledge', organizationId: 'org-1',
    });
    expect(nonmember).not.toContain('/app/orgs/org-1/memories');
    expect(nonmember).not.toContain('href="/app/memories/mem-1/settings"');

    const member = renderLayout({
      user: STRANGER,
      userId: null,
      memoryClass: 'knowledge',
      organizationId: 'org-1',
      org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com', members: [{ id: 'm1', role: 'ADMIN', user: { id: STRANGER.id } }] },
    });
    expect(member).toContain('/app/orgs/org-1/memories');
    expect(member).toContain('href="/app/memories/mem-1/settings"');
  });

  it('keeps Settings for an org-anchored personal owner, not a share recipient', () => {
    const owner = renderLayout({ organizationId: 'org-1', canWriteMemory: true });
    expect(owner).toContain('href="/app/memories/mem-1/settings"');

    const recipient = renderLayout({ user: STRANGER, organizationId: 'org-1' });
    expect(recipient).not.toContain('href="/app/memories/mem-1/settings"');
  });

  it('keeps Settings available when the member-org read fails', () => {
    const html = renderLayout({
      user: STRANGER, userId: null, memoryClass: 'knowledge', organizationId: 'org-1', orgReadFailed: true,
    });
    expect(html).toContain('href="/app/memories/mem-1/settings"');
  });
});

describe('#2927 the Sharing tab reads Memory.canSeeShares', () => {
  it('hides it from the principal when the server says false', () => {
    expect(renderLayout({ canSeeShares: false })).not.toContain(SHARING_TAB);
  });

  it('offers it to a non-principal when the server says true', () => {
    expect(renderLayout({ user: STRANGER, canSeeShares: true })).toContain(SHARING_TAB);
  });

  it('hides it when the field is null', () => {
    expect(renderLayout({ canSeeShares: null })).not.toContain(SHARING_TAB);
  });
});
