/**
 * portal#2751: the three command pages and the API keys forms name an `onError`. A POST that never got an
 * answer must show that form's own unknown-outcome copy, never the transport text, and the form must submit
 * again. A merge and a key mint are creates (the person checks the result first); the rest are safe to repeat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults, kitAppliedResults } from '$lib/test/stubs/app-forms';
import AccessCheck from './commands/access-check/+page.svelte';
import MergeMemory from './commands/merge-memory/+page.svelte';
import MergeNode from './commands/merge-node/+page.svelte';
import { accessCheckSchema } from './commands/access-check/schema';
import { mergeMemorySchema } from './commands/merge-memory/schema';
import { mergeNodeSchema } from './commands/merge-node/schema';
import ApiKeys from './account/api-keys/+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './account/api-keys/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  document.body.replaceChildren();
  resetStubPage();
  resetKitAppliedResults();
  resetNavigationGuards();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const validated = (schema: unknown, data: Record<string, unknown> = {}) => superValidate(data as never, zod4(schema as never), { errors: false });

async function mountCommand(Page: unknown, schema: unknown, prefill: Record<string, unknown>) {
  setStubPage('https://example.test/app/commands/x');
  return mountComponent(Page as never, { data: { prefill, form: await validated(schema, prefill) }, form: null } as never) as Mounted<Record<string, unknown>>;
}

async function mountApiKeys() {
  setStubPage('https://example.test/app/account/api-keys');
  return mountComponent(ApiKeys as never, {
    data: {
      keys: [{ id: 'live', keyPreview: 'pvlive', label: 'ci', createdAt: '2026-10-28T00:00:00Z', lastUsedAt: null, revokedAt: null, hiddenAt: null, issuedVia: 'portal' }],
      includeHidden: false, deleteTarget: null,
      form: await validated(createUserApiKeySchema), revokeForm: await validated(revokeUserApiKeySchema, { id: 'live' }),
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function openRevoke(root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('[data-key-id="live"] button[aria-haspopup="menu"]')!.click();
  await tick(2);
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.trim() === 'Revoke')!.click();
  await tick(3);
  flushSync();
}

const cases: ReadonlyArray<readonly [string, () => Promise<Mounted<Record<string, unknown>>>, string, string, ((root: HTMLElement) => Promise<void>)?]> = [
  ['access check', () => mountCommand(AccessCheck, accessCheckSchema, { user: 'ada', resource: 'hrn:mem:acme.com:docs' }), 'form[action="?/run"]', "We couldn't confirm that the access check ran. You can try again."],
  ['merge memory', () => mountCommand(MergeMemory, mergeMemorySchema, { source: 'a', target: 'b', include: [], deleteSourceMem: false }), 'form[action="?/run"]', "We couldn't confirm that the merge was created. Check the target memory before you try again"],
  ['merge node', () => mountCommand(MergeNode, mergeNodeSchema, { source: 'a', target: 'b', include: [], deleteSource: false }), 'form[action="?/run"]', "We couldn't confirm that the merge was created. Check the target node before you try again"],
  ['api keys: create', mountApiKeys, 'form[action="?/create"]', "We couldn't confirm that the API key was created. Check the keys on this page before you try again"],
  ['api keys: revoke', mountApiKeys, 'form[action="?/revoke"]', "We couldn't confirm that the key was revoked. You can try again.", openRevoke],
];

describe('a command or API key form whose POST fails at the network layer', () => {
  for (const [name, mount, selector, copy, before] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      const m = await mount();
      mounted.push(m);
      await tick(4);
      flushSync();
      await before?.(m.target);
      const form = document.querySelector<HTMLFormElement>(selector)!;
      expect(form).not.toBeNull();
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(document.body.textContent).toContain(copy);
      expect(document.body.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});

describe('the API keys page with two forms that both fail', () => {
  it('a revoke failure shows its own copy after a create failure, and the create copy stays', async () => {
    const m = await mountApiKeys();
    mounted.push(m);
    await tick(4);
    flushSync();
    await submitEnhancedWithResult(document.querySelector<HTMLFormElement>('form[action="?/create"]')!, networkFailure()).catch(() => {});
    await tick(3);
    await openRevoke(m.target);
    await submitEnhancedWithResult(document.querySelector<HTMLFormElement>('form[action="?/revoke"]')!, networkFailure()).catch(() => {});
    await tick(3);
    expect(document.body.textContent).toContain("We couldn't confirm that the key was revoked.");
    expect(document.body.textContent).toContain("We couldn't confirm that the API key was created.");
  });
});

describe('an answered action failure', () => {
  it('is applied as an answer, never routed to onError, so the unconfirmed copy stays hidden', async () => {
    const m = await mountApiKeys();
    mounted.push(m);
    await tick(4);
    flushSync();
    const answered = await validated(createUserApiKeySchema);
    const result = { type: 'failure', status: 500, data: { form: { ...answered, valid: false, posted: true, message: { type: 'error', text: 'Could not mint API key.' } } } };
    await submitEnhancedWithResult(document.querySelector<HTMLFormElement>('form[action="?/create"]')!, result as never);
    await tick(3);
    expect(kitAppliedResults).toHaveLength(1);
    expect(document.body.textContent).not.toContain("We couldn't confirm");
  });
});
