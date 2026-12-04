/**
 * The error a failed mailbox connect puts in `exchangeError` (hadron-server src/integrations/mailboxConnect.ts, #2997).
 *
 * The value arrives in the URL, so anyone who builds a link chooses it. It is therefore never printed: it selects one
 * label from this fixed table, and any value not in the table gets ONE generic line. The codes are the server's
 * STABLE_PROVIDER_ERRORS (RFC 6749 §4.1.2.1 and OIDC) plus the two it sets itself, `not_authorized` and `provider_error`.
 */
import { t } from '$lib/i18n/t';

const LABELS = {
  server_error: (): string => t('exchange.error.server_error', 'Something went wrong on our side while connecting your mailbox.'),
  not_authorized: (): string => t('exchange.error.not_authorized', 'You are not allowed to connect this mailbox.'),
  provider_error: (): string => t('exchange.error.provider_error', 'Your mail provider reported a problem while connecting.'),
  access_denied: (): string => t('exchange.error.access_denied', 'Access was denied, so the mailbox was not connected.'),
  invalid_request: (): string => t('exchange.error.invalid_request', 'Your mail provider rejected the connection request.'),
  unauthorized_client: (): string => t('exchange.error.unauthorized_client', 'Your mail provider does not allow this connection.'),
  unsupported_response_type: (): string => t('exchange.error.unsupported_response_type', 'Your mail provider does not support this kind of connection.'),
  invalid_scope: (): string => t('exchange.error.invalid_scope', 'Your mail provider did not accept the requested access.'),
  temporarily_unavailable: (): string => t('exchange.error.temporarily_unavailable', 'Your mail provider is temporarily unavailable.'),
  interaction_required: (): string => t('exchange.error.interaction_required', 'Your mail provider needs you to take another step before connecting.'),
  login_required: (): string => t('exchange.error.login_required', 'Your mail provider needs you to sign in before connecting.'),
  consent_required: (): string => t('exchange.error.consent_required', 'Your mail provider needs your consent before connecting.'),
} satisfies Record<string, () => string>;

export const EXCHANGE_ERROR_CODES: readonly string[] = Object.keys(LABELS);

const generic = (): string => t('exchange.error.generic', 'The mailbox could not be connected.');

/** The label for `exchangeError`, or null when there is no error. An unknown value gets the generic line. */
export function exchangeErrorLabel(code: string | null): string | null {
  if (!code) return null;
  return Object.hasOwn(LABELS, code) ? LABELS[code as keyof typeof LABELS]() : generic();
}
