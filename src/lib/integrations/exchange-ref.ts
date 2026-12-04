/**
 * The correlation id (`ref`) the server may add to a failed mailbox-connect redirect (#2887).
 *
 * It arrives in the URL, so anyone who builds a link chooses it. It is shown only when `exchangeError` is present,
 * `ref` appears exactly once, and the whole value is one opaque token of 1 to 64 letters, digits or hyphens.
 * Anything else returns null and the caller adds nothing. No UUID shape is required: hrn:node:hadronmemory.com:specs:cor:api:260:01 leaves the
 * id's form tunable, and the portal reads no meaning from it.
 */
const PLAUSIBLE_REF = /^[A-Za-z0-9-]{1,64}$/;

export function exchangeReference(params: URLSearchParams): string | null {
  if (!params.get('exchangeError')) return null;
  const refs = params.getAll('ref');
  if (refs.length !== 1) return null;
  return PLAUSIBLE_REF.test(refs[0]) ? refs[0] : null;
}
