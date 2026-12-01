import { describe, expect, it } from 'vitest';
import { readStoredSortProperty, readStoredWhere } from './stored-property-query';

// portal#2839: what a saved view may hand back as a structured filter. A stored record is untrusted
// JSON: absent is not a fault, and anything that no longer validates is reported as dropped so the
// reader is told. The predicate grammar stays the server's (hrn:node:hadronmemory.com:specs:cor:api:090:04).
describe('stored where', () => {
  it('absent is nothing to apply and nothing to report', () => {
    for (const raw of [undefined, null]) expect(readStoredWhere(raw)).toEqual({ value: null, dropped: false });
  });

  it('a predicate object comes back as stored: the server owns its grammar', () => {
    const where = { or: [{ path: ['stage'], eq: 'seed' }, { path: ['fundingUsd'], as: 'number', gt: 5 }] };
    expect(readStoredWhere(where)).toEqual({ value: where, dropped: false });
  });

  it('anything that is not a non-empty object is dropped and reported', () => {
    for (const raw of ['{"path":["a"]}', 7, true, [], [{ path: ['a'], eq: 1 }], {}]) {
      expect(readStoredWhere(raw), JSON.stringify(raw)).toEqual({ value: null, dropped: true });
    }
  });
});

describe('stored sortProperty', () => {
  const sort = { path: ['funding', 'usd'], field: 'properties', as: 'number', direction: 'desc' } as const;

  it('absent is nothing to apply and nothing to report', () => {
    for (const raw of [undefined, null]) expect(readStoredSortProperty(raw)).toEqual({ value: null, dropped: false });
  });

  it('round-trips a full sort, on either column', () => {
    expect(readStoredSortProperty(sort)).toEqual({ value: sort, dropped: false });
    expect(readStoredSortProperty({ ...sort, field: 'data' })).toEqual({ value: { ...sort, field: 'data' }, dropped: false });
  });

  it('fills the omitted enums with the defaults the search door applies', () => {
    expect(readStoredSortProperty({ path: ['name'] })).toEqual({
      value: { path: ['name'], field: 'properties', as: 'text', direction: 'asc' }, dropped: false,
    });
  });

  it('carries no extra stored key to the server', () => {
    expect(readStoredSortProperty({ ...sort, memoryIds: ['other'] }).value).toEqual(sort);
  });

  it('a malformed sort is dropped and reported', () => {
    const bad: unknown[] = [
      'fundingUsd', 7, [], {},
      { ...sort, path: [] }, { ...sort, path: 'funding' }, { ...sort, path: ['funding', ''] }, { ...sort, path: [1] },
      { ...sort, field: 'content' }, { ...sort, field: null }, { ...sort, as: 'json' }, { ...sort, direction: 'up' },
    ];
    for (const raw of bad) expect(readStoredSortProperty(raw), JSON.stringify(raw)).toEqual({ value: null, dropped: true });
  });
});
