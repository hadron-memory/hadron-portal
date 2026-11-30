/**
 * portal#2637: what the Add memory dialog offers in a user-owned App. The owner (canCreate true) and a member who is not the
 * owner (canCreate false, the server lists their own classes) are both offered choosing an existing memory, which is the same
 * picker an organization App has; the member is offered their own memory and never the app-owned "Create a new memory".
 */
import { describe, it, expect } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { attachAppMemorySchema, createOwnAppMemorySchema } from './schema';
import AppMemories from './AppMemories.svelte';

async function props(extra: Record<string, unknown>) {
  const attachForm = await superValidate({}, zod4(attachAppMemorySchema), { id: 'attachAppMemory:a', errors: false });
  const ownForm = await superValidate({}, zod4(createOwnAppMemorySchema), { id: 'createOwnAppMemory:a', errors: false });
  return { memories: [], appId: 'a', agentId: 'ag1', hasAgent: true, attachForm, ownForm, result: null, ...extra } as never;
}
async function dialogOf(extra: Record<string, unknown>) {
  const m = mountComponent(AppMemories as never, await props(extra));
  (m.target.querySelector('[data-testid=app-memory-add]') as HTMLElement).click();
  await tick();
  const dialog = m.target.querySelector('[data-testid=app-memory-add-dialog]') as HTMLElement;
  return { m, text: dialog.textContent ?? '', own: [...dialog.querySelectorAll('[data-testid^=app-memory-own-]')].map(b => b.getAttribute('data-testid')) };
}

describe('portal#2637 the Add memory dialog in a user-owned App', () => {
  it('a member who is not the owner is offered choosing an existing memory and their own, and no app-owned create', async () => {
    const { m, text, own } = await dialogOf({ canCreate: false, ownClasses: ['personal', 'private'] });
    try {
      expect(text).toContain('Choose an existing memory');
      expect(own).toEqual(['app-memory-own-personal', 'app-memory-own-private']);
      expect(text).not.toContain('Create a new memory');
    } finally { m.unmount(); }
  });
  it('the owner is offered the app-owned create, choosing an existing memory and their own', async () => {
    const { m, text, own } = await dialogOf({ canCreate: true, ownClasses: ['personal'] });
    try {
      expect(text).toContain('Choose an existing memory');
      expect(text).toContain('Create a new memory');
      expect(own).toEqual(['app-memory-own-personal']);
    } finally { m.unmount(); }
  });
  it('a member holding both kinds is still offered choosing an existing memory, and no create', async () => {
    const { m, text, own } = await dialogOf({ canCreate: false, ownClasses: [] });
    try {
      expect(text).toContain('Choose an existing memory');
      expect(own).toEqual([]);
      expect(text).not.toContain('Create a new memory');
    } finally { m.unmount(); }
  });
});
