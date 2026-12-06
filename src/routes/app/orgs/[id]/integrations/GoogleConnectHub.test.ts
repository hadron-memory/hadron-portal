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
    const out = html({ connections: [conn({ id: 'a' })], result: { state: 'invalid-hint', provider: 'google-drive' } });
    expect(out).toContain('data-testid="google-connect-refusal"');
    expect(out).toContain('Connect without choosing an account');
    expect(out).toContain('Choose an account below');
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

  it('lists every account, not just the first page', () => {
    const connections = Array.from({ length: 60 }, (_, i) => conn({ id: `c${i}`, mailboxEmail: `u${String(i).padStart(2, '0')}@example.com` }));
    expect(count(html({ connections }), /data-testid="google-account-row"/g)).toBe(60);
  });

  it('gives every switch a 24px target and a visible boundary', () => {
    const out = html({ connections: [conn({ id: 'a' })] });
    expect(out).toMatch(/data-testid="google-toggle"[^>]*class="[^"]*\bh-6\b[^"]*\bborder\b/);
  });

  it('names the service in a refusal and does not promise a picker it lacks', () => {
    const out = html({ connections: [conn({ id: 'a' })], result: { state: 'invalid-hint', provider: 'google-drive' } });
    expect(out).toContain('Drive');
    expect(out).not.toContain('Pick another account');
    expect(out).toContain('Choose an account below');
  });

  it('gives each connect-another button a verb for a screen reader', () => {
    const out = html({ connections: [conn({ id: 'a' })] });
    expect(out).toContain('aria-label="Connect Gmail with another Google account"');
  });

  // portal#3028: nothing is dimmed or disabled until a request runs, and then only the switch being changed
  // (GoogleConnectHub.client.test.ts); a server render has no request in flight.
  it('renders every switch enabled and idle', () => {
    const out = html({ connections: [conn({ id: 'a' })] });
    expect(out).not.toMatch(/data-testid="google-toggle"[^>]*\sdisabled/);
    expect(out).not.toMatch(/aria-disabled="/);
    expect(out).not.toMatch(/aria-busy="true"/);
  });

  it('keeps one accessible name per switch, whatever its state', () => {
    const out = html({ connections: [conn({ id: 'a' })] });
    const labels = [...out.matchAll(/aria-label="([^"]*)"[^>]*data-testid="google-toggle"|data-testid="google-toggle"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1] ?? m[2]);
    expect(labels).toContain('Gmail for ada@example.com');
    expect(labels).toContain('Calendar for ada@example.com');
    expect(labels.some((l) => /^(Connect|Disconnect)\b/.test(l))).toBe(false);
  });

  it('lists every account however many there are', () => {
    const connections = Array.from({ length: 1001 }, (_, i) => conn({ id: `c${i}`, mailboxEmail: `u${String(i).padStart(4, '0')}@example.com` }));
    expect(count(html({ connections }), /data-testid="google-account-row"/g)).toBe(1001);
  });

  it('labels each switch with its service name in the row, not in a squeezed header', () => {
    const out = html({ connections: [conn({ id: 'a' })] });
    expect(count(out, /data-testid="google-service-label"/g)).toBe(3);
    for (const name of ['Gmail', 'Calendar', 'Drive']) expect(out).toContain(`>${name}</span>`);
    expect(out).not.toMatch(/<th[^>]*>[^<]*Calendar/);
  });
});
