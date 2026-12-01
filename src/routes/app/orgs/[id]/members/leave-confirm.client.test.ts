import { afterEach, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { addOrgMemberSchema, impersonateMemberSchema, inviteMemberSchema, leaveOrgSchema, removeOrgMemberSchema, updateOrgMemberSchema } from './schema';
vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

it.each([false, true])('leave confirmation %s controls request', async (accepted) => {
  setStubPage('https://example.test/app/orgs/o1/members', { id: 'o1' });
  const [addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm] = await Promise.all(
    [addOrgMemberSchema, updateOrgMemberSchema, removeOrgMemberSchema, leaveOrgSchema, impersonateMemberSchema, inviteMemberSchema].map(schema => superValidate(zod4(schema as never), { errors: false })),
  );
  const member = (id: string, role: string) => ({ role, user: { id, name: id, handle: id, email: null, githubUsername: null, avatarUrl: null } });
  mounted = mountComponent(Page as never, {
    data: {
      org: { id: 'o1', name: 'Acme', members: [member('me', 'ADMIN'), member('other', 'OWNER')] },
      currentUserId: 'me', isImpersonating: false, users: [],
      addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const form = mounted.target.querySelector<HTMLFormElement>('form[action="?/leave"]')!;
  expect(form).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  form.requestSubmit();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  if (accepted) {
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  } else {
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchSpy).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled).toBe(false));
    confirm.mockReturnValue(true);
    form.requestSubmit();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('?/leave');
  }
});
