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

/** Where a folder stands among the inherited folders at its loc whose source names read the same. */
export type SourceOrdinal = { n: number; total: number };

/**
 * portal#3082: two inherited memories with one display name and a folder at one loc are told apart by place.
 * `folders` is in tree order; `name` is the source name the viewer was given, or null. A folder without one is
 * never a member, so no count can tell anything about it. Names compare as they sound: trimmed, inner
 * whitespace collapsed, case ignored, composed and decomposed forms equal. Only a group of two or more gets an entry, keyed by `key`.
 */
export function sourceOrdinals(folders: ReadonlyArray<{ key: string; loc: string; name: string | null }>): Map<string, SourceOrdinal> {
  const groups = new Map<string, Set<string>>();
  for (const { key, loc, name } of folders) {
    const spoken = name?.trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFC');
    if (!spoken) continue;
    const group = JSON.stringify([loc, spoken]);
    groups.set(group, (groups.get(group) ?? new Set<string>()).add(key));
  }
  const ordinals = new Map<string, SourceOrdinal>();
  for (const members of groups.values()) {
    if (members.size < 2) continue;
    let n = 0;
    for (const key of members) ordinals.set(key, { n: ++n, total: members.size });
  }
  return ordinals;
}
