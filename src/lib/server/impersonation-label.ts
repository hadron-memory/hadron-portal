/**
 * portal#3131 — the label loaders hand their page as `impersonating`: null outside a support session.
 *
 * The impersonation token carries no name (hooks.server.ts builds `locals.user` from it), so this asks `me`,
 * which under that token is the person being viewed. Only name and handle are selected. Not read from the app
 * layout's `parent()` data because the App page's tab endpoint runs these loaders without one.
 */
import { impersonationName, type NamedPerson } from '$lib/impersonation-label';
import { gqlClient } from '$lib/server/api';
import { IMPERSONATED_IDENTITY_QUERY } from '$lib/server/queries';

/** One read per request: several App panels ask in the same load. */
const reads = new WeakMap<App.Locals, Promise<string>>();

export async function impersonationLabel(locals: App.Locals): Promise<string | null> {
  if (!locals.impersonation) return null;
  let read = reads.get(locals);
  if (!read) {
    read = readLabel(locals.token);
    reads.set(locals, read);
  }
  return read;
}

async function readLabel(token: string | null): Promise<string> {
  try {
    const data = await gqlClient(token).request<{ me: NamedPerson | null }>(IMPERSONATED_IDENTITY_QUERY);
    return impersonationName(data.me);
  } catch {
    // The error is not logged: a ClientError carries the request headers, the bearer token among them.
    console.warn('[impersonation-label] `me` failed; the viewed person is left unnamed.');
    return impersonationName(null);
  }
}
