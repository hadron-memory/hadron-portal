import { describe, expect, it } from 'vitest';
import {
  WHERE_MAX_BYTES, WHERE_MAX_DEPTH, WHERE_MAX_IN, WHERE_MAX_LEAVES, PATH_MAX_LENGTH, PATH_MAX_SEGMENTS,
  parseDoorSort, parseDoorWhere, parseDoorWhereParam,
} from './door-query';

// portal#2839 gate condition 2: what the nodes/page door may take as a structured filter and sort. The
// grammar and the tree caps mirror the server's (NodeWhereInput); a value over any cap is refused, never cut.
const leaf = { path: ['stage'], eq: 'seed' };
const nest = (depth: number): unknown => (depth === 1 ? leaf : { not: nest(depth - 1) });
const many = (n: number) => ({ or: Array.from({ length: n }, () => leaf) });
const seg = (n: number) => Array.from({ length: n }, () => 'a');

describe('door where', () => {
  it('the caps are the server tree caps and a byte cap', () => {
    expect([WHERE_MAX_DEPTH, WHERE_MAX_LEAVES, PATH_MAX_SEGMENTS, WHERE_MAX_IN, WHERE_MAX_BYTES, PATH_MAX_LENGTH]).toEqual([4, 32, 8, 100, 4096, 256]);
  });

  it('absent is none', () => {
    expect(parseDoorWhere(undefined)).toBeNull();
    expect(parseDoorWhere(null)).toBeNull();
  });

  it('accepts leaves, branches and every operator, unchanged', () => {
    const where = { and: [
      { or: [leaf, { field: 'data', path: ['a', 'b-c_1'], as: 'number', between: [1, 2] }] },
      { not: { path: ['x'], exists: false } },
      { path: ['t'], in: ['a'] }, { path: ['t'], ne: 1 }, { path: ['t'], lt: 1 }, { path: ['t'], lte: 1 },
      { path: ['t'], gt: 1 }, { path: ['t'], gte: 1 }, { path: ['t'], contains: { k: [1] } },
    ] };
    expect(parseDoorWhere(where)).toEqual(where);
  });

  it('each cap holds at its edge', () => {
    expect(parseDoorWhere(nest(4))).toEqual(nest(4));
    expect(parseDoorWhere(nest(5))).toBe('invalid');
    expect(parseDoorWhere(many(32))).toEqual(many(32));
    expect(parseDoorWhere(many(33))).toBe('invalid');
    expect(parseDoorWhere({ path: seg(8), eq: 1 })).not.toBe('invalid');
    expect(parseDoorWhere({ path: seg(9), eq: 1 })).toBe('invalid');
    expect(parseDoorWhere({ path: ['a'], in: seg(100) })).not.toBe('invalid');
    expect(parseDoorWhere({ path: ['a'], in: seg(101) })).toBe('invalid');
  });

  it('the byte cap counts UTF-8 bytes, at the edge', () => {
    const base = new TextEncoder().encode(JSON.stringify({ path: ['a'], eq: '' })).length;
    expect(parseDoorWhere({ path: ['a'], eq: 'x'.repeat(4096 - base) })).not.toBe('invalid');
    expect(parseDoorWhere({ path: ['a'], eq: 'x'.repeat(4096 - base + 1) })).toBe('invalid');
    expect(parseDoorWhere({ path: ['a'], eq: 'é'.repeat(2100) })).toBe('invalid');
  });

  it('refuses a malformed tree', () => {
    const bad: unknown[] = [
      'x', 1, [], {}, [leaf],
      { path: ['a'] }, { eq: 1 }, { ...leaf, ne: 'x' }, { ...leaf, memoryIds: ['other'] },
      { and: [] }, { and: leaf }, { or: [] }, { not: [leaf] }, { and: [leaf], or: [leaf] }, { and: [leaf], path: ['a'] },
      { and: [leaf], eq: 1 }, { not: leaf, field: 'data' }, { and: [leaf, 'x'] },
      { ...leaf, field: 'content' }, { ...leaf, field: null }, { ...leaf, as: 'json' },
      { path: [], eq: 1 }, { path: 'a', eq: 1 }, { path: [''], eq: 1 }, { path: ['a.b'], eq: 1 }, { path: ["a'"], eq: 1 }, { path: ['a'.repeat(65)], eq: 1 },
      { path: ['a'], in: [] }, { path: ['a'], in: 'a' }, { path: ['a'], between: [1] }, { path: ['a'], exists: 'yes' },
    ];
    for (const raw of bad) expect(parseDoorWhere(raw), JSON.stringify(raw)).toBe('invalid');
  });

  it('a value too deep to serialize is refused, not thrown', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 200_000; i++) deep = [deep];
    expect(parseDoorWhere({ path: ['a'], contains: deep })).toBe('invalid');
  });
});

describe('door where parameter', () => {
  it('parses the sent JSON', () => {
    expect(parseDoorWhereParam(JSON.stringify(leaf))).toEqual(leaf);
  });

  it('refuses text that is not JSON, JSON null, and text over the byte cap even if it would shrink', () => {
    expect(parseDoorWhereParam('{')).toBe('invalid');
    expect(parseDoorWhereParam('null')).toBe('invalid');
    expect(parseDoorWhereParam(JSON.stringify(leaf) + ' '.repeat(4096))).toBe('invalid');
  });
});

describe('door sort', () => {
  const sort = { path: ['funding', 'usd'], field: 'properties', as: 'number', direction: 'desc' } as const;

  it('absent is none; a sort comes back with its defaults filled', () => {
    expect(parseDoorSort(null)).toBeNull();
    expect(parseDoorSort(sort)).toEqual(sort);
    expect(parseDoorSort({ path: ['a'] })).toEqual({ path: ['a'], field: 'properties', as: 'text', direction: 'asc' });
  });

  it('refuses a bad enum, a bad segment and an unknown key', () => {
    for (const raw of [{ ...sort, field: 'content' }, { ...sort, as: 'json' }, { ...sort, path: ['a.b'] }, { ...sort, path: ['a'.repeat(65)] }, { ...sort, memoryIds: [] }]) {
      expect(parseDoorSort(raw), JSON.stringify(raw)).toBe('invalid');
    }
  });

  it('caps the segments and the whole dotted length, at the edge', () => {
    expect(parseDoorSort({ path: seg(8) })).not.toBe('invalid');
    expect(parseDoorSort({ path: seg(9) })).toBe('invalid');
    const at = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), 'd'.repeat(61)]; // 253 + 3 dots = 256
    expect(parseDoorSort({ path: at })).not.toBe('invalid');
    expect(parseDoorSort({ path: [...at.slice(0, 3), 'd'.repeat(62)] })).toBe('invalid');
  });
});
