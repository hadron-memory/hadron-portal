/**
 * portal#3060 — minting is deleted from the platform (parent task AT0.13325;
 * server slice hadron-server#6252 merged). The portal carries no mint UI, query
 * selection, filter or mutation. This test is the issue's Done-when: no
 * reference to a mint surface remains in `src/` or `scripts/` outside the
 * allowlist below.
 *
 * Unrelated "mint" stays and is not matched: keys, tokens, handoff codes, runs,
 * `mintPrincipal`, `mintedKeyIds`, the secrets `server-mint` helper and prose such
 * as "a key minted by…". The patterns below name the mint surfaces only.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const SELF = 'src/lib/no-minting.test.ts';

const MINT_SURFACES: ReadonlyArray<[string, RegExp]> = [
  ['Node.mintStatus', /\bmintStatus\b/],
  ['NodeMintStatus', /\bNodeMintStatus\b/],
  ['Memory.corpusState', /\bcorpusState\b/],
  ['Memory.corpusMintedAt', /\bcorpusMintedAt\b/],
  ['mintMemoryNodes', /\bmintMemoryNodes\b|\bMINT_MEMORY_NODES/],
  ['mintSpecCorpus', /\bmintSpecCorpus\b/],
  ['the mint report types', /\bSpecCorpusMintReport\b|\bMintReport\b/],
  ['the minted filter', /\$minted\b|\bminted\??\s*:|filter\.minted\b|mintedFilter|minted-filter/],
  ['$lib/node-mint', /node-mint\b|\bmintView\b|\bbindMintToRevision\b/],
  ['the mint components', /\bMintDialog\b|\bNodeMintLabel\b|\bMintBlockersTable\b|mint-dialog/],
  ['the mint copy', /'Mint nodes'|'Not minted'|'Minted'|memory-actions\.mint|node\.mint\.|node\.status\.mint/],
];

/**
 * Files allowed to name a mint surface, each with its reason. A whole-file entry is a bare string;
 * a scoped entry exempts only the lines its patterns match, so a new mint reference elsewhere in the
 * file is still caught (portal#3062).
 */
type Allow = string | { reason: string; lines: RegExp[] };
const ALLOWLIST = new Map<string, Allow>([
  [SELF, 'This guard names the patterns it forbids.'],
  [
    'src/routes/app/memories/[id]/nodes/[nodeId]/approval.test.ts',
    {
      reason: 'Pins that an older server still answering Node.mintStatus leaves the node page intact.',
      lines: [/answers mintStatus leaves the approval intact/, /^\s*const MINT = \{ minted: true,/, /approvalStatus: APPROVED, mintStatus: MINT \}/],
    },
  ],
  [
    'src/routes/api/nodes/search/server.test.ts',
    {
      reason: 'Pins that a stale page posting filter.minted is ignored, never forwarded.',
      lines: [/may still post filter\.minted: it is ignored/, /approvalState: 'SUPERSEDED', minted: false \}/, /filter: \{ minted: true \} \}/],
    },
  ],
  [
    'src/lib/components/NodeStatusIcons.client.test.ts',
    'Pins that no mint icon or panel is drawn.',
  ],
  [
    'src/lib/components/MemoryBrowser.approval-filter.client.test.ts',
    'Pins that the node list offers no minting filter and posts no filter.minted.',
  ],
  [
    'src/routes/app/memories/[id]/reader-controls.client.test.ts',
    "Pins that a writer's memory menu offers no Mint nodes action and mounts no mint dialog.",
  ],
]);

const SCANNED = ['src', 'scripts'];
const SKIP_DIRS = new Set(['node_modules', '.svelte-kit']);
const EXT = /\.(ts|js|mjs|cjs|svelte|graphql|json)$/;

/**
 * What is left of a line once the text its file's scoped entry allows is removed (portal#3068). A
 * scoped entry exempts the text its patterns match, not the whole line, so a second mint surface
 * appended to an allowed fixture line is still scanned. `null` means the whole file is allowed.
 */
function unallowedText(path: string, line: string): string | null {
  const entry = ALLOWLIST.get(path);
  if (entry === undefined) return line;
  if (typeof entry === 'string') return null;
  return entry.lines.reduce((rest, re) => rest.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), ' '), line);
}

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (EXT.test(name)) out.push(relative(ROOT, full).split('\\').join('/'));
  }
  return out;
}

function findMintReferences(files: Array<{ path: string; text: string }>) {
  const hits: string[] = [];
  for (const { path, text } of files) {
    text.split('\n').forEach((line, i) => {
      const rest = unallowedText(path, line);
      if (rest === null) return;
      for (const [surface, re] of MINT_SURFACES) if (re.test(rest)) hits.push(`${path}:${i + 1} ${surface}`);
    });
  }
  return hits;
}

describe('no minting in the portal (portal#3060)', () => {
  it('no file outside the allowlist names a mint surface', () => {
    const files = SCANNED.flatMap((d) => walk(join(ROOT, d), [])).map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));
    expect(files.length).toBeGreaterThan(100);
    expect(findMintReferences(files)).toEqual([]);
  });

  it('every allowlisted file still exists, so the list cannot rot', () => {
    for (const path of ALLOWLIST.keys()) expect(() => statSync(join(ROOT, path)), path).not.toThrow();
  });

  // Pin both directions for the scoped entries: the fixture line passes, a new mint reference in the same file does not.
  it('a scoped entry exempts only its fixture lines', () => {
    const path = 'src/routes/api/nodes/search/server.test.ts';
    expect(findMintReferences([{ path, text: "filter: { minted: true } })" }])).toEqual([]);
    expect(findMintReferences([{ path, text: 'const x = { mintStatus: 1 };' }])).toEqual([`${path}:1 Node.mintStatus`]);
    expect(findMintReferences([{ path: 'src/routes/app/memories/[id]/nodes/[nodeId]/approval.test.ts', text: 'import { mintView } from "$lib/node-mint";' }])).not.toEqual([]);
  });

  // portal#3068: the exemption covers the matched text, not the whole line.
  it('a second mint surface on an allowed fixture line is still reported', () => {
    const path = 'src/routes/api/nodes/search/server.test.ts';
    expect(findMintReferences([{ path, text: "const mintMemoryNodes = undefined; // filter: { minted: true } })" }])).toEqual([`${path}:1 mintMemoryNodes`]);
    expect(findMintReferences([{ path, text: "filter: { minted: true } }); const x = { mintStatus: 1 };" }])).toEqual([`${path}:1 Node.mintStatus`]);
    const approval = 'src/routes/app/memories/[id]/nodes/[nodeId]/approval.test.ts';
    expect(findMintReferences([{ path: approval, text: "  const MINT = { minted: true, x: 1 }; const y = mintSpecCorpus;" }])).toEqual([`${approval}:1 mintSpecCorpus`]);
  });

  // Pin both directions: the matcher catches each surface, and leaves the unrelated "mint" alone.
  it.each([
    'node { mintStatus { minted } }',
    "import { mintView } from '$lib/node-mint';",
    'mutation M { mintMemoryNodes(memoryRef: $m) { dryRun } }',
    'mintSpecCorpus(memoryRef: $m)',
    'type X = SpecCorpusMintReport;',
    'corpusState corpusMintedAt',
    '    $minted: Boolean',
    '    minted: mintedFilter === "any" ? null : true,',
    "<MintDialog memory={m} />",
    "{ id: 'mint', label: t('memory-actions.mint', 'Mint nodes') }",
  ])('catches %s', (line) => {
    expect(findMintReferences([{ path: 'src/x.ts', text: line }])).not.toEqual([]);
  });

  it.each([
    "t('api-keys.toast.mint-success', 'API key minted.')",
    '      mintedKeyIds',
    'mintPrincipal(user)',
    "import { mintServerSecret } from '$lib/secrets/server-mint';",
    '// the server minted no publicUrl',
    'runTask with appRef mints a MANUAL AppRun',
  ])('leaves unrelated mint alone: %s', (line) => {
    expect(findMintReferences([{ path: 'src/x.ts', text: line }])).toEqual([]);
  });
});
