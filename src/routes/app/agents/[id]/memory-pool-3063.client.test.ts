/**
 * portal#3063: the "Add memory" picker's pool is read when the Memories tab
 * opens, not with every visit to the Agent page. The pool is still the memories
 * of every organization the caller is in (its scope is portal#3066's to rule on).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { pageData } from './page-fixture';
import { addAgentMemorySchema, removeAgentMemorySchema, updateAgentMemoryRoleSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const POOL = { orgs: [{ name: 'Acme', memories: [{ id: 'm-1', name: 'Free', urn: 'hrn:mem:acme.com:free', class: 'user' }], subscriptions: [] }] };

async function mountPage(agentOverride: Record<string, unknown> = { organizationId: 'o-1' }) {
  const base = await pageData('a', { mentionOnly: false }, agentOverride, { kind: 'ok', value: false });
  const data = {
    ...base,
    canManageAgent: true,
    addMemoryForm: await superValidate({ memoryId: '' }, zod4(addAgentMemorySchema), { errors: false }),
    updateMemoryRoleForm: await superValidate({ memoryId: 'm-2', role: 'read' }, zod4(updateAgentMemoryRoleSchema), { errors: false }),
    removeMemoryForm: await superValidate({ memoryId: 'm-2' }, zod4(removeAgentMemorySchema), { errors: false }),
  };
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
}
const tab = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().toLowerCase() === label)!;
async function open(label: string) {
  tab(label).click();
  flushSync();
  await tick(3);
}
const addForm = () => document.querySelector('form[action="?/addMemory"]');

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
});
