/** hadron-portal#2837: who is offered Validate on the Info tab, and what the report says. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

const dataFor = (id: string, role: 'ADMIN' | 'MEMBER' = 'ADMIN') => ({
  graph: { id, urn: `hrn:mem:acme.com:${id}`, name: id, class: 'knowledge', visibility: 'ORGANIZATION', organizationId: 'org-1', tags: [], agent: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-02T00:00:00Z' },
  user: { id: 'u1', roles: [] },
  org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com', members: [{ id: 'm', role, user: { id: 'u1' } }] },
  orgReadFailed: false, canManageMemory: role === 'ADMIN', canWriteMemory: true, impersonation: null,
  ownerAttribution: null, personalAccess: null, nodesOff: true,
});
async function mountOn(form: unknown = null, role: 'ADMIN' | 'MEMBER' = 'ADMIN', id = 'mem-A') {
  setStubPage(`http://localhost/app/memories/${id}/info`, { id });
  const props = reactiveProps<Record<string, unknown>>({ data: dataFor(id, role), form });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return { ...m, props };
}
const f = (kind: string, n: number) => ({ kind, nodeId: `id${n}`, nodeLoc: `loc-${n}`, nodeUrn: `hrn:node:a.com:m:loc-${n}`, detail: `detail <b>${n}</b>` });
const view = (over: Record<string, unknown> = {}) => ({ validation: { ok: true, nodesChecked: 3, problems: [], declarations: [], totalProblems: 0, totalDeclarations: 0, truncated: false, skipped: [], ...over } });
const q = (t: HTMLElement, id: string) => t.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const formOf = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/validate"]');

describe('memory Info Validate (#2837)', () => {
  it('offers the action to an org admin', async () => {
    const { target } = await mountOn();
    expect(formOf(target)?.querySelector('button')?.textContent?.trim()).toBe('Validate');
    expect(q(target, 'validation-verdict')).toBeNull();
  });

  // Eden, 2026-11-30: the server serves validateMemory to any reader (its node-content
  // read gate), so the portal offers it to everyone who reaches the page.
  it('offers the action to a reader who is neither owner nor org admin', async () => {
    const { target } = await mountOn(null, 'MEMBER');
    expect(formOf(target)?.querySelector('button')?.textContent?.trim()).toBe('Validate');
  });

  it('says healthy only on ok', async () => {
    const { target } = await mountOn(view());
    expect(q(target, 'validation-verdict')?.textContent).toContain('Healthy');
    expect(q(target, 'validation-verdict')?.textContent).not.toContain('Not healthy');
  });

  it('a skipped check with no findings is not healthy, and is named with its reason', async () => {
    const { target } = await mountOn(view({ ok: false, skipped: [{ check: 'STALE_ABSTRACT', reason: 'Memory is encrypted' }] }));
    expect(q(target, 'validation-verdict')?.textContent).toContain('Not healthy');
    expect(q(target, 'validation-skipped')?.textContent).toContain('Stale abstract');
    expect(q(target, 'validation-skipped')?.textContent).toContain('Memory is encrypted');
  });

  it('lists problems and declarations in separate sections, with kind, URN and escaped detail', async () => {
    const { target } = await mountOn(view({ ok: false, problems: [f('SCHEMA', 1)], declarations: [f('INDEX_TRUNCATED', 2)], totalProblems: 1, totalDeclarations: 1 }));
    const problems = q(target, 'validation-problems')!;
    const declarations = q(target, 'validation-declarations')!;
    expect(problems.textContent).toContain('Schema violation');
    expect(problems.textContent).toContain('detail <b>1</b>');
    // The URN chip itself, not the node link that also reads `loc-1`.
    expect(problems.textContent).toContain('a.com:m:loc-1');
    expect(problems.querySelector('a')?.textContent).not.toContain('a.com');
    expect(problems.textContent).not.toContain('loc-2');
    expect(declarations.textContent).toContain('Index truncated');
    expect(declarations.textContent).toContain('loc-2');
    expect(declarations.textContent).not.toContain('loc-1');
    expect(problems.querySelector('a')?.getAttribute('href')).toBe('/app/memories/mem-A/nodes/id1');
  });

  it('a capped list reads N of the true total', async () => {
    const { target } = await mountOn(view({ ok: false, truncated: true, problems: [f('SCHEMA', 1), f('SPARSE', 2)], totalProblems: 1500, totalDeclarations: 4 }));
    const text = q(target, 'validation-truncated')?.textContent ?? '';
    expect(text).toContain('2 of 1500 problems');
    expect(text).toContain('0 of 4 declarations');
  });

  it('a complete list says nothing about a cap', async () => {
    const { target } = await mountOn(view({ ok: false, problems: [f('SCHEMA', 1)], totalProblems: 1 }));
    expect(q(target, 'validation-truncated')).toBeNull();
  });

  it("shows the server's refusal and no report", async () => {
    const { target } = await mountOn({ validationError: 'Memory not found: mem-A' });
    expect(target.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Memory not found: mem-A');
    expect(q(target, 'validation-verdict')).toBeNull();
  });

  it("A's pending scan does not disable B's button, and A's late result is not applied to B", async () => {
    const applied: unknown[] = [];
    const { target, props } = await mountOn();
    const a = await submitEnhancedDeferred(formOf(target)!, { update: async (o) => { applied.push(o); } });
    await settle();
    expect(formOf(target)!.querySelector('button')!.disabled).toBe(true);
    props.data = dataFor('mem-B');
    await settle();
    expect(formOf(target)!.querySelector('button')!.disabled).toBe(false);
    await a.finish({ type: 'success', status: 200, data: {} });
    await settle();
    expect(applied).toEqual([]);
  });

  it('a result that arrives after the reader left the tab is not applied', async () => {
    const applied: unknown[] = [];
    const m = await mountOn();
    const a = await submitEnhancedDeferred(formOf(m.target)!, { update: async (o) => { applied.push(o); } });
    mounted.pop()!.unmount();
    await a.finish({ type: 'success', status: 200, data: {} });
    await settle();
    expect(applied).toEqual([]);
  });

  it('the refusal lands in an alert region that was already there', async () => {
    const { target, props } = await mountOn();
    const region = q(target, 'validation-error-region');
    expect(region?.getAttribute('role')).toBe('alert');
    // display:none would take the empty region out of the accessibility tree, so
    // the error would arrive with the region instead of inside it.
    expect(region?.className).not.toMatch(/(^|[\s:])(hidden|invisible)(\s|$)/);
    expect(region?.textContent?.trim()).toBe('');
    props.form = { validationError: 'Memory not found: mem-A' };
    await settle();
    expect(q(target, 'validation-error-region')).toBe(region);
    expect(region?.textContent?.trim()).toBe('Memory not found: mem-A');
  });

  it('control: a result for the memory on screen is applied without reloading the page data', async () => {
    const applied: unknown[] = [];
    const { target } = await mountOn();
    const a = await submitEnhancedDeferred(formOf(target)!, { update: async (o) => { applied.push(o); } });
    await a.finish({ type: 'success', status: 200, data: {} });
    await settle();
    expect(applied).toEqual([{ reset: false, invalidateAll: false }]);
  });
});
