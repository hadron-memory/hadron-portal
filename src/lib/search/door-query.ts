// portal#2839: what the Nodes tab's page door may take as a structured filter and sort (gate
// conditions 2 and 5). One rule for the sent value and the stored one. The door builds the findNodes
// arguments from what these return; a value over a cap is refused, never cut. The grammar and the
// tree caps mirror hadron-server's NodeWhereInput (src/lib/retrieval/nodeWhere.ts); operand values
// are the server's to judge, and the server stays the authority when they drift.
import { isNonArrayObject, parsePropertySort, type PropertySort } from './property-sort';

export const WHERE_MAX_BYTES = 4096;
/** Root is depth 1. */
export const WHERE_MAX_DEPTH = 4;
export const WHERE_MAX_LEAVES = 32;
export const WHERE_MAX_IN = 100;
export const PATH_MAX_SEGMENTS = 8;
/** The portal's own cap on a whole path, written with dots. */
export const PATH_MAX_LENGTH = 256;
/** A sort as the door receives it: a capped path and three short enums. */
export const SORT_MAX_BYTES = 1024;

export type Where = Record<string, unknown>;

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const BRANCHES = ['and', 'or', 'not'];
const OPERATORS = ['eq', 'ne', 'in', 'lt', 'lte', 'gt', 'gte', 'between', 'exists', 'contains'];
const LEAF_KEYS = new Set(['field', 'path', 'as', ...OPERATORS]);
const SORT_KEYS = new Set(['field', 'path', 'as', 'direction']);

const bytes = (s: string): number => new TextEncoder().encode(s).length;

const isPath = (p: unknown): boolean =>
  Array.isArray(p) && p.length <= PATH_MAX_SEGMENTS &&
  p.every((s) => typeof s === 'string' && SEGMENT.test(s)) && p.join('.').length <= PATH_MAX_LENGTH;

function isTree(root: unknown): boolean {
  let leaves = 0;
  const walk = (node: unknown, depth: number): boolean => {
    if (depth > WHERE_MAX_DEPTH || !isNonArrayObject(node)) return false;
    const keys = Object.keys(node);
    const branch = keys.find((k) => BRANCHES.includes(k));
    if (branch !== undefined) {
      // A branch is that one key and nothing else.
      if (keys.length !== 1) return false;
      if (branch === 'not') return walk(node.not, depth + 1);
      const children = node[branch];
      return Array.isArray(children) && children.length > 0 && children.every((c) => walk(c, depth + 1));
    }
    if (++leaves > WHERE_MAX_LEAVES || !keys.every((k) => LEAF_KEYS.has(k))) return false;
    if (keys.filter((k) => OPERATORS.includes(k)).length !== 1 || !isPath(node.path)) return false;
    // The enums are the sort's own, so one parser judges both.
    if (parsePropertySort({ path: node.path, field: node.field, as: node.as }) === 'invalid') return false;
    if ('in' in node && !(Array.isArray(node.in) && node.in.length > 0 && node.in.length <= WHERE_MAX_IN)) return false;
    if ('between' in node && !(Array.isArray(node.between) && node.between.length === 2)) return false;
    return !('exists' in node) || typeof node.exists === 'boolean';
  };
  return walk(root, 1);
}

/** null = none asked for; 'invalid' = something was there and the door refuses it. */
export function parseDoorWhere(raw: unknown): Where | null | 'invalid' {
  if (raw == null) return null;
  if (!isTree(raw)) return 'invalid';
  try {
    return bytes(JSON.stringify(raw)) > WHERE_MAX_BYTES ? 'invalid' : (raw as Where);
  } catch {
    return 'invalid'; // an operand nested too deep to serialize
  }
}

/** The `where` as the door receives it. Measured before it is parsed. */
export function parseDoorWhereParam(text: string): Where | 'invalid' {
  if (bytes(text) > WHERE_MAX_BYTES) return 'invalid';
  try {
    return parseDoorWhere(JSON.parse(text)) ?? 'invalid';
  } catch {
    return 'invalid';
  }
}

export function parseDoorSort(raw: unknown): PropertySort | null | 'invalid' {
  const sort = parsePropertySort(raw);
  if (sort === null || sort === 'invalid') return sort;
  return Object.keys(raw as object).every((k) => SORT_KEYS.has(k)) && isPath(sort.path) ? sort : 'invalid';
}

/** The `sortProperty` as the door receives it. Measured before it is parsed. */
export function parseDoorSortParam(text: string): PropertySort | 'invalid' {
  if (bytes(text) > SORT_MAX_BYTES) return 'invalid';
  try {
    return parseDoorSort(JSON.parse(text)) ?? 'invalid';
  } catch {
    return 'invalid';
  }
}
