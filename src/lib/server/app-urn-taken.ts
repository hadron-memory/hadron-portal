import { extractGqlErrorCode, gqlErrorTextForBranching } from '$lib/server/gqlError';

/**
 * portal#3040: whether a createApp failure says the supplied App URN is taken.
 * Both createApp surfaces (/app/apps/new and the org agent install page) share
 * this one matcher so the two cannot drift (#1397).
 *
 * `APP_URN_TAKEN` (hadron-server#6188) is judged on the code alone. The older
 * answer was a bare `CONFLICT`, which is not specific to the URN, so it still
 * needs the server's app-URN sentence; an uncoded Error quoting the phrase is
 * not a collision. Drop the CONFLICT branch once the server answers the code.
 */
export function isTakenAppUrn(e: unknown): boolean {
  const code = extractGqlErrorCode(e);
  if (code === 'APP_URN_TAKEN') return true;
  return code === 'CONFLICT' && /\bapp with URN\b.*already exists/i.test(gqlErrorTextForBranching(e, ['CONFLICT']));
}
