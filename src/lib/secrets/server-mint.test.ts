/**
 * portal#2582, re-pointed by portal#2722: the portal no longer composes the revisit link; it copies the server's
 * `SecretChangeRequest.ceremonyUrl`. This pin ties the origin check to a RECORDED copy of the shape the server mints,
 * so a change to the pin's path prefix cannot silently refuse the server's own link. It cannot see the server change.
 */
import { describe, expect, it } from 'vitest';
import { safeCeremonyUrl } from './staged';
import { recordedServerMint, SERVER_REQUEST_IDS } from '$lib/test/fixtures/server-secret-change-mint';

const ORIGINS = ['https://hadron.example', 'https://hadronmemory.com', 'http://localhost:4000'];
const CASES = ORIGINS.flatMap((origin) => SERVER_REQUEST_IDS.map((id) => ({ origin, id })));

describe('the pin accepts the recorded server mint (portal#2582, #2722)', () => {
  // Kills: the fixture's path or shape, or staged.ts's '/secret-changes/' prefix, changing alone.
  it.each(CASES)('the recorded mint on $origin for request $id passes, byte for byte', ({ origin, id }) => {
    expect(safeCeremonyUrl(recordedServerMint(origin, id), origin)).toBe(recordedServerMint(origin, id));
  });
});
