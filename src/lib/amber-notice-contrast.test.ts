// #3072: the 12px amber notice lines sit directly on the page background
// (bg-zinc-50 / dark bg-zinc-950, no tinted box), so they must clear WCAG AA
// (4.5:1) for small text. amber-600 is 3.07:1 and amber-700 renders at 3.8:1 in
// some Chromium builds; amber-800 is the lightest step with margin.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const NOTICE_CLASSES = 'text-amber-800 dark:text-amber-400';

const sites: Array<{ name: string; file: string; marker: string }> = [
  { name: 'agent-nodes-cut', file: 'src/routes/app/agents/[id]/AgentNodesTab.svelte', marker: 'data-testid="agent-nodes-cut"' }
];

const memoryBrowser = readFileSync('src/lib/components/MemoryBrowser.svelte', 'utf8').split('\n');

// The four MemoryBrowser notices are the bare text-xs amber lines (not the red
// searchError branch), found by their amber class rather than a line number.
function memoryBrowserNoticeLines(): string[] {
  return memoryBrowser.filter((l) => /<div class="text-xs[^"]*text-amber-\d{3}/.test(l));
}

function oklchToSrgb(l: number, c: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  ];
  return lin.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number];
}

function luminance(rgbLinear: [number, number, number]): number {
  return 0.2126 * rgbLinear[0] + 0.7152 * rgbLinear[1] + 0.0722 * rgbLinear[2];
}

const theme = readFileSync('node_modules/tailwindcss/theme.css', 'utf8');
// src/app.css overrides some amber steps with hex values (amber-600/700 are what
// the app really renders); an override wins over Tailwind's default oklch token.
const appCss = readFileSync('src/app.css', 'utf8');
function hexLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return luminance(lin as [number, number, number]);
}
const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/;
function oklchLuminance(value: string): number | null {
  const m = value.match(OKLCH);
  if (!m) return null;
  return luminance(oklchToSrgb(m[2] ? Number(m[1]) / 100 : Number(m[1]), Number(m[3]), Number(m[4])));
}
// An app.css override wins over Tailwind's token, so it is measured, never skipped:
// a duplicate or an unrecognised form throws instead of silently using the default.
function token(name: string): number {
  const decls = [...appCss.matchAll(new RegExp(`--color-${name}:\\s*([^;]+);`, 'g'))].map((d) => d[1].trim());
  if (decls.length > 1) throw new Error(`--color-${name} is declared ${decls.length} times in src/app.css`);
  if (decls.length === 1) {
    if (/^#[0-9a-fA-F]{6}$/.test(decls[0])) return hexLuminance(decls[0]);
    const lum = oklchLuminance(decls[0]);
    if (lum === null) throw new Error(`--color-${name}: unsupported override "${decls[0]}" in src/app.css`);
    return lum;
  }
  const m = theme.match(new RegExp(`--color-${name}:\\s*(oklch\\([^)]*\\))`));
  const lum = m ? oklchLuminance(m[1]) : null;
  if (lum === null) throw new Error(`no colour token for ${name}`);
  return lum;
}
function ratio(fg: string, bg: string): number {
  const [hi, lo] = [token(fg), token(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('12px amber notices (#3072)', () => {
  it('AgentNodesTab cut notice carries exactly the AA pair', () => {
    const line = readFileSync(sites[0].file, 'utf8').split('\n').find((l) => l.includes(sites[0].marker))!;
    expect(line).toContain(NOTICE_CLASSES);
    expect(line.match(/(?:dark:)?text-amber-\d{3}/g)).toEqual(['text-amber-800', 'dark:text-amber-400']);
  });

  it('MemoryBrowser has its four notice lines, each carrying exactly the AA pair', () => {
    const lines = memoryBrowserNoticeLines();
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      expect(line).toContain(NOTICE_CLASSES);
      expect(line.match(/(?:dark:)?text-amber-\d{3}/g)).toEqual(['text-amber-800', 'dark:text-amber-400']);
    }
  });

  it('the pair clears 4.5:1 on its background in each theme', () => {
    expect(ratio('amber-800', 'zinc-50')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('amber-400', 'zinc-950')).toBeGreaterThanOrEqual(4.5);
  });

  it('the helper reads the real values (known figures from the issue)', () => {
    expect(ratio('amber-800', 'zinc-50')).toBeCloseTo(6.79, 1);
    expect(ratio('amber-700', 'zinc-50')).toBeCloseTo(3.81, 1);
    expect(ratio('amber-600', 'zinc-50')).toBeCloseTo(2.98, 1);
    expect(ratio('amber-400', 'zinc-950')).toBeCloseTo(11.39, 1);
  });

  it('the contrast helper fails the old light classes (guards the helper itself)', () => {
    expect(ratio('amber-600', 'zinc-50')).toBeLessThan(4.5);
    expect(ratio('amber-700', 'zinc-50')).toBeLessThan(4.5); // app.css #c46700, 3.81:1
  });
});

// #3083: the remaining 10-12px amber notices on the page background. Counted per
// file: lines that are small text, amber, and not inside a tinted bg-amber box.
const REMAINING: Record<string, number> = {
  'src/lib/components/agent-tasks/PartyPicker.svelte': 1,
  'src/lib/components/agent-tasks/TaskReview.svelte': 1,
  'src/lib/components/agent-tester/DriftReport.svelte': 1,
  'src/lib/components/agent-tester/RunSummary.svelte': 1,
  'src/lib/components/AiServiceConfigManager.svelte': 2,
  'src/lib/components/assets/AssetChip.svelte': 1,
  'src/lib/components/assets/AssetTable.svelte': 1,
  'src/lib/components/assets/NodeAssetCard.svelte': 1,
  'src/lib/components/flow/FlowEdgePanel.svelte': 1,
  'src/lib/components/MemoryBrowser.svelte': 5,
  'src/lib/components/NodeDiscussion.svelte': 2,
  'src/lib/components/NodeRoleCreateInput.svelte': 1,
  'src/lib/components/SkillBundleDownload.svelte': 4,
  'src/lib/components/TaskExportToggle.svelte': 3,
  'src/routes/app/apps/[appId]/+page.svelte': 2,
  'src/routes/app/apps/[appId]/questions/+page.svelte': 1,
  'src/routes/app/apps/[appId]/tasks/+page.svelte': 3,
  'src/routes/app/apps/[appId]/tasks/[taskId]/+page.svelte': 2,
  'src/routes/app/memories/[id]/nodes/new/+page.svelte': 1,
  'src/routes/app/memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.svelte': 1,
  'src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte': 2,
  'src/routes/app/orgs/[id]/agents/new/+page.svelte': 1,
  'src/routes/app/orgs/[id]/+page.svelte': 1,
};

const isSmall = (l: string) => /\btext-(xs|\[1[01]px\])/.test(l);
const lightAmber = (l: string) => (l.match(/(?<![\w:-])text-amber-\d{3}/g) ?? []);
const smallAmberLines = (file: string) =>
  readFileSync(file, 'utf8').split('\n').filter((l) => isSmall(l) && /text-amber-\d{3}/.test(l) && !/bg-amber/.test(l));

describe('remaining small amber notices (#3083)', () => {
  for (const [file, count] of Object.entries(REMAINING)) {
    it(`${file}: ${count} notice(s) carry only text-amber-800 as the light class`, () => {
      const lines = smallAmberLines(file);
      const fixed = lines.filter((l) => lightAmber(l).length === 1 && lightAmber(l)[0] === 'text-amber-800');
      expect(fixed.length).toBeGreaterThanOrEqual(count);
      // every small amber line in the file, not only the counted ones, uses amber-800 alone
      expect(lines.filter((l) => !fixed.includes(l))).toEqual([]);
      for (const l of fixed) expect(l).toMatch(/dark:text-amber-(200|300|400)/);
    });
  }

  it('amber-800 clears 4.5:1 on zinc-50 and the unchanged dark steps clear it on zinc-950', () => {
    expect(ratio('amber-800', 'zinc-50')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('amber-300', 'zinc-950')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('amber-400', 'zinc-950')).toBeGreaterThanOrEqual(4.5);
  });
});
