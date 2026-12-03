/**
 * portal#2967 — hadron-server#5993: a complete URN with a trailing `@<instance>` is refused with the typed code
 * `FEDERATION_NOT_SUPPORTED` before any lookup (hrn:node:hadronmemory.com:specs:cor:urn:010:02, whose Built note says
 * such a reference is never read as a miss or as a malformed one). The code name is Proposed there, so a ruling may
 * rename it: this constant is the one place to change.
 *
 * Every surface that shows this refusal uses `federationNotSupportedCopy`, so no site writes a sentence of its own.
 */
import { t } from '$lib/i18n/t';

export const FEDERATION_NOT_SUPPORTED = 'FEDERATION_NOT_SUPPORTED';

export const isFederationRefusal = (code: string | null | undefined): boolean => code === FEDERATION_NOT_SUPPORTED;

export const federationNotSupportedCopy = (): string =>
  t('errors.federationNotSupported', 'References to another Hadron server are not supported yet.');
