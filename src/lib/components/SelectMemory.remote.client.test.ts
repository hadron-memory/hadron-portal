/**
 * portal#2690 — the remote-mode picker (the Add memory search): the click on a stale row, how a stale or busy row looks,
 * what a screen reader is told about paging and loading, and the footer going through t().
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import SelectMemory from './SelectMemory.svelte';
import { clearDictionary, dictionary } from '$lib/test/i18n-dictionary';
import { resultsIn } from '$lib/i18n/select-memory-strings';

vi.mock('$lib/i18n/t', async (importOriginal) =>
  (await import('$lib/test/i18n-dictionary')).withDictionary(await importOriginal()));

const memories = [
  { id: 'm1', name: 'Atlas KB', urn: 'hrn:mem:acme.com:atlas', visibility: 'PRIVATE' },
  { id: 'm2', name: 'Boreas KB', urn: 'hrn:mem:acme.com:boreas', visibility: null },
];

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); clearDictionary(); vi.useRealTimers(); });

function open(remoteExtra: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const onselect = vi.fn();
  const onquery = vi.fn();
  const onpage = vi.fn();
  const remote = { total: 25, pageSize: 10, loading: false, error: null, onquery, onpage, onretry: () => {}, ...remoteExtra };
  const props = reactiveProps<Record<string, unknown>>({ memories, onselect, open: true, remote, ...extra });
  mounted.push(mountComponent(SelectMemory as never, props as never) as Mounted<Record<string, unknown>>);
  flushSync();
  return { onselect, onquery, onpage, props, remote: props.remote as typeof remote };
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const row = (name: string) => document.querySelector<HTMLButtonElement>(`[aria-label="Select ${name}"]`)!;
const footerText = () => dialog().querySelector('.border-t')!.textContent ?? '';

describe('SelectMemory remote: a click on a stale row attaches nothing', () => {
  it('while a read is in flight the click is ignored and the picker stays open', () => {
    const { onselect } = open({ loading: true });
    row('Atlas KB').click(); flushSync();
    expect(onselect).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });
  it('during the debounce after a keystroke the click is ignored, and a settled click picks', () => {
    vi.useFakeTimers();
    const { onselect, onquery, props, remote } = open();
    const input = dialog().querySelector('input')!;
    input.value = 'bor'; input.dispatchEvent(new Event('input', { bubbles: true })); flushSync();
    row('Atlas KB').click(); flushSync();
    expect(onselect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300); flushSync();
    expect(onquery).toHaveBeenCalledWith('bor');
    // The host's read has settled with the new rows: now a click picks.
    props.remote = { ...remote, loading: false }; props.memories = [memories[1]]; flushSync();
    row('Boreas KB').click(); flushSync();
    expect(onselect).toHaveBeenCalledOnce();
    expect(onselect.mock.calls[0][0]).toMatchObject({ id: 'm2' });
  });
  it('a settled row picks', () => {
    const { onselect } = open();
    row('Atlas KB').click(); flushSync();
    expect(onselect).toHaveBeenCalledOnce();
  });
});

describe('SelectMemory remote: a stale row looks disabled', () => {
  it('reads dimmed with no hover or active colour while loading, and normal when settled', () => {
    const { props, remote } = open({ loading: true });
    const stale = row('Atlas KB');
    expect(stale.getAttribute('aria-disabled')).toBe('true');
    expect(stale.classList.contains('opacity-50')).toBe(true);
    expect(stale.classList.contains('cursor-not-allowed')).toBe(true);
    expect(stale.className).not.toContain('hover:bg-indigo-600');
    props.remote = { ...remote, loading: false }; flushSync();
    const settled = row('Atlas KB');
    expect(settled.classList.contains('opacity-50')).toBe(false);
    expect(settled.className).toContain('hover:bg-indigo-600');
  });
});

describe('SelectMemory remote: what a screen reader is told', () => {
  it('marks the results region aria-busy only while a read is in flight', () => {
    const { props, remote } = open({ loading: true });
    const region = () => dialog().querySelector('[aria-busy]');
    expect(region()?.getAttribute('aria-busy')).toBe('true');
    props.remote = { ...remote, loading: false }; flushSync();
    expect(region()?.getAttribute('aria-busy') ?? 'false').not.toBe('true');
  });
  it('keeps every live region outside the aria-busy subtree, so loading is still announced', () => {
    open({ loading: true });
    const busy = dialog().querySelector('[aria-busy="true"]')!;
    expect(busy).toBeTruthy();
    expect(busy.querySelector('[role=status]')).toBeNull();
  });
  it('still announces Loading… on a first load with no rows', () => {
    open({ loading: true }, { memories: [] });
    expect(dialog().querySelector('[aria-busy="true"]')?.querySelector('[role=status]') ?? null).toBeNull();
    expect(Array.from(dialog().querySelectorAll('[role=status]')).some((r) => r.textContent?.includes('Loading'))).toBe(true);
  });
  it('announces the page in a status region that stays mounted as the page changes', () => {
    const { props, remote } = open();
    const region = Array.from(dialog().querySelectorAll('[role=status]')).find((r) => r.textContent?.includes('Page 1 of 3'))!;
    expect(region).toBeTruthy();
    (dialog().querySelector('.border-t')!.querySelectorAll('button')[1] as HTMLButtonElement).click(); flushSync();
    props.remote = { ...remote }; flushSync();
    expect(region.isConnected).toBe(true);
    expect(region.textContent).toContain('Page 2 of 3');
  });
});

describe('SelectMemory remote: the footer and the empty state go through t()', () => {
  it('shows the English copy unchanged', () => {
    open();
    expect(footerText()).toContain('25 results · Page 1 of 3');
    expect(footerText()).toContain('← Previous');
    expect(footerText()).toContain('Next →');
  });
  it('uses the singular for one result', () => {
    open({ total: 1 }, { memories: [memories[0]] });
    expect(footerText()).toContain('1 result · Page 1 of 1');
  });
  it('shows a locale entry for the count, page, summary order and buttons', () => {
    dictionary['select-memory.results-other'] = '{n} Treffer';
    dictionary['select-memory.page'] = 'Seite {page} von {pages}';
    dictionary['select-memory.summary'] = '{page} — {results}';
    dictionary['select-memory.previous'] = '← Zurück';
    dictionary['select-memory.next'] = 'Weiter →';
    open();
    expect(footerText()).toContain('Seite 1 von 3 — 25 Treffer');
    expect(footerText()).toContain('← Zurück');
    expect(footerText()).toContain('Weiter →');
  });
  it('shows a locale entry for the empty state', () => {
    dictionary['select-memory.empty'] = 'Keine Speicher gefunden.';
    open({ total: 0 }, { memories: [] });
    expect(dialog().textContent).toContain('Keine Speicher gefunden.');
  });
  it('the count takes the plural category of the locale it is asked for, not English', () => {
    dictionary['select-memory.results-few'] = '{n} wyniki';
    dictionary['select-memory.results-many'] = '{n} wyników';
    dictionary['select-memory.results-one'] = '{n} wynik';
    expect(resultsIn('pl', 3)).toBe('3 wyniki');
    expect(resultsIn('pl', 5)).toBe('5 wyników');
    expect(resultsIn('pl', 1)).toBe('1 wynik');
    // An untranslated category falls back to English for n, whatever the locale's own rules say.
    clearDictionary();
    expect(resultsIn('pl', 3)).toBe('3 results');
    expect(resultsIn('pl', 1)).toBe('1 result');
  });
  it('local mode shares the same strings', () => {
    dictionary['select-memory.previous'] = '← Zurück';
    const props = reactiveProps<Record<string, unknown>>({ memories, onselect: () => {}, open: true });
    mounted.push(mountComponent(SelectMemory as never, props as never) as Mounted<Record<string, unknown>>);
    flushSync();
    expect(footerText()).toContain('← Zurück');
    expect(dialog().querySelector('.border-t [role=status]')).toBeNull();
  });
});
