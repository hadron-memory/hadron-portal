import { afterEach, expect, it, vi } from 'vitest';
import Page from './+page.svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';

const placements = [
  { id: 'memory', type: 'memory-stats', span: 4, rowSpan: 1 },
  { id: 'activity', type: 'usage-activity', span: 6, rowSpan: 2 },
];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
async function show(data: Record<string, unknown>, search = '') {
  setStubPage(`http://localhost/app/dashboard${search}`);
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(5);
  return { ...m, props };
}
it('renders the shell before layout or widget data, without inventing zero counts', async () => {
  const layout = deferred<unknown>();
  const widgets = deferred<unknown>();
  const { target } = await show({ dashboard: layout.promise, widgetData: widgets.promise });
  expect(target.querySelector('h1')?.textContent).toContain('Dashboard');
  expect(target.textContent).toContain('Loading dashboard');
  expect(target.querySelector('[aria-label="Customize dashboard"]')).toBeNull();
  expect(target.textContent).toContain('Loading widget');
  expect(target.querySelector('.tabular-nums')).toBeNull();
});
it('keeps the saved widget layout loading, then shows a successful widget beside a failed one', async () => {
  const widgets = deferred<unknown>();
  const { target } = await show({ dashboard: Promise.resolve({ placements, loadFailed: false }), widgetData: widgets.promise });
  expect(target.textContent).toContain('Memory Stats');
  expect(target.textContent).toContain('Usage Activity');
  expect(target.querySelectorAll('[aria-busy=true]')).toHaveLength(2);
  expect(target.querySelector('[aria-label="Customize dashboard"]')).toBeNull();
  widgets.resolve({ data: { memory: { memoryCount: 7 } }, loadFailed: false });
  await tick(5);
  expect(target.querySelector('.tabular-nums')?.textContent).toBe('7');
  expect(target.querySelectorAll('[role=alert]')).toHaveLength(1);
  expect(target.textContent).toContain('Could not load this widget');
  expect(target.querySelector('[aria-busy=true]')).toBeNull();
});
it('renders a failed data read per widget and never falls back to zero', async () => {
  const { target } = await show({ dashboard: Promise.resolve({ placements, loadFailed: false }), widgetData: Promise.resolve({ data: {}, loadFailed: true }) });
  expect(target.querySelectorAll('[role=alert]')).toHaveLength(2);
  expect(target.querySelector('.tabular-nums')).toBeNull();
  expect(target.querySelector('[aria-label="Customize dashboard"]')).toBeNull();
});
it('reports layout failure within the already-rendered shell', async () => {
  const { target } = await show({ dashboard: Promise.resolve({ placements: [], loadFailed: true }), widgetData: Promise.resolve({ data: {}, loadFailed: false }) });
  expect(target.querySelector('h1')).not.toBeNull();
  expect(target.querySelector('[role=alert]')?.textContent).toContain('layout');
});
it('ignores a late widget answer from an earlier load', async () => {
  const old = deferred<unknown>();
  const dashboard = Promise.resolve({ placements: [placements[0]], loadFailed: false });
  const { target, props } = await show({ dashboard, widgetData: old.promise });
  props.data = { dashboard, widgetData: Promise.resolve({ data: { memory: { memoryCount: 12 } }, loadFailed: false }) };
  await tick(5);
  old.resolve({ data: { memory: { memoryCount: 999 } }, loadFailed: false });
  await tick(5);
  expect(target.querySelector('.tabular-nums')?.textContent).toBe('12');
});
it('does not render a departed load into a remounted Dashboard', async () => {
  const old = deferred<unknown>();
  const dashboard = Promise.resolve({ placements: [placements[0]], loadFailed: false });
  const first = await show({ dashboard, widgetData: old.promise });
  first.unmount();
  const next = await show({ dashboard, widgetData: Promise.resolve({ data: { memory: { memoryCount: 42 } }, loadFailed: false }) });
  old.resolve({ data: { memory: { memoryCount: 999 } }, loadFailed: false });
  await tick(5);
  expect(first.target.isConnected).toBe(false);
  expect(first.target.textContent).not.toContain('999');
  expect(next.target.querySelector('.tabular-nums')?.textContent).toBe('42');
});

// portal#1247: an open editor owns its unsaved working copy, so its lifetime
// must not hang off the layout promise a route invalidation replaces.
const saved = () => ({ placements, loadFailed: false });
const widgetData = () => Promise.resolve({ data: { memory: { memoryCount: 7 } }, loadFailed: false });
const form = (target: HTMLElement) => target.querySelector('form[action="?/saveLayout"]') as HTMLFormElement | null;
const payload = (target: HTMLElement) => (form(target)!.querySelector('input[name=widgets]') as HTMLInputElement).value;
async function editWithDraft() {
  const page = await show({ dashboard: Promise.resolve(saved()), widgetData: widgetData() });
  (page.target.querySelector('[aria-label="Customize dashboard"]') as HTMLButtonElement).click();
  await tick(5);
  const width = page.target.querySelector('select[id^="span-"]') as HTMLSelectElement;
  width.value = '8';
  width.dispatchEvent(new Event('change', { bubbles: true }));
  await tick(5);
  const node = form(page.target)!;
  const draft = payload(page.target);
  expect(JSON.parse(draft)[0].span).toBe(8);
  return { ...page, node, draft };
}
it('keeps the open editor and its unsaved draft while a replacement layout is pending', async () => {
  const { target, props, node, draft } = await editWithDraft();
  const next = deferred<unknown>();
  props.data = { dashboard: next.promise, widgetData: widgetData() };
  await tick(5);
  expect(form(target)).toBe(node);
  expect(payload(target)).toBe(draft);
  next.resolve({ placements: [placements[1]], loadFailed: false });
  await tick(5);
  expect(form(target)).toBe(node);
  expect(payload(target)).toBe(draft);
});
it('keeps the open editor and its unsaved draft when the replacement layout fails', async () => {
  const { target, props, node, draft } = await editWithDraft();
  const next = deferred<unknown>();
  props.data = { dashboard: next.promise, widgetData: widgetData() };
  await tick(5);
  next.resolve({ placements: [], loadFailed: true });
  await tick(5);
  expect(form(target)).toBe(node);
  expect(payload(target)).toBe(draft);
  expect(target.textContent).not.toContain('Could not load your dashboard layout');
});
it('Cancel discards the draft and reopening starts from the latest successful layout', async () => {
  const { target, props } = await editWithDraft();
  props.data = { dashboard: Promise.resolve({ placements: [placements[1]], loadFailed: false }), widgetData: widgetData() };
  await tick(5);
  vi.stubGlobal('confirm', () => true);
  const cancel = [...target.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Cancel')!;
  cancel.click();
  await tick(5);
  vi.unstubAllGlobals();
  expect(form(target)).toBeNull();
  (target.querySelector('[aria-label="Customize dashboard"]') as HTMLButtonElement).click();
  await tick(5);
  expect(JSON.parse(payload(target)).map((w: { id: string }) => w.id)).toEqual(['activity']);
});
it('a successful Save exits the editor', async () => {
  const { target, node } = await editWithDraft();
  await submitEnhancedWithResult(node, { type: 'success', status: 200, data: {} });
  await tick(5);
  expect(form(target)).toBeNull();
  expect(target.querySelector('[aria-label="Customize dashboard"]')).not.toBeNull();
});
it('never offers the editor while the first layout is pending or failed', async () => {
  const pending = await show({ dashboard: deferred<unknown>().promise, widgetData: widgetData() });
  expect(pending.target.querySelector('[aria-label="Customize dashboard"]')).toBeNull();
  expect(form(pending.target)).toBeNull();
  const failed = await show({ dashboard: Promise.resolve({ placements: [], loadFailed: true }), widgetData: widgetData() });
  expect(failed.target.querySelector('[aria-label="Customize dashboard"]')).toBeNull();
  expect(form(failed.target)).toBeNull();
});

const settled = { dashboard: Promise.resolve({ placements, loadFailed: false }), widgetData: Promise.resolve({ data: { memory: { memoryCount: 7 } }, loadFailed: false }) };
const banner = (target: HTMLElement) => target.querySelector<HTMLElement>('[data-testid=exchange-error]');
it('#2997: shows the labelled error and the reference for a known code', async () => {
  const { target } = await show(settled, '?exchangeError=server_error&ref=abc-123');
  const b = banner(target)!;
  expect(b.getAttribute('role')).toBe('alert');
  expect(b.textContent).not.toContain('server_error');
  expect(b.textContent).toContain('Reference: abc-123');
  expect(b.querySelector('[data-testid=exchange-reference]')?.textContent?.trim()).toBe('Reference: abc-123');
  expect(b.querySelector('a')).toBeNull();
});
it('#2997: an unknown code shows the generic line and echoes nothing', async () => {
  const { target } = await show(settled, '?exchangeError=%3Cb%3Eevil%3C%2Fb%3E&ref=abc-123');
  const b = banner(target)!;
  expect(b.textContent).not.toContain('evil');
  expect(b.querySelector('b')).toBeNull();
  expect(b.textContent).toContain('Reference: abc-123');
});
it('#2997: a ref without exchangeError shows nothing', async () => {
  const { target } = await show(settled, '?ref=abc-123');
  expect(banner(target)).toBeNull();
  expect(target.textContent).not.toContain('abc-123');
});
it.each(['?exchangeError=server_error&ref=a_b', `?exchangeError=server_error&ref=${'a'.repeat(65)}`, '?exchangeError=server_error&ref=a&ref=b'])(
  '#2997: an invalid ref (%s) shows the error without a reference and is not echoed', async (search) => {
    const { target } = await show(settled, search);
    expect(banner(target)).not.toBeNull();
    expect(target.querySelector('[data-testid=exchange-reference]')).toBeNull();
    expect(target.textContent).not.toMatch(/a_b|aaaaaaaaaa/);
  });
it('#2997: no params leaves the dashboard unchanged', async () => {
  const { target } = await show(settled);
  expect(banner(target)).toBeNull();
  expect(target.querySelector('.tabular-nums')?.textContent).toBe('7');
});
it('#2997: the banner shows while layout and widgets are pending, dismisses, and leaves the widgets alone', async () => {
  const layout = deferred<unknown>();
  const widgets = deferred<unknown>();
  const { target } = await show({ dashboard: layout.promise, widgetData: widgets.promise }, '?exchangeError=access_denied');
  expect(banner(target)).not.toBeNull();
  expect(target.textContent).toContain('Loading dashboard');
  layout.resolve({ placements, loadFailed: false });
  widgets.resolve({ data: { memory: { memoryCount: 7 } }, loadFailed: false });
  await tick(5);
  expect(target.querySelector('.tabular-nums')?.textContent).toBe('7');
  expect(banner(target)).not.toBeNull();
  target.querySelector<HTMLButtonElement>('[data-testid=exchange-error] button')!.click();
  await tick(3);
  expect(banner(target)).toBeNull();
  expect(target.querySelector('.tabular-nums')?.textContent).toBe('7');
});
