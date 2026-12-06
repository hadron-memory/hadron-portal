/**
 * portal#2396 — the Google connect hub's pure rules: which rows are Google,
 * which are the caller's, and which address may ever ride as an account hint.
 * Ruling 0156: the hint comes from the caller's OWN live connections in THIS org.
 */
import { describe, expect, it } from 'vitest';
import {
  GOOGLE_SERVICES,
  groupGoogleAccounts,
  heldAccountHint,
  isGoogleProvider,
  isInvalidAccountHintRefusal,
  disconnectConfirmText,
  HUB_COLUMN_WIDTHS,
  HUB_CELL_CHROME,
  eligibleAccounts,
  type GoogleAccountRow,
  type GoogleProvider,
} from './google-hub';

const ctx = { orgId: 'org-1', userId: 'u1' };
function row(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'c1', organizationId: 'org-1', userId: 'u1', provider: 'gmail',
    mailboxEmail: 'ada@example.com', displayName: null, syncEnabled: true,
    syncStatus: 'OK', lastSyncAt: null, lastError: null, createdAt: '', updatedAt: '',
    ...over,
  } as never;
}

describe('isGoogleProvider', () => {
  it('accepts exactly the three Google providers', () => {
    expect(GOOGLE_SERVICES.map((s) => s.provider)).toEqual(['gmail', 'google-cal', 'google-drive']);
    for (const p of ['gmail', 'google-cal', 'google-drive']) expect(isGoogleProvider(p)).toBe(true);
    for (const p of ['ms-exchange', 'google', '', 'GMAIL']) expect(isGoogleProvider(p)).toBe(false);
  });
});

describe('groupGoogleAccounts', () => {
  it('groups the caller\'s Google rows by mailboxEmail, one slot per service', () => {
    const rows = groupGoogleAccounts([
      row({ id: 'a', provider: 'gmail' }),
      row({ id: 'b', provider: 'google-cal' }),
      row({ id: 'c', provider: 'gmail', mailboxEmail: 'bob@example.com' }),
    ], ctx);
    expect(rows.map((r) => r.mailboxEmail)).toEqual(['ada@example.com', 'bob@example.com']);
    expect(rows[0].services['gmail']?.id).toBe('a');
    expect(rows[0].services['google-cal']?.id).toBe('b');
    expect(rows[0].services['google-drive']).toBeUndefined();
  });

  it('leaves out Microsoft rows, other members\' rows and other orgs\' rows', () => {
    const rows = groupGoogleAccounts([
      row({ provider: 'ms-exchange' }),
      row({ userId: 'someone-else', mailboxEmail: 'eve@example.com' }),
      row({ organizationId: 'org-2', mailboxEmail: 'other@example.com' }),
    ], ctx);
    expect(rows).toEqual([]);
  });
});

describe('heldAccountHint', () => {
  const held = [row({ mailboxEmail: 'ada@example.com' })];
  it('returns the held row\'s own address for an exact match', () => {
    expect(heldAccountHint(held, ctx, 'ada@example.com')).toBe('ada@example.com');
  });
  it('is null for an empty request (a plain connect)', () => {
    for (const v of [undefined, null, '', '   ']) expect(heldAccountHint(held, ctx, v)).toBeNull();
  });
  it('refuses a well-formed address nobody held', () => {
    expect(heldAccountHint(held, ctx, 'new@example.com')).toBe(false);
  });
  it('refuses another member\'s address, another org\'s address and a non-Google row', () => {
    const rows = [
      row({ userId: 'x', mailboxEmail: 'eve@example.com' }),
      row({ organizationId: 'org-2', mailboxEmail: 'other@example.com' }),
      row({ provider: 'ms-exchange', mailboxEmail: 'ms@example.com' }),
    ];
    for (const a of ['eve@example.com', 'other@example.com', 'ms@example.com']) {
      expect(heldAccountHint(rows, ctx, a)).toBe(false);
    }
  });
});

describe('isInvalidAccountHintRefusal', () => {
  it('matches only a 400 whose body error is invalid_account_hint', () => {
    expect(isInvalidAccountHintRefusal(400, { error: 'invalid_account_hint' })).toBe(true);
    expect(isInvalidAccountHintRefusal(400, { error: 'other' })).toBe(false);
    expect(isInvalidAccountHintRefusal(403, { error: 'invalid_account_hint' })).toBe(false);
    expect(isInvalidAccountHintRefusal(400, null)).toBe(false);
  });
});

describe('disconnectConfirmText', () => {
  it('names the Google service and address, never Microsoft', () => {
    expect(disconnectConfirmText(row({ provider: 'google-cal' }))).toBe('Disconnect Calendar for ada@example.com?');
    expect(disconnectConfirmText(row({ provider: 'gmail' }))).not.toMatch(/Microsoft/);
  });
  it('keeps the Microsoft wording for a Microsoft row or an unknown id', () => {
    expect(disconnectConfirmText(row({ provider: 'ms-exchange' }))).toBe('Disconnect this Microsoft account?');
    expect(disconnectConfirmText(undefined)).toBe('Disconnect this Microsoft account?');
  });
});

describe('HUB_COLUMN_WIDTHS', () => {
  // QA measured the hub's scroller at 272px on a 390px phone (portal#3006), and a
  // table wider than that hides content behind a scroll. DataTable cells add
  // px-4 and a 1px border (33px) around their content, which George's probe found.
  it('keeps the whole table inside a 272px phone scroller', () => {
    expect(HUB_COLUMN_WIDTHS.account + HUB_COLUMN_WIDTHS.services).toBeLessThanOrEqual(272);
  });
  it('leaves the Services cell room for a 44px switch beside its longest label', () => {
    const content = HUB_COLUMN_WIDTHS.services - HUB_CELL_CHROME;
    expect(content).toBeGreaterThanOrEqual(44 + 8 + 56);
  });
});

describe('eligibleAccounts (portal#3028)', () => {
  const acct = (mailboxEmail: string, ...have: GoogleProvider[]): GoogleAccountRow => ({
    mailboxEmail, services: Object.fromEntries(have.map((p) => [p, { id: p } as never])),
  });
  it('is the rows that lack the service, in order', () => {
    const rows = [acct('a@x.co', 'gmail'), acct('b@x.co', 'gmail', 'google-cal'), acct('c@x.co')];
    expect(eligibleAccounts(rows, 'google-cal').map((r) => r.mailboxEmail)).toEqual(['a@x.co', 'c@x.co']);
    expect(eligibleAccounts(rows, 'gmail').map((r) => r.mailboxEmail)).toEqual(['c@x.co']);
    expect(eligibleAccounts([], 'gmail')).toEqual([]);
    expect(eligibleAccounts(rows.slice(0, 2), 'gmail')).toEqual([]);
  });
});
