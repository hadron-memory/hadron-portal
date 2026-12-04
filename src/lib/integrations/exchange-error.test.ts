import { describe, expect, it } from 'vitest';
import { EXCHANGE_ERROR_CODES, exchangeErrorLabel } from './exchange-error';

// The server's own list: STABLE_PROVIDER_ERRORS in hadron-server src/integrations/mailboxConnect.ts, plus the two codes
// it sets itself (`not_authorized`, `provider_error`). `server_error` is in both.
const SERVER_CODES = [
  'server_error', 'not_authorized', 'provider_error',
  'access_denied', 'invalid_request', 'unauthorized_client', 'unsupported_response_type', 'invalid_scope',
  'temporarily_unavailable', 'interaction_required', 'login_required', 'consent_required',
];

describe('exchangeErrorLabel', () => {
  it('knows every code the server sends', () => {
    expect([...EXCHANGE_ERROR_CODES].sort()).toEqual([...SERVER_CODES].sort());
  });
  it('gives each known code its own label, never the code itself', () => {
    const labels = SERVER_CODES.map(c => exchangeErrorLabel(c));
    expect(new Set(labels).size).toBe(SERVER_CODES.length);
    SERVER_CODES.forEach((c, i) => expect(labels[i]).not.toContain(c));
  });
  it('shows one generic line for an unknown value and echoes nothing of it', () => {
    const generic = exchangeErrorLabel('anything_else');
    expect(generic).toBeTruthy();
    expect(exchangeErrorLabel('<b>x</b> hello')).toBe(generic);
    expect(generic).not.toContain('anything_else');
    expect(SERVER_CODES.map(c => exchangeErrorLabel(c))).not.toContain(generic);
  });
  it('treats inherited property names as unknown', () => {
    expect(exchangeErrorLabel('constructor')).toBe(exchangeErrorLabel('anything_else'));
    expect(exchangeErrorLabel('__proto__')).toBe(exchangeErrorLabel('anything_else'));
  });
  it('returns null when there is no error', () => {
    expect(exchangeErrorLabel(null)).toBeNull();
    expect(exchangeErrorLabel('')).toBeNull();
  });
});
