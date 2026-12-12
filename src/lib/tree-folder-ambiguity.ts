/** Index visible source memories once per flattened-tree change, not once per status row. */
export function treeMemoriesByLoc(rows: ReadonlyArray<{ kind: 'node'; node: { loc: string; memoryId: string } } | { kind: 'status' }>): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.kind !== 'node') continue;
    const memories = index.get(row.node.loc) ?? new Set<string>();
    memories.add(row.node.memoryId);
    index.set(row.node.loc, memories);
  }
  return index;
}

export function isAmbiguousInherited(index: ReadonlyMap<string, ReadonlySet<string>>, ownMemory: string, memory: string, loc: string): boolean {
  return memory !== ownMemory && (index.get(loc)?.size ?? 0) > 1;
}
