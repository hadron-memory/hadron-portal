/**
 * portal#3063: the "Add memory" picker's pool is read when the Memories tab
 * opens, not with every visit to the Agent page. What it holds is the Agent's own
 * organization's memories and subscriptions (portal#3066).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { pageData } from './page-fixture';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { addAgentMemorySchema, removeAgentMemorySchema, updateAgentMemoryRoleSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const POOL = { orgs: [{ name: 'Acme', memories: [{ id: 'm-1', name: 'Free', urn: 'hrn:mem:acme.com:free', class: 'user' }], subscriptions: [] }] };

async function pageFor(id: string, agentOverride: Record<string, unknown>) {
  const base = await pageData(id, { mentionOnly: false }, agentOverride, { kind: 'ok', value: false });
  return {
    ...base,
    canManageAgent: true,
    addMemoryForm: await superValidate({ memoryId: '' }, zod4(addAgentMemorySchema), { errors: false }),
    updateMemoryRoleForm: await superValidate({ memoryId: 'm-2', role: 'read' }, zod4(updateAgentMemoryRoleSchema), { errors: false }),
    removeMemoryForm: await superValidate({ memoryId: 'm-2' }, zod4(removeAgentMemorySchema), { errors: false }),
  };
}
async function mountPage(agentOverride: Record<string, unknown> = { organizationId: 'o-1' }) {
  const props = reactiveProps({ data: await pageFor('a', agentOverride), form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  return props;
}
const tab = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().toLowerCase() === label)!;
async function open(label: string) {
  tab(label).click();
  flushSync();
  await tick(3);
}
const addForm = () => document.querySelector('form[action="?/addMemory"]');
/** What the picker offers: open it and read the dialog. */
async function offered() {
  document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.click();
  flushSync();
  await tick(3);
  return document.body.textContent ?? '';
}

describe('the Add-memory pool (portal#3063)', () => {
  it('is not read on any tab but Memories', async () => {
    const fetchMock = vi.fn(async () => Response.json(POOL));
    vi.stubGlobal('fetch', fetchMock);
    await mountPage();
    await open('settings');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is read once the Memories tab opens, shows its loading state, then offers the memories', async () => {
    let answer!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    await mountPage();
    await open('memories');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/app/agents/a/memory-pool');
    expect([...document.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(' ')).toContain('Loading memories you can add');
    expect(addForm()).toBeNull();
    answer(Response.json(POOL));
    await vi.waitFor(() => expect(addForm()).not.toBeNull());
  });

  it('says it could not load, and Try again reads it again', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 502 }))
      .mockResolvedValueOnce(Response.json(POOL));
    vi.stubGlobal('fetch', fetchMock);
    await mountPage();
    await open('memories');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Could not load the memories you can add.'));
    expect(addForm()).toBeNull();
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Try again')!.click();
    await vi.waitFor(() => expect(addForm()).not.toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('is dropped when the tab is left before it answers, and read again on return', async () => {
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn((_url: unknown, init?: RequestInit) => {
      signals.push(init!.signal!);
      return new Promise<Response>(() => {});
    });
    vi.stubGlobal('fetch', fetchMock);
    await mountPage();
    await open('memories');
    await open('settings');
    expect(signals[0]!.aborted).toBe(true);
    // The abandoned read is not a failure: no alert, and the next visit asks again.
    expect(document.body.textContent).not.toContain('Could not load the memories');
    await open('memories');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('is never read for an Agent with no organization (its pool is the caller\'s own memories)', async () => {
    const fetchMock = vi.fn(async () => Response.json(POOL));
    vi.stubGlobal('fetch', fetchMock);
    await mountPage({ organizationId: null });
    await open('memories');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Loading memories');
  });

  it('offers a subscribed memory without putting the Agent\'s organization name on it (portal#3066)', async () => {
    const pool = { orgs: [{ name: 'Acme', memories: [{ id: 'm-1', name: 'Free', urn: 'hrn:mem:acme.com:free', class: 'knowledge' }], subscriptions: [{ memory: { id: 'm-3', name: 'Borrowed', urn: 'hrn:mem:beta.com:borrowed', class: 'knowledge' } }] }] };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(pool)));
    await mountPage();
    await open('memories');
    await vi.waitFor(() => expect(addForm()).not.toBeNull());
    await offered();
    const cells = (name: string) => [...[...document.querySelectorAll('[role="dialog"] tr')].find((r) => r.textContent?.includes(name))!.querySelectorAll('td')].map((c) => c.textContent?.trim());
    expect(cells('Free')).toContain('Acme');
    expect(cells('Borrowed')).not.toContain('Acme');
  });

  // SvelteKit reuses the page component when the next Agent loads: the pool belongs to one Agent.
  describe('navigating to another Agent with the Memories tab open', () => {
    const POOL_B = { orgs: [{ name: 'Beta', memories: [{ id: 'm-9', name: 'Other', urn: 'hrn:mem:beta.com:other', class: 'user' }], subscriptions: [] }] };

    it('an org-less Agent, then an org-owned one: the pool is read for the new Agent', async () => {
      const fetchMock = vi.fn(async () => Response.json(POOL));
      vi.stubGlobal('fetch', fetchMock);
      const props = await mountPage({ organizationId: null });
      await open('memories');
      expect(fetchMock).not.toHaveBeenCalled();
      props.data = await pageFor('b', { organizationId: 'o-1' });
      await tick(3);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/app/agents/b/memory-pool');
      await vi.waitFor(() => expect(addForm()).not.toBeNull());
    });

    it('a read still in flight for the first Agent is dropped, and cannot fill the second Agent\'s picker', async () => {
      const answers: Array<(r: Response) => void> = [];
      const signals: AbortSignal[] = [];
      const fetchMock = vi.fn((_url: unknown, init?: RequestInit) => {
        signals.push(init!.signal!);
        return new Promise<Response>((resolve) => { answers.push(resolve); });
      });
      vi.stubGlobal('fetch', fetchMock);
      const props = await mountPage({ organizationId: 'o-1' });
      await open('memories');
      props.data = await pageFor('b', { organizationId: 'o-2' });
      await tick(3);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(signals[0]!.aborted).toBe(true);
      expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toBe('/app/agents/b/memory-pool');
      answers[0]!(Response.json(POOL));
      await tick(3);
      expect(addForm()).toBeNull();
      answers[1]!(Response.json(POOL_B));
      await vi.waitFor(() => expect(addForm()).not.toBeNull());
      const text = await offered();
      expect(text).toContain('Other');
      expect(text).not.toContain('Free');
    });

    it('a finished pool is not carried to an org-less Agent, and not to the next org Agent either', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(Response.json(POOL))
        .mockResolvedValueOnce(Response.json(POOL_B));
      vi.stubGlobal('fetch', fetchMock);
      const props = await mountPage({ organizationId: 'o-1' });
      await open('memories');
      await vi.waitFor(() => expect(addForm()).not.toBeNull());
      props.data = await pageFor('b', { organizationId: null });
      await tick(3);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).not.toContain('Free');
      expect(document.body.textContent).not.toContain('Loading memories');
      props.data = await pageFor('c', { organizationId: 'o-2' });
      await tick(3);
      // The first pool is not shown for Agent c while its own read is out.
      expect(document.body.textContent).not.toContain('Free');
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toBe('/app/agents/c/memory-pool');
    });
  });
});
