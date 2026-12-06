/**
 * portal#2396 — the Google connect hub's pure rules.
 *
 * The core (hadron-server#2948) accepts an `accountHint` only when it equals
 * the `mailboxEmail` of a live Google connection the caller holds in that org
 * (ruling 0156: own connections only) and answers every other value with one
 * `400 invalid_account_hint`. The portal therefore never lets a user type an
 * address: the only hint it can send is one `heldAccountHint` returns from rows
 * it already loaded for this org and this caller.
 */
import type { ExchangeConnection } from '$lib/types';

export const GOOGLE_SERVICES = [
  { provider: 'gmail', label: 'Gmail' },
  { provider: 'google-cal', label: 'Calendar' },
  { provider: 'google-drive', label: 'Drive' },
] as const;

export type GoogleProvider = (typeof GOOGLE_SERVICES)[number]['provider'];

export function isGoogleProvider(value: string): value is GoogleProvider {
  return GOOGLE_SERVICES.some((s) => s.provider === value);
}

export interface HubContext {
  orgId: string;
  userId: string;
}

export interface GoogleAccountRow {
  mailboxEmail: string;
  services: Partial<Record<GoogleProvider, ExchangeConnection>>;
}

function ownGoogleRows(conns: readonly ExchangeConnection[], ctx: HubContext): ExchangeConnection[] {
  return conns.filter(
    (c) => c.organizationId === ctx.orgId && c.userId === ctx.userId && isGoogleProvider(c.provider),
  );
}

/** The caller's Google connections in this org, one row per authenticated address. */
export function groupGoogleAccounts(
  conns: readonly ExchangeConnection[],
  ctx: HubContext,
): GoogleAccountRow[] {
  const byAddress = new Map<string, GoogleAccountRow>();
  for (const c of ownGoogleRows(conns, ctx)) {
    let row = byAddress.get(c.mailboxEmail);
    if (!row) {
      row = { mailboxEmail: c.mailboxEmail, services: {} };
      byAddress.set(c.mailboxEmail, row);
    }
    row.services[c.provider as GoogleProvider] = c;
  }
  return [...byAddress.values()].sort((a, b) => a.mailboxEmail.localeCompare(b.mailboxEmail));
}

/**
 * The accounts a refused service could still be turned on for: the listed rows that do not hold it.
 * Display only (portal#3028): the action re-derives the hint from the caller's own rows and the server
 * stays the judge (ruling 0156), so this never decides what is sent.
 */
export function eligibleAccounts(rows: readonly GoogleAccountRow[], provider: GoogleProvider): GoogleAccountRow[] {
  return rows.filter((r) => !r.services[provider]);
}

/**
 * The hint to send for a requested account: the held row's own address, `null`
 * when no account was requested (a plain connect), or `false` when the request
 * names an address the caller does not hold (refuse; never forward it).
 */
export function heldAccountHint(
  conns: readonly ExchangeConnection[],
  ctx: HubContext,
  requested: string | null | undefined,
): string | null | false {
  const want = (requested ?? '').trim();
  if (!want) return null;
  const held = ownGoogleRows(conns, ctx).find((c) => c.mailboxEmail === want);
  return held ? held.mailboxEmail : false;
}

/** The core's one typed refusal for any bad hint, whatever the cause. */
export function isInvalidAccountHintRefusal(status: number, body: unknown): boolean {
  return status === 400
    && typeof body === 'object' && body !== null
    && (body as { error?: unknown }).error === 'invalid_account_hint';
}

/** What the `connectGoogle` action reports when it does not redirect. */
export type GoogleConnectState = 'invalid-hint' | 'unknown-account' | 'start-failed' | 'unreachable';
export interface GoogleConnectResult {
  state: GoogleConnectState;
  provider: GoogleProvider | null;
}

/** What the page learned from the confirmed disconnect it ran for the hub (portal#3028). */
export interface GoogleDisconnectOutcome {
  ok: boolean;
  /** The request got no answer, so the server may or may not have disconnected it (portal#3028 blind F1). */
  unconfirmed?: boolean;
  provider: GoogleProvider;
  account: string;
}

/** The confirm text for a disconnect: a Google row names its service and address. */
export function disconnectConfirmText(conn: ExchangeConnection | undefined): string {
  if (conn && isGoogleProvider(conn.provider)) {
    const service = GOOGLE_SERVICES.find((s) => s.provider === conn.provider)!.label;
    return `Disconnect ${service} for ${conn.mailboxEmail}?`;
  }
  return 'Disconnect this Microsoft account?';
}

/**
 * Column widths in px. The table must fit the 272px scroller QA measured on a 390px
 * phone, and DataTable draws every cell with px-4 and a 1px border (HUB_CELL_CHROME)
 * around its content, so a width is its content plus that.
 */
export const HUB_COLUMN_WIDTHS = { account: 120, services: 148 } as const;
export const HUB_CELL_CHROME = 33;
