/**
 * portal#3028 — the Google connect hub's lifecycle: what a switch does while a request runs (items 1), the
 * disconnect outcome the hub renders itself (item 2), the refresh and eligibility after a refused hint
 * (item 3), and the Services column (item 5). Client lane: focus, enhance and refreshes never run in a
 * server render.
 */
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { idleStatusAtMount } from '$lib/test/mountComponent';
import { announcedStatusRegion } from '$lib/test/firstPopulatedStatusText';
import { kitDevalue } from '$lib/test/real-kit-forms';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';

vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
import Hub from './GoogleConnectHub.svelte';
import { viewRecordsKey, viewActiveKey } from '$lib/table/localStorageViewStore';

const conn = (over: Record<string, unknown>) => ({
  id: 'c', organizationId: 'o1', userId: 'u1', provider: 'gmail', mailboxEmail: 'ada@example.com',
  displayName: null, syncEnabled: true, syncStatus: 'OK', lastSyncAt: null, lastError: null, createdAt: '', updatedAt: '', ...over,
});
const ADA = [conn({ id: 'a-mail', provider: 'gmail' }), conn({ id: 'a-cal', provider: 'google-cal' })];
const BOB = [conn({ id: 'b-mail', provider: 'gmail', mailboxEmail: 'bob@example.com' })];

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => resetNavigationCalls());
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); });

function mountHub(props: Record<string, unknown> = {}) {
  const p = reactiveProps<Record<string, unknown>>({ orgId: 'o1', userId: 'u1', connections: ADA as unknown, ondisconnect: () => {}, ...props });
  mounted = mountComponent(Hub as never, p as never) as Mounted<Record<string, unknown>>;
  return { p, root: mounted.target };
}
const toggle = (root: HTMLElement, account: string, provider: string) =>
  root.querySelector<HTMLButtonElement>(`[data-account="${account}"] [data-testid="google-toggle"][data-provider="${provider}"]`)!;
const status = (root: HTMLElement) => announcedStatusRegion(root) ?? root.querySelector('[role="status"]');
const never = () => vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
async function failureResponse(data: unknown) {
  return new Response(JSON.stringify({ type: 'failure', status: 400, data: kitDevalue().stringify(data) }), { status: 200 });
}

describe('item 1: pending state and focus', () => {
  it('sends no second connect while one is pending, from a click or an Enter on another switch', async () => {
    const fetchSpy = never();
    const { root } = mountHub();
    toggle(root, 'ada@example.com', 'google-drive').click();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const other = root.querySelector<HTMLButtonElement>('[data-testid="google-connect-new"][data-provider="gmail"]')!;
    other.click();
    other.form!.requestSubmit(other);
    await tick(3);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('runs one disconnect at a time: a second toggle click asks for nothing', async () => {
    const ondisconnect = vi.fn(() => new Promise<void>(() => {}));
    const fetchSpy = never();
    const { root } = mountHub({ ondisconnect });
    toggle(root, 'ada@example.com', 'gmail').click();
    toggle(root, 'ada@example.com', 'google-cal').click();
    toggle(root, 'ada@example.com', 'google-drive').click();
    await tick(3);
    expect(ondisconnect).toHaveBeenCalledTimes(1);
    expect(ondisconnect).toHaveBeenCalledWith('a-mail');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('marks only the pending switch aria-disabled and busy, and disables nothing', async () => {
    never();
    const { root } = mountHub();
    const pending = toggle(root, 'ada@example.com', 'google-drive');
    pending.focus();
    pending.click();
    await tick(3);
    expect(pending.getAttribute('aria-disabled')).toBe('true');
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(pending);
    for (const other of root.querySelectorAll<HTMLElement>('[data-testid="google-toggle"]')) {
      if (other === pending) continue;
      expect(other.getAttribute('aria-disabled')).toBeNull();
    }
    expect(root.querySelectorAll('[data-testid="google-toggle"][disabled]')).toHaveLength(0);
    expect(pending.className).toContain('aria-disabled:opacity-60');
    expect(pending.className).not.toMatch(/(^|\s)disabled:/);
  });

  it('says once, in a region that existed before it spoke, which service is being turned on or off', async () => {
    never();
    const { root } = mountHub();
    const before = idleStatusAtMount(root);
    toggle(root, 'ada@example.com', 'google-drive').click();
    await tick(3);
    const region = status(root)!;
    expect(before).toContain(region);
    expect(region.textContent?.trim()).toBe('Turning on Drive for ada@example.com…');
    expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it('says it is turning a service off while a disconnect is pending', async () => {
    const { root } = mountHub({ ondisconnect: () => new Promise<void>(() => {}) });
    toggle(root, 'ada@example.com', 'gmail').click();
    await tick(3);
    expect(status(root)!.textContent?.trim()).toBe('Turning off Gmail for ada@example.com…');
  });

  it('puts focus back on the same account\'s same switch after its service is turned off', async () => {
    let settle!: () => void;
    const { p, root } = mountHub({ ondisconnect: () => new Promise<void>((r) => (settle = r)) });
    toggle(root, 'ada@example.com', 'gmail').focus();
    toggle(root, 'ada@example.com', 'gmail').click();
    await tick(3);
    p.connections = [ADA[1]];
    settle();
    await tick(4);
    const again = toggle(root, 'ada@example.com', 'gmail');
    expect(again.getAttribute('aria-checked')).toBe('false');
    expect(document.activeElement).toBe(again);
  });

  it('moves focus to the next account\'s first switch when the row is gone, else the previous, else the connect button', async () => {
    const run = async (connections: unknown[], remaining: unknown[], clicked: string) => {
      let settle!: () => void;
      const { p, root } = mountHub({ connections, ondisconnect: () => new Promise<void>((r) => (settle = r)) });
      toggle(root, clicked, 'gmail').click();
      await tick(3);
      p.connections = remaining;
      settle();
      await tick(4);
      const active = document.activeElement as HTMLElement;
      mounted!.unmount();
      mounted = undefined;
      return active;
    };
    const next = await run([...ADA.slice(0, 1), ...BOB], BOB, 'ada@example.com');
    expect(next.getAttribute('data-account') ?? next.closest('[data-account]')?.getAttribute('data-account')).toBe('bob@example.com');
    const prev = await run([...ADA.slice(0, 1), ...BOB], ADA.slice(0, 1), 'bob@example.com');
    expect(prev.closest('[data-account]')?.getAttribute('data-account')).toBe('ada@example.com');
    const last = await run(BOB, [], 'bob@example.com');
    expect(last.getAttribute('data-testid')).toBe('google-connect-new');
  });
});

describe('item 2: the disconnect outcome is the hub\'s own', () => {
  it('announces success in the persistent region', async () => {
    const { p, root } = mountHub({ connections: BOB });
    const before = idleStatusAtMount(root);
    p.connections = [];
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'bob@example.com' };
    await tick(3);
    expect(before).toContain(status(root));
    expect(status(root)!.textContent?.trim()).toBe('Gmail for bob@example.com disconnected. The account is no longer listed.');
  });

  it('says only "disconnected" while the account still has a service', async () => {
    const { p, root } = mountHub();
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'ada@example.com' };
    await tick(3);
    expect(status(root)!.textContent?.trim()).toBe('Gmail for ada@example.com disconnected.');
  });

  it('shows a failure once, as an alert inside the hub, in a region that existed before', async () => {
    const { p, root } = mountHub();
    const alerts = [...root.querySelectorAll('[role="alert"]')];
    p.disconnectOutcome = { ok: false, provider: 'gmail', account: 'ada@example.com' };
    await tick(3);
    const shown = [...root.querySelectorAll('[role="alert"]')].filter((el) => el.textContent?.includes('could not be disconnected'));
    expect(shown).toHaveLength(1);
    expect(shown[0].textContent?.trim()).toBe('Gmail for ada@example.com could not be disconnected. Try again.');
    expect(alerts).toContain(shown[0]);
  });

  it('clears the outcome when the reader acts again in the hub', async () => {
    never();
    const { p, root } = mountHub();
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'ada@example.com' };
    await tick(3);
    toggle(root, 'ada@example.com', 'google-drive').click();
    await tick(3);
    expect(status(root)!.textContent).not.toContain('disconnected');
  });
});

describe('review follow-ups at 415be329', () => {
  // blind F2: a busy ancestor can hold back what a live region inside it says.
  it('keeps the status region out of any aria-busy ancestor while a request runs', async () => {
    never();
    const { root } = mountHub();
    toggle(root, 'ada@example.com', 'google-drive').click();
    await tick(3);
    expect(status(root)!.closest('[aria-busy="true"]')).toBeNull();
  });

  // blind F3: a declined confirm must not leave a focus plan behind for the next refresh.
  it('does not move focus on a later refresh after the reader declined the confirm', async () => {
    const { p, root } = mountHub({ ondisconnect: () => Promise.resolve('declined') });
    const elsewhere = root.querySelector<HTMLButtonElement>('[data-testid="google-connect-new"]')!;
    toggle(root, 'ada@example.com', 'gmail').click();
    await tick(4);
    elsewhere.focus();
    p.connections = [...ADA, ...BOB]; // an unrelated refresh
    await tick(4);
    expect(document.activeElement).toBe(elsewhere);
  });

  // UX F1: the refusal alert exists, empty, before it speaks.
  it('mounts the refusal alert region before its text arrives', async () => {
    const { p, root } = mountHub();
    const region = root.querySelector('[data-testid="google-connect-refusal-region"]')!;
    expect(region.getAttribute('role')).toBe('alert');
    expect(region.textContent?.trim()).toBe('');
    p.result = { state: 'start-failed', provider: 'gmail' };
    await tick(2);
    expect(root.querySelector('[data-testid="google-connect-refusal-region"]')).toBe(region);
    expect(region.textContent).toContain('Failed to start Google sign-in.');
  });

  // local delta F5: the notice comes from the confirmed refreshed rows, so it appears when the account is really gone,
  // after the short sentence, and is never said while a row for the account is still listed.
  it('adds "The account is no longer listed." only once the refreshed rows no longer hold the account', async () => {
    let settle!: () => void;
    const { p, root } = mountHub({ connections: BOB, ondisconnect: () => new Promise<void>((r) => (settle = r)) });
    toggle(root, 'bob@example.com', 'gmail').click();
    await tick(3);
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'bob@example.com' };
    settle();
    await tick(4);
    expect(status(root)!.textContent?.trim()).toBe('Gmail for bob@example.com disconnected.');
    p.connections = [];
    await tick(3);
    expect(status(root)!.textContent?.trim()).toBe('Gmail for bob@example.com disconnected. The account is no longer listed.');
  });

  // UX F2 / local F4: the sentence claims nothing about the row, so it is spoken once, never flips on the
  // refresh, and never contradicts a row that is still listed (the same account gained Calendar meanwhile).
  it('says one sentence about the disconnect and keeps it when the rows refresh, even if the account stays', async () => {
    let settle!: () => void;
    const { p, root } = mountHub({ connections: BOB, ondisconnect: () => new Promise<void>((r) => (settle = r)) });
    toggle(root, 'bob@example.com', 'gmail').click();
    await tick(3);
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'bob@example.com' };
    settle();
    await tick(4);
    const said = status(root)!.textContent?.trim();
    expect(said).toBe('Gmail for bob@example.com disconnected.');
    p.connections = [conn({ id: 'b-cal', provider: 'google-cal', mailboxEmail: 'bob@example.com' })];
    await tick(3);
    expect(status(root)!.textContent?.trim()).toBe(said);
    expect(root.querySelector('[data-account="bob@example.com"]')).not.toBeNull();
  });
});

describe('QA F1: focus survives the table re-render (real browser)', () => {
  it('puts focus back again when it falls to <body> just after the restore', async () => {
    let settle!: () => void;
    const { p, root } = mountHub({ connections: [...ADA.slice(0, 1), ...BOB], ondisconnect: () => new Promise<void>((r) => (settle = r)) });
    toggle(root, 'ada@example.com', 'gmail').click();
    await tick(3);
    p.connections = BOB;
    settle();
    await tick(4);
    const aimed = document.activeElement as HTMLElement;
    expect(aimed.closest('[data-account]')?.getAttribute('data-account')).toBe('bob@example.com');
    aimed.blur(); // the re-render drops it
    expect(document.activeElement).toBe(document.body);
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).closest('[data-account]')?.getAttribute('data-account')).toBe('bob@example.com'));
  });
});

describe('local F2: the next action in the hub clears the last outcome', () => {
  it('does not bring the old disconnect result back after a connect fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => failureResponse({ googleConnect: { state: 'start-failed', provider: 'google-drive' } }));
    const { p, root } = mountHub();
    p.disconnectOutcome = { ok: true, provider: 'gmail', account: 'ada@example.com' };
    await tick(3);
    expect(status(root)!.textContent).toContain('disconnected');
    toggle(root, 'ada@example.com', 'google-drive').click();
    await vi.waitFor(() => expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true));
    await tick(4);
    expect(status(root)!.textContent?.trim()).toBe('');
  });
});

describe('item 3: a refused hint refreshes the page data', () => {
  it('re-reads the page after a failed connect, and not after a success', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => failureResponse({ googleConnect: { state: 'invalid-hint', provider: 'google-drive' } }));
    const { root } = mountHub();
    toggle(root, 'ada@example.com', 'google-drive').click();
    await vi.waitFor(() => expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1));
    resetNavigationCalls();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ type: 'redirect', status: 303, location: '/x' }), { status: 200 }));
    toggle(root, 'ada@example.com', 'google-drive').click();
    await tick(6);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(0);
  });

  const refusal = { state: 'invalid-hint', provider: 'google-cal' } as const;
  it('offers "Choose an account below" only while some account lacks the refused service', async () => {
    const { p, root } = mountHub({ connections: [...ADA.slice(0, 1), ...BOB], result: refusal });
    expect(root.querySelector('[data-testid="google-pick-another"]')).not.toBeNull();
    p.connections = ADA; // the refresh dropped bob: ada already holds Calendar
    await tick(2);
    expect(root.querySelector('[data-testid="google-pick-another"]')).toBeNull();
    expect(root.querySelector('[data-testid="google-connect-plain"]')).not.toBeNull();
  });

  it('says so when no listed account can be used, and keeps the plain connect', () => {
    const { root } = mountHub({ connections: ADA, result: refusal });
    const text = root.querySelector('[data-testid="google-connect-refusal"]')!.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Google could not continue with that account for Calendar. None of the accounts listed can be used for it, so continue without choosing one.');
    expect(root.querySelector('[data-testid="google-pick-another"]')).toBeNull();
  });

  it('keeps the short sentence while an eligible account exists', () => {
    const { root } = mountHub({ connections: [...ADA.slice(0, 1), ...BOB], result: refusal });
    const text = root.querySelector('[data-testid="google-connect-refusal"]')!.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Google could not continue with that account for Calendar.');
    expect(text).not.toContain('None of the accounts listed');
  });

  it('drops "Pick one from the list." when there is no list', () => {
    const { root } = mountHub({ connections: [], result: { state: 'unknown-account', provider: 'gmail' } });
    expect(root.querySelector('[data-testid="google-connect-refusal"]')!.textContent!.trim()).toBe('That account is not one you have connected here.');
    mounted!.unmount();
    const withRows = mountHub({ connections: ADA, result: { state: 'unknown-account', provider: 'gmail' } });
    expect(withRows.root.querySelector('[data-testid="google-connect-refusal"]')!.textContent).toContain('Pick one from the list.');
  });
});

describe('item 5: the Services column cannot be hidden', () => {
  it('offers no Columns menu: neither column may be hidden', () => {
    const { root } = mountHub();
    root.querySelector<HTMLButtonElement>('[data-testid="table-header-toggle"]')?.click();
    flushSync();
    expect(root.querySelector('[data-testid="table-header"]')).not.toBeNull();
    expect(root.querySelector('details')).toBeNull();
    expect(root.textContent).not.toContain('Columns');
  });
});

// portal#3039: a view saved while Services could still be hidden restores it visible. The stored sort is the
// positive control that the restore ran (both accounts would otherwise list Ada first), and tick(10) awaits
// ViewTabs' init chain (view list, active id, then applyView).
describe('portal#3039: a saved view never hides Services', () => {
  const KEY = 'org:integrations:google';
  afterEach(() => window.localStorage.clear());

  it('restores a stored services:false with Services visible, the sort applied, and nothing unsaved', async () => {
    const view = { sorting: [{ id: 'mailboxEmail', desc: true }], columnFilters: [], globalFilter: '', columnVisibility: { services: false }, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 25 } };
    window.localStorage.setItem(viewRecordsKey(KEY), JSON.stringify([{ id: 'v1', listKey: KEY, name: 'Old', isDefault: true, createdAt: 't', updatedAt: 't', view }]));
    window.localStorage.setItem(viewActiveKey(KEY), 'v1');
    const { root } = mountHub({ connections: [...ADA, ...BOB] });
    await tick(10);
    const rows = [...root.querySelectorAll<HTMLElement>('[data-account]')].map((r) => r.dataset.account);
    expect(rows[0]).toBe('bob@example.com');
    expect([...root.querySelectorAll('thead th')].map((th) => th.textContent?.replace(/[▲▼]/g, '').trim())).toEqual(['Account', 'Services']);
    expect(toggle(root, 'ada@example.com', 'gmail')).not.toBeNull();
    expect(root.querySelector('[title="Unsaved changes"]')).toBeNull();
    // Nothing is written back: the stored view still says what it said.
    expect(JSON.parse(window.localStorage.getItem(viewRecordsKey(KEY))!)[0].view.columnVisibility).toEqual({ services: false });
  });
});
