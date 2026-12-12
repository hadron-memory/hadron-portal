/**
 * portal#3131 — how a support session names the person being viewed: their name, else `@handle`, else neutral
 * words. Never an email or an account id.
 *
 * The answer is never empty, and that is load-bearing: pages read the same string as "this session is read-only"
 * (`{#if impersonating}`), so an empty one would offer write controls.
 */
import { t } from '$lib/i18n/t';

export type NamedPerson = { name?: string | null; handle?: string | null };

export function impersonationName(person: NamedPerson | null | undefined): string {
  const name = person?.name?.trim();
  if (name) return name;
  const handle = person?.handle?.trim();
  return handle ? `@${handle}` : t('impersonation.another-user', 'another user');
}
