/**
 * portal#2396 — what the hub renders: one row per account (the address once),
 * one toggle per service, hints only from held rows, and one actionable state
 * for a refused hint. Server render: the hub has no lifecycle of its own.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));
import Hub from './GoogleConnectHub.svelte';

function conn(over: Record<string, unknown>) {
  return {
    id: 'c', organizationId: 'org-1', userId: 'u1', provider: 'gmail',
    mailboxEmail: 'ada@example.com', displayName: null, syncEnabled: true,
    syncStatus: 'OK', lastSyncAt: null, lastError: null, createdAt: '', updatedAt: '', ...over,
  };
}
function html(props: Record<string, unknown>) {
  const props0 = { orgId: 'org-1', userId: 'u1', connections: [], ondisconnect: () => {}, ...props };
  return render(Hub, { props: props0 as never }).body;
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('GoogleConnectHub', () => {
  it('with no connection offers three plain connects and no hint input', () => {
    const out = html({});
    expect(out).toContain('data-testid="google-hub-empty"');
    expect(count(out, /data-testid="google-connect-new"/g)).toBe(3);
    expect(out).not.toContain('name="account"');
    expect(out).not.toMatch(/type="(text|email)"/);
  });

  it('shows each account once, with a toggle per service in its true state', () => {
    const out = html({
      connections: [
        conn({ id: 'a', provider: 'gmail' }),
        conn({ id: 'b', provider: 'google-cal' }),
        conn({ id: 'x', provider: 'ms-exchange', mailboxEmail: 'ms@example.com' }),
        conn({ id: 'y', userId: 'other', mailboxEmail: 'eve@example.com' }),
      ],
    });
    expect(count(out, /data-testid="google-account-row"/g)).toBe(1);
    expect(count(out, /data-connected="true"/g)).toBe(2);
    expect(count(out, /data-connected="false"/g)).toBe(1);
    expect(out).not.toContain('ms@example.com');
    expect(out).not.toContain('eve@example.com');
    // The only hint a form can carry is the held row's address, on the unconnected toggle.
    expect(count(out, /name="account" value="ada@example\.com"/g)).toBe(1);
  });

  it('renders a refused hint as one actionable state with no raw body', () => {
    const out = html({ result: { state: 'invalid-hint', provider: 'google-drive' } });
    expect(out).toContain('data-testid="google-connect-refusal"');
    expect(out).toContain('Connect without choosing an account');
    expect(out).toContain('Pick another account');
    expect(out).not.toContain('invalid_account_hint');
    // The plain-connect form names the service and carries no account.
    const plain = out.split('data-testid="google-connect-refusal"')[1].split('</form>')[0];
    expect(plain).toContain('name="provider" value="google-drive"');
    expect(plain).not.toContain('name="account"');
  });

  it('renders a generic state for any other failure', () => {
    for (const state of ['start-failed', 'unreachable', 'unknown-account']) {
      const out = html({ result: { state, provider: 'gmail' } });
      expect(out).toContain(`data-state="${state}"`);
      expect(out).not.toContain('google-connect-plain');
    }
  });
});
