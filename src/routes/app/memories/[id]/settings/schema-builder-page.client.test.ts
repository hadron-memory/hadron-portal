/**
 * #2836 blind review: the builder inside the real settings page. The component
 * tests prove the builder; these prove what reaches the field that is saved and
 * that the Advanced JSON disclosure survives an invalid intermediate state.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';
import Page from './+page.svelte';

// #2896: keep Kit's real submit listener so Save/Remove schema reach fetch.
vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  resetStubPage();
  vi.restoreAllMocks();
});

async function mountPage(schema: unknown) {
  const graph = settingsGraph({ class: 'personal', organizationId: null, userId: OWNER_ID, urn: 'hrn:mem:owner:personal', schema } as never);
  const forms = await settingsForms(graph);
  const props = reactiveProps<Record<string, unknown>>({
    data: {
      graph, user: OWNER, ownerUserId: OWNER_ID, owner: OWNER, org: null, allOrgs: [],
      canWriteMemory: true, canManageMemory: true, impersonation: null,
      roleConfigAvailable: true, transferCanDelete: false, ...forms,
    } as never,
    form: null as never,
  });
  setStubPage('http://localhost/app/memories/mem-1/settings', { id: 'mem-1' });
  page.update((current) => ({ ...current, data: props.data as Record<string, unknown> }));
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  return mounted.target;
}

const fire = (el: Element, type: string) => {
  el.dispatchEvent(new Event(type, { bubbles: true }));
  flushSync();
};
const click = (root: ParentNode, label: string) => {
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
  flushSync();
};
const section = (root: HTMLElement) => root.querySelector('form[action="?/updateSchema"]') as HTMLFormElement;

describe('schema builder inside the settings page (#2836)', () => {
  it('sequential form edits all reach the submitted schemaJson', async () => {
    const root = await mountPage(null);
    const form = section(root);
    const type = (label: string, value: string) => {
      const input = form.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = value;
      fire(input, 'input');
    };
    type('Collection name', 'competitor');
    click(form, 'Add collection');
    type('Field name', 'name');
    click(form, 'Add field');
    const box = form.querySelector<HTMLInputElement>('input[aria-label="name is required"]')!;
    box.checked = true;
    fire(box, 'change');
    const submitted = (form.querySelector('#schemaJson') as HTMLTextAreaElement).value;
    expect(JSON.parse(submitted)).toEqual({ objectTypes: { competitor: { fields: { name: { type: 'text', required: true } } } } });
    expect(submitted).toBe(JSON.stringify(JSON.parse(submitted), null, 2));
  });

  it('the form payload carries the built schema with Advanced JSON closed, and a final removal sends the clear', async () => {
    const root = await mountPage({ objectTypes: { a: { fields: { x: { type: 'text' } } } } });
    const form = section(root);
    expect((form.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    const box = form.querySelector<HTMLInputElement>('input[aria-label="x is required"]')!;
    box.checked = true;
    fire(box, 'change');
    expect(JSON.parse(String(new FormData(form).get('schemaJson'))).objectTypes.a.fields.x.required).toBe(true);
    form.querySelector<HTMLButtonElement>('button[aria-label="Remove collection a"]')!.click();
    flushSync();
    expect(new FormData(form).get('schemaJson')).toBe('');
  });

  it('Advanced JSON stays open while the text passes through an invalid state', async () => {
    const root = await mountPage({ objectTypes: { a: { fields: { x: { type: 'text' } } } } });
    const details = section(root).querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    details.open = true;
    fire(details, 'toggle');
    const area = section(root).querySelector('#schemaJson') as HTMLTextAreaElement;
    area.value = '{';
    fire(area, 'input');
    expect(details.open).toBe(true);
    area.value = '{"objectTypes":{"a":{"fields":{"x":{"type":"text"}}}}}';
    fire(area, 'input');
    await tick(3);
    expect(details.open).toBe(true);
  });

  it('opens by itself for text the form cannot show, and the form says why', async () => {
    const root = await mountPage({ objectTypes: { a: { fields: { x: { type: 'text', values: [1] } } } } });
    const form = section(root);
    expect((form.querySelector('details') as HTMLDetailsElement).open).toBe(true);
    expect(form.textContent).toContain('not a schema the form can show');
  });

  describe('a real submit through Kit (#2896)', () => {
    const stubFetch = () => vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    const bodyOf = (spy: ReturnType<typeof stubFetch>, i = 0) => {
      const body = (spy.mock.calls[i][1] as RequestInit).body as FormData;
      return String(body.get('schemaJson'));
    };

    it('Save sends one ?/updateSchema request carrying the built schema', async () => {
      const root = await mountPage(null);
      const form = section(root);
      const fetchSpy = stubFetch();
      const type = (label: string, value: string) => {
        const input = form.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        input.value = value;
        fire(input, 'input');
      };
      type('Collection name', 'competitor');
      click(form, 'Add collection');
      type('Field name', 'name');
      click(form, 'Add field');
      const box = form.querySelector<HTMLInputElement>('input[aria-label="name is required"]')!;
      box.checked = true;
      fire(box, 'change');
      click(form, 'Save schema');
      await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      expect(String(fetchSpy.mock.calls[0][0])).toContain('?/updateSchema');
      expect(bodyOf(fetchSpy)).toBe(JSON.stringify({ objectTypes: { competitor: { fields: { name: { type: 'text', required: true } } } } }, null, 2));
    });

    it('the first Save of a clear sends nothing and asks first', async () => {
      const root = await mountPage({ objectTypes: { a: { fields: { x: { type: 'text' } } } } });
      const form = section(root);
      const fetchSpy = stubFetch();
      form.querySelector<HTMLButtonElement>('button[aria-label="Remove collection a"]')!.click();
      flushSync();
      click(form, 'Save schema');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(form.textContent).toContain("Remove this memory's schema?");
    });

    it('Remove schema then sends exactly one request with an empty schemaJson', async () => {
      const root = await mountPage({ objectTypes: { a: { fields: { x: { type: 'text' } } } } });
      const form = section(root);
      const fetchSpy = stubFetch();
      form.querySelector<HTMLButtonElement>('button[aria-label="Remove collection a"]')!.click();
      flushSync();
      click(form, 'Save schema');
      expect(fetchSpy).not.toHaveBeenCalled();
      click(form, 'Remove schema');
      await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      expect(String(fetchSpy.mock.calls[0][0])).toContain('?/updateSchema');
      expect(bodyOf(fetchSpy)).toBe('');
    });
  });
});
