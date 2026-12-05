import { describe, expect, it } from 'vitest';
import { parseSyncReport, syncOutcomeMessage } from './sync-report';
const at = '2026-10-26T01:02:03.000Z';
const entry = { kind: 'held_move', loc: 'docs:new', fromLoc: 'docs:old', code: 'MOVE_HELD' };
const report = (over: Record<string, unknown> = {}) => JSON.stringify({ version: 1, outcome: 'partial', recordedAt: at, entries: [entry], ...over });
const attestationCodes = ['AUTHORING_ATTESTATION_MISSING', 'AUTHORING_ATTESTATION_WRONG_TASK', 'AUTHORING_ATTESTATION_STALE', 'AUTHOR_TASK_BROKEN'] as const;
describe('stored sync report', () => {
  it.each(['partial', 'unknown', 'failed'])('accepts %s without guessing clean', (outcome) => {
    const raw = report({ outcome, ...(outcome === 'failed' ? { entries: [], code: 'SYNC_FAILED' } : {}) });
    expect(parseSyncReport(raw, 'OK', at).state).toBe(outcome);
    expect(syncOutcomeMessage({ lastSyncReport: raw, syncStatus: 'OK', lastSyncedAt: at }).text).not.toBe('Memory synced.');
  });

  // #3017: renamed from PROTECTED_DECISION with no alias, hrn:node:hadronmemory.com:specs:cor:int:010:01.
  it.each([1, 2, 3, 4])('reads a v%i protected PROTECTED_QUESTION entry with its loc and code', (version) => {
    const entries = [{ kind: 'protected', loc: 'questions:q1', code: 'PROTECTED_QUESTION' }];
    expect(parseSyncReport(report({ version, entries }), 'OK', at)).toEqual({ state: 'partial', recordedAt: at, entries });
  });
  it.each([1, 2, 3, 4])('reads a stored v%i PROTECTED_DECISION report as unavailable, never clean', (version) => {
    const entries = [{ kind: 'protected', loc: 'questions:q1', code: 'PROTECTED_DECISION' }];
    expect(parseSyncReport(report({ version, entries }), 'OK', at)).toEqual({ state: 'unavailable', entries: [] });
  });

  describe('#1783 reviewed report versions', () => {
    it.each(attestationCodes)('accepts v2 with %s beside a v1 entry, using the server fixture shape', (code) => {
      const entries = [
        { kind: 'attestation_refused', loc: 'a', code },
        { kind: 'protected', loc: 'z', code: 'PROTECTED_LOC' },
      ];
      expect(parseSyncReport(report({ version: 2, entries }), 'OK', at)).toEqual({ state: 'partial', recordedAt: at, entries });
    });

    it.each(attestationCodes)('keeps v1 closed against attestation_refused with %s', (code) => {
      const raw = report({ entries: [{ kind: 'attestation_refused', loc: 'a', code }] });
      expect(parseSyncReport(raw, 'OK', at).state).toBe('unavailable');
    });

    it.each([
      ['an unknown kind', { kind: 'future_kind', loc: 'a', code: 'AUTHORING_ATTESTATION_MISSING' }],
      ['an unknown code', { kind: 'attestation_refused', loc: 'a', code: 'OTHER' }],
      ['a code from another kind', { kind: 'attestation_refused', loc: 'a', code: 'MOVE_HELD' }],
      ['an attestation code on a v1 kind', { kind: 'protected', loc: 'a', code: 'AUTHORING_ATTESTATION_MISSING' }],
    ])('rejects v2 with %s', (_name, bad) => {
      expect(parseSyncReport(report({ version: 2, entries: [entry, bad] }), 'OK', at).state).toBe('unavailable');
    });
  });

  describe('#2882 committed report versions 3 and 4 (cor:int:010:01)', () => {
    const oversize = { kind: 'oversize', loc: 'docs:big', code: 'NODE_CONTENT_TOO_LARGE' };
    const reserved = { kind: 'reserved_key', loc: 'docs:keyed', code: 'JSON_KEY_RESERVED' };
    it('reads a committed v3 report with an oversize entry beside v1 and v2 kinds', () => {
      const entries = [oversize, entry, { kind: 'attestation_refused', loc: 'a', code: 'AUTHOR_TASK_BROKEN' }];
      expect(parseSyncReport(report({ version: 3, entries }), 'OK', at)).toEqual({ state: 'partial', recordedAt: at, entries });
    });
    it('reads a committed v3 report whose outcome is unknown', () => {
      expect(parseSyncReport(report({ version: 3, outcome: 'unknown', entries: [oversize] }), 'OK', at)).toEqual({ state: 'unknown', recordedAt: at, entries: [oversize] });
    });
    it('reads a committed v4 report with a reserved_key entry and keeps loc and code only', () => {
      const entries = [reserved, oversize, entry];
      expect(parseSyncReport(report({ version: 4, entries }), 'OK', at)).toEqual({ state: 'partial', recordedAt: at, entries });
    });
    it('never projects a key path or value from a reserved_key entry', () => {
      const raw = report({ version: 4, entries: [{ ...reserved, path: 'data.$secret', value: 'VALUE_SECRET', keyPath: 'a.b.$c' }] });
      const view = parseSyncReport(raw, 'OK', at);
      expect(view.entries).toEqual([reserved]);
      expect(JSON.stringify(view)).not.toMatch(/\$secret|VALUE_SECRET|a\.b/);
    });
    it('drops a supplied fromLoc from a reserved_key entry but keeps a move origin on other kinds', () => {
      const raw = report({ version: 4, entries: [{ ...reserved, fromLoc: 'VALUE_SECRET' }, entry, { ...oversize, fromLoc: 'docs:was' }] });
      expect(parseSyncReport(raw, 'OK', at).entries).toEqual([reserved, entry, { ...oversize, fromLoc: 'docs:was' }]);
      expect(JSON.stringify(parseSyncReport(raw, 'OK', at))).not.toContain('VALUE_SECRET');
    });
    it('treats a failed v4 owner-limit report as unavailable, since the server writes that code in v3', () => {
      expect(parseSyncReport(report({ version: 4, outcome: 'failed', code: 'OWNER_LIMIT_REACHED', entries: [] }), 'ERROR', null).state).toBe('unavailable');
    });
    it('keeps each kind inside the version that introduced it', () => {
      for (const version of [1, 2]) expect(parseSyncReport(report({ version, entries: [oversize] }), 'OK', at).state).toBe('unavailable');
      for (const version of [1, 2, 3]) expect(parseSyncReport(report({ version, entries: [reserved] }), 'OK', at).state).toBe('unavailable');
    });
    it.each([
      ['oversize with another kind\'s code', { ...oversize, code: 'JSON_KEY_RESERVED' }],
      ['reserved_key with another kind\'s code', { ...reserved, code: 'NODE_CONTENT_TOO_LARGE' }],
      ['reserved_key with an unknown code', { ...reserved, code: 'OTHER' }],
    ])('rejects v4 with %s', (_name, bad) => {
      expect(parseSyncReport(report({ version: 4, entries: [entry, bad] }), 'OK', at).state).toBe('unavailable');
    });
    it('shows an unknown future version as unavailable', () => {
      expect(parseSyncReport(report({ version: 5, entries: [reserved] }), 'OK', at).state).toBe('unavailable');
    });
    it('keeps a failed v3 report as the limit report only, and a failed v4 report unavailable', () => {
      expect(parseSyncReport(report({ version: 3, outcome: 'failed', code: 'OWNER_LIMIT_REACHED', entries: [] }), 'ERROR', null)).toMatchObject({ state: 'failed', code: 'OWNER_LIMIT_REACHED' });
      expect(parseSyncReport(report({ version: 3, outcome: 'failed', code: 'SYNC_FAILED', entries: [] }), 'ERROR', null).state).toBe('unavailable');
      expect(parseSyncReport(report({ version: 4, outcome: 'failed', code: 'SYNC_FAILED', entries: [] }), 'ERROR', null).state).toBe('unavailable');
    });
  });

  it('only explicit null plus completed metadata is clean', () => {
    expect(parseSyncReport(null, 'OK', at).state).toBe('clean');
    expect(parseSyncReport(null, 'PENDING', null).state).toBe('not_synced');
    expect(parseSyncReport(undefined, 'OK', at).state).toBe('unavailable');
    expect(parseSyncReport(null, 'OK', 'bad').state).toBe('unavailable');
    expect(parseSyncReport(null, 'OK', '2026-02-30T01:02:03.000Z').state).toBe('unavailable');
    expect(parseSyncReport(null, 'SYNCING', at).state).not.toBe('clean');
  });
  it.each([
    '{', 'null', '[]', report({ version: 5 }), report({ version: 3, entries: [{ ...entry, kind: 'new' }] }), report({ outcome: 'new' }), report({ outcome: ['partial'] }), report({ recordedAt: 'bad' }),
    report({ recordedAt: '2026-02-30T01:02:03.000Z' }), report({ entries: {} }),
    report({ entries: [entry, { ...entry, kind: 'new' }] }), report({ entries: [{ ...entry, code: 'ghs_SECRET' }] }),
    report({ entries: [{ ...entry, loc: 1 }] }), report({ entries: [{ ...entry, loc: 'https://x-access-token:ghs_SECRET@github.com/repo' }] }), report({ entries: [{ ...entry, fromLoc: null }] }),
    report({ outcome: 'failed', code: 'OTHER', entries: [] }), report({ outcome: 'failed', code: 'SYNC_FAILED' }),
  ])('rejects whole malformed/unknown report %s', raw => expect(parseSyncReport(raw, 'OK', at).state).toBe('unavailable'));
  it('projects only approved bounded fields', () => {
    const view = parseSyncReport(report({ secret: 'ghs_SECRET', entries: [{ ...entry, extra: 'ghs_SECRET', loc: 'x'.repeat(2000) }] }), 'OK', at);
    expect(JSON.stringify(view)).not.toContain('ghs_SECRET');
    expect(JSON.stringify(view).length).toBeLessThan(1000);
  });
  it('does not claim a clean sync on ERROR or draft/unfinished status', () => {
    expect(syncOutcomeMessage({ syncStatus: 'ERROR', lastSyncReport: null, lastSyncedAt: at }).type).toBe('error');
    expect(syncOutcomeMessage({ syncStatus: 'SYNCING', lastSyncReport: null, lastSyncedAt: at }).text).not.toBe('Memory synced.');
  });

});


describe('#1308 defensive source and feedback pins', () => {
  it.each(['https://user:secret@example.test/path', 'ghs_SYNTHETIC', 'github_pat_SYNTHETIC', 'hdr_app_SYNTHETIC', 'Bearer SYNTHETIC'])(
    'rejects the entire report when fromLoc contains %s', fromLoc => {
      expect(parseSyncReport(report({ entries: [{ ...entry, fromLoc }] }), 'OK', at)).toEqual({ state: 'unavailable', entries: [] });
      expect(parseSyncReport(report({ entries: [{ ...entry, fromLoc: 'docs:previous' }] }), 'OK', at).state).toBe('partial');
    },
  );
  it('uses only closed status copy, never a raw status value', () => {
    const text = syncOutcomeMessage({ syncStatus: 'ghs_SYNTHETIC <script>', lastSyncReport: null }).text;
    expect(text).toContain('status: —');
    expect(text).not.toContain('SYNTHETIC');
    expect(text).not.toContain('<script>');
    expect(syncOutcomeMessage({ syncStatus: 'SYNCING', lastSyncReport: null }).text).toContain('status: SYNCING');
  });
  it('does not call an OK status unfinished when completion is unconfirmed', () => {
    const text = syncOutcomeMessage({ syncStatus: 'OK', lastSyncReport: null, lastSyncedAt: null }).text;
    expect(text).toBe('No clean completed sync is confirmed. Check the sync status and last-synced time.');
    expect(text).not.toContain('didn’t finish');
  });
  it.each(['loc', 'fromLoc'] as const)('truncates %s by code points without cutting an astral character', field => {
    const source = 'x'.repeat(238) + '😀' + 'y'.repeat(10);
    const view = parseSyncReport(report({ entries: [{ ...entry, [field]: source }] }), 'OK', at);
    expect(view.entries[0][field]).toBe('x'.repeat(238) + '😀…');
    expect(Array.from(view.entries[0][field]!).length).toBe(240);
    const exact = '😀'.repeat(240);
    expect(parseSyncReport(report({ entries: [{ ...entry, [field]: exact }] }), 'OK', at).entries[0][field]).toBe(exact);
  });
});

describe("a sync refused for the owner's limit (#2569, door 20, C3-R7 a)", () => {
  // The server writes this report as version 3 (failedSyncReport: v1's failed codes are closed).
  const stored = report({ version: 3, outcome: 'failed', code: 'OWNER_LIMIT_REACHED', entries: [] });
  it('parses the stored marker as a failed attempt carrying the code (on main: unavailable)', () => {
    expect(parseSyncReport(stored, 'ERROR', null)).toMatchObject({ state: 'failed', code: 'OWNER_LIMIT_REACHED' });
  });
  it('says the owner has reached a limit, in fixed copy, never the stored text', () => {
    const text = syncOutcomeMessage({ lastSyncReport: stored, syncStatus: 'ERROR', syncError: 'ghp_secrettoken leaked here' });
    expect(text).toEqual({ type: 'error', text: 'The sync was refused: the owner of this memory has reached a limit of their account.' });
  });
  it('still rejects an unknown failed code, a limit code with entries, and the limit code in a version the server never wrote it in', () => {
    expect(parseSyncReport(report({ version: 3, outcome: 'failed', code: 'OTHER', entries: [] }), 'ERROR', null).state).toBe('unavailable');
    expect(parseSyncReport(report({ version: 3, outcome: 'failed', code: 'OWNER_LIMIT_REACHED' }), 'ERROR', null).state).toBe('unavailable');
    expect(parseSyncReport(report({ version: 2, outcome: 'failed', code: 'OWNER_LIMIT_REACHED', entries: [] }), 'ERROR', null).state).toBe('unavailable');
    // #2882: a committed v3 report (partial or unknown) is read now; see the v3 and v4 block above
    for (const outcome of ['partial', 'unknown']) {
      expect(parseSyncReport(report({ version: 3, outcome }), 'OK', null).state).toBe(outcome);
    }
  });
  it('also reads the version 1 limit report that merged #5127 wrote before #5019 moved it to version 3', () => {
    expect(parseSyncReport(report({ version: 1, outcome: 'failed', code: 'OWNER_LIMIT_REACHED', entries: [] }), 'ERROR', null)).toMatchObject({ state: 'failed', code: 'OWNER_LIMIT_REACHED' });
    expect(parseSyncReport(report({ version: 3, outcome: 'failed', code: 'SYNC_FAILED', entries: [] }), 'ERROR', null).state).toBe('unavailable');
  });
});
