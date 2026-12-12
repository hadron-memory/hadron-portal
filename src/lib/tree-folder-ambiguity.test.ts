import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isAmbiguousInherited, sourceOrdinals, treeMemoriesByLoc } from './tree-folder-ambiguity';

it('indexes visible rows once and answers many status lookups without rereading them', () => {
  let reads = 0;
  const rows = Array.from({ length: 200 }, (_, i) => ({
    kind: 'node' as const,
    node: { loc: `loc-${i % 100}`, get memoryId() { reads++; return i < 100 ? 'own' : 'base'; } },
  }));
  const index = treeMemoriesByLoc([...rows, { kind: 'status' }]);
  expect(reads).toBe(200);
  for (let i = 0; i < 1000; i++) expect(isAmbiguousInherited(index, 'own', 'base', `loc-${i % 100}`)).toBe(true);
  expect(reads).toBe(200);
  expect(isAmbiguousInherited(index, 'own', 'own', 'loc-0')).toBe(false);
  expect(isAmbiguousInherited(index, 'own', 'base', 'absent')).toBe(false);
});

it('uses the single index in the tree rather than scanning rows per status', () => {
  const component = readFileSync(new URL('./components/LazyNodesBrowser.svelte', import.meta.url), 'utf8');
  expect(component).toContain('$derived(treeMemoriesByLoc(flatRows))');
  expect(component).not.toMatch(/flatRows\s*\.\s*some\s*\(/);
});

it('never makes a folder without a source name a member of a group', () => {
  const folders = [null, null, '', '  ', 'Atlas'].map((name, i) => ({ key: `k${i}`, loc: 'a', name }));
  expect(sourceOrdinals(folders).size).toBe(0);
});

it('groups canonically equivalent names, composed or decomposed', () => {
  const folders = ['Café', 'café'].map((name, i) => ({ key: `k${i}`, loc: 'a', name }));
  expect([...sourceOrdinals(folders).values()]).toEqual([{ n: 1, total: 2 }, { n: 2, total: 2 }]);
});
