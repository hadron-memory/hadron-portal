import { describe, expect, it } from 'vitest';
import { readStagedChange, rebuildCeremonyUrl, safeCeremonyUrl, requestStateText, isOpenState } from './staged';
import { pinCeremonyUrl } from '$lib/ceremony-origin';

const ORIGIN = 'https://hadron.example';
const wire = (extensions: Record<string, unknown>, message = 'x') => ({
  response: { errors: [{ message, extensions }] },
  request: { query: '', variables: {} },
});

describe('readStagedChange (portal#2380)', () => {
  it('reads a staged refusal: request id and the server ceremony link, verbatim', () => {
    const url = 'https://hadron.example/secret-changes/abc123';
    expect(readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY', requestId: 'r1', ceremonyUrl: url }), ORIGIN)).toEqual({
      kind: 'staged',
      requestId: 'r1',
      ceremonyUrl: url,
    });
  });

  it('a refusal with neither id nor link is a plain refusal, never an open request (hrn:node:hadronmemory.com:specs:cor:sec:070)', () => {
    expect(readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY' }), ORIGIN)).toEqual({ kind: 'plain-protected' });
  });

  it('a link that is not an http(s) URL under /secret-changes/ is never rendered as a link, and the request is still open (portal#2470)', () => {
    for (const ceremonyUrl of ['javascript:alert(1)', 'javascript:/secret-changes/x', 'https://h.example/elsewhere/x', '/secret-changes/x', 'not a url']) {
      const r = readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY', requestId: 'r1', ceremonyUrl }), ORIGIN);
      expect(r).toEqual({ kind: 'staged-unlinked' });
      expect(JSON.stringify(r)).not.toContain(ceremonyUrl);
    }
  });

  it('a request id with no link at all is still an open request the portal cannot link (portal#2470)', () => {
    expect(readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY', requestId: 'r1' }), ORIGIN)).toEqual({ kind: 'staged-unlinked' });
  });

  it('a link without a usable request id is a plain refusal: the id, not the code or the link, says a request is open (portal#2470)', () => {
    const ceremonyUrl = 'https://hadron.example/secret-changes/r1';
    for (const requestId of [undefined, '', 'x'.repeat(129), 7]) {
      expect(readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY', requestId, ceremonyUrl }), ORIGIN)).toEqual({ kind: 'plain-protected' });
    }
  });

  it('any other error is not a staged change', () => {
    expect(readStagedChange(wire({ code: 'FORBIDDEN' }), ORIGIN)).toBeNull();
    expect(readStagedChange(new Error('boom'), ORIGIN)).toBeNull();
  });
});

describe('the link is pinned to the server public origin (portal#2417)', () => {
  const staged = (ceremonyUrl: string, origin: string | null) =>
    readStagedChange(wire({ code: 'SECRET_PROTECTED_NEEDS_PASSKEY', requestId: 'r1', ceremonyUrl }), origin);
  it('a link on another host is never a link, whatever its path', () => {
    for (const u of [
      'https://evil.example/secret-changes/r1',
      'https://hadron.example.evil.example/secret-changes/r1',
      'https://evil.example\\@hadron.example/secret-changes/r1',
      'https://hadron.example@evil.example/secret-changes/r1',
      'https://user:pw@hadron.example/secret-changes/r1',
      'http://hadron.example/secret-changes/r1',
      'https://hadron.example:8443/secret-changes/r1',
    ]) expect(staged(u, ORIGIN)).toEqual({ kind: 'staged-unlinked' });
  });
  it('an unset or unusable origin means no link at all, never a guess', () => {
    expect(staged('https://hadron.example/secret-changes/r1', null)).toEqual({ kind: 'staged-unlinked' });
    expect(safeCeremonyUrl('http://localhost:4000/secret-changes/r1', null)).toBeNull();
  });
  it('the exact origin still passes, and a port is part of the origin', () => {
    expect(safeCeremonyUrl('https://hadron.example:8443/secret-changes/r1', 'https://hadron.example:8443')).not.toBeNull();
  });
});

describe('the tracked link is rebuilt from the pinned origin (portal#2417)', () => {
  it("is the server's own shape: origin + /secret-changes/ + id, no query or fragment", () => {
    expect(rebuildCeremonyUrl('r1', 'https://hadron.example')).toBe('https://hadron.example/secret-changes/r1');
  });
  it('an unconfigured origin is no link, never a guess', () => {
    expect(rebuildCeremonyUrl('r1', null)).toBe(null);
  });
  it('a hostile id is exactly one encoded path segment: the exact link per id', () => {
    const O = 'https://hadron.example';
    const exact: Array<[string, string]> = [
      ['a?b', `${O}/secret-changes/a%3Fb`],
      ['a#f', `${O}/secret-changes/a%23f`],
      ['a/b', `${O}/secret-changes/a%2Fb`],
      ['a%2fb', `${O}/secret-changes/a%252fb`],
      ['a b', `${O}/secret-changes/a%20b`],
      ['ç', `${O}/secret-changes/%C3%A7`],
      ['a\\b', `${O}/secret-changes/a%5Cb`],
      ['%2e', `${O}/secret-changes/%252e`],
      ['../x', `${O}/secret-changes/..%2Fx`],
    ];
    for (const [id, want] of exact) {
      const out = rebuildCeremonyUrl(id, O);
      expect(out, id).toBe(want);
      const u = new URL(out as string);
      expect(u.origin).toBe(O);
      expect(u.search).toBe('');
      expect(u.hash).toBe('');
      // one non-empty segment after the prefix, so it names exactly one request
      expect(u.pathname.slice('/secret-changes/'.length), id).not.toBe('');
      expect(u.pathname.slice('/secret-changes/'.length).includes('/'), id).toBe(false);
    }
  });
  it('an id that is not one request (empty, ., ..) is no link: URL parsing would resolve it to the index or away', () => {
    for (const id of ['', '.', '..']) expect(rebuildCeremonyUrl(id, 'https://hadron.example'), JSON.stringify(id)).toBeNull();
  });
  it('the origin contract: a trailing-slash, pathed, query, userinfo, schemeless or empty origin is no link, never //secret-changes/', () => {
    for (const o of [
      'https://hadron.example/',
      'https://hadron.example/x',
      'https://hadron.example?x=1',
      'https://hadron.example#f',
      'https://u:p@hadron.example',
      'hadron.example',
      '//hadron.example',
      '',
    ]) expect(rebuildCeremonyUrl('r1', o), JSON.stringify(o)).toBeNull();
  });
  it('the origin must be http or https, as parseCeremonyOrigin requires: another scheme is no link', () => {
    for (const o of ['ftp://hadron.example', 'javascript://hadron.example', 'file://hadron.example']) expect(rebuildCeremonyUrl('r1', o), o).toBeNull();
    expect(rebuildCeremonyUrl('r1', 'http://hadron.example')).toBe('http://hadron.example/secret-changes/r1');
    expect(rebuildCeremonyUrl('r1', 'https://hadron.example:8443')).toBe('https://hadron.example:8443/secret-changes/r1');
  });
  it('pinCeremonyUrl holds the same origin contract', () => {
    for (const o of ['https://hadron.example/', 'https://hadron.example/x', 'hadron.example', '']) {
      expect(pinCeremonyUrl('https://hadron.example/secret-changes/r1', o, '/secret-changes/'), JSON.stringify(o)).toBeNull();
    }
  });
});

describe('request state', () => {
  it('only open is actionable; every state has plain copy', () => {
    expect(isOpenState('open')).toBe(true);
    for (const s of ['completed', 'expired', 'withdrawn', 'stale']) expect(isOpenState(s)).toBe(false);
    for (const s of ['open', 'completed', 'expired', 'withdrawn', 'stale']) expect(requestStateText(s)).not.toBe('');
    expect(requestStateText('weird')).toBe('weird');
  });
});
