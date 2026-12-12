// #3072: the 12px amber notice lines sit directly on the page background
// (bg-zinc-50 / dark bg-zinc-950, no tinted box), so they must clear WCAG AA
// (4.5:1) for small text. amber-600 is 3.07:1 and amber-700 renders at 3.8:1 in
// some Chromium builds; amber-800 is the lightest step with margin.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { taskStateChipClass } from '$lib/agent-tasks/status';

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

// #3116: the saved-view modified bullet sits on a transparent tab, over the page
// background (zinc-50) or a white card, so zinc-50 is the darker of the two.
it('the saved-view modified marker clears 4.5:1 in light and keeps its dark colour', () => {
  const lines = readFileSync('src/lib/components/table/ViewTabs.svelte', 'utf8')
    .split('\n')
    .filter((l) => l.includes('>•</span>'));
  expect(lines).toHaveLength(1);
  const classes = lines[0].match(/class="([^"]*text-amber[^"]*)"/)![1].split(/\s+/);
  const light = classes.filter((c) => /^text-amber-\d{2,3}$/.test(c));
  expect(light).toHaveLength(1);
  expect(ratio(light[0].slice('text-'.length), 'zinc-50')).toBeGreaterThanOrEqual(4.5);
  expect(classes).toContain('dark:text-amber-500');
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

// #3099: audited small-text sites, including inherited text-sm/text-xs and
// default 16px text. Each class string pins the unchanged dark and other classes.
const SMALL_TEXT_SITES: Array<{ file: string; before: string; after: string; count: number }> = [
  { file: "src/lib/components/AgentInheritanceSettings.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 2 },
  { file: "src/lib/components/LazyNodesBrowser.svelte", before: "class=\"empty:m-0 text-sm text-amber-700 dark:text-amber-400\"", after: "class=\"empty:m-0 text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/LazyNodesBrowser.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/NodeDiscussion.svelte", before: "class={anchor.current ? 'text-zinc-500 dark:text-zinc-400' : 'font-medium text-amber-700 dark:text-amber-400'}", after: "class={anchor.current ? 'text-zinc-500 dark:text-zinc-400' : 'font-medium text-amber-800 dark:text-amber-400'}", count: 1 },
  { file: "src/lib/components/NodeList.svelte", before: "class={hit.anchor.current ? '' : 'text-amber-700 dark:text-amber-400'}", after: "class={hit.anchor.current ? '' : 'text-amber-800 dark:text-amber-400'}", count: 1 },
  { file: "src/lib/components/NodeSignatures.svelte", before: "class=\"text-amber-700 dark:text-amber-300\"", after: "class=\"text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/NodeSkillExport.svelte", before: "class=\"text-amber-700 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/ServedPrompt.svelte", before: "class=\"text-amber-700 dark:text-amber-300\"", after: "class=\"text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/ServedPrompt.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/SkillBundleDownload.svelte", before: "class=\"text-amber-700 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/SkillExportEditor.svelte", before: "class=\"list-disc space-y-0.5 pl-4 text-amber-700 dark:text-amber-400\"", after: "class=\"list-disc space-y-0.5 pl-4 text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/SkillExportEditor.svelte", before: "class=\"text-amber-700 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 3 },
  { file: "src/lib/components/TeamChatSearch.svelte", before: "class=\"text-amber-700 dark:text-amber-300\"", after: "class=\"text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/action-register/ActionRegisterList.svelte", before: "class=\"font-medium text-amber-700 dark:text-amber-300\"", after: "class=\"font-medium text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/agent-tasks/NotParticipant.svelte", before: "class=\"mt-2 text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"mt-2 text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/agent-tasks/TaskHistory.svelte", before: "class=\"font-medium text-amber-700 dark:text-amber-300\"", after: "class=\"font-medium text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/agent-tasks/TaskReview.svelte", before: "class=\"text-sm font-medium {readiness.ready ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}\"", after: "class=\"text-sm font-medium {readiness.ready ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}\"", count: 1 },
  { file: "src/lib/components/agent-tasks/TasksAlarms.svelte", before: "class=\"font-medium text-amber-700 dark:text-amber-300\"", after: "class=\"font-medium text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/agent-tester/RouteTrace.svelte", before: "class=\"text-amber-600 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/agent-tester/RouteTrace.svelte", before: "class=\"text-amber-700 dark:text-amber-300\"", after: "class=\"text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/lib/components/assets/AttachAssetDialog.svelte", before: "class=\"shrink-0 text-amber-600 dark:text-amber-400\"", after: "class=\"shrink-0 text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/assets/NodeAssetCard.svelte", before: "class=\"text-amber-600 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/lib/components/tickers/TickersNotParticipant.svelte", before: "class=\"mt-2 text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"mt-2 text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/routes/app/agents/[id]/+page.svelte", before: "class=\"text-sm font-medium text-amber-700 dark:text-amber-400\"", after: "class=\"text-sm font-medium text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/agents/[id]/AgentMemberRolesEditor.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 2 },
  { file: "src/routes/app/apps/[appId]/+page.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"text-sm text-amber-800 dark:text-amber-300\"", count: 2 },
  { file: "src/routes/app/apps/[appId]/AppChannelsBody.svelte", before: "class=\"mt-2 text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"mt-2 text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/routes/app/apps/[appId]/AppMembersPanel.svelte", before: "class=\"basis-full min-w-0 max-w-full text-sm text-amber-700 dark:text-amber-400\"", after: "class=\"basis-full min-w-0 max-w-full text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/apps/[appId]/AppMembersPanel.svelte", before: "class=\"mt-1 text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"mt-1 text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/apps/[appId]/AppMembersPanel.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/apps/[appId]/questions/+page.svelte", before: "class=\"mt-2 text-amber-700 dark:text-amber-300\"", after: "class=\"mt-2 text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/routes/app/apps/[appId]/questions/+page.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/routes/app/assets/+page.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/memories/[id]/assets/+page.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte", before: "class=\"italic text-zinc-400 dark:text-zinc-500 {row.required ? 'text-amber-600 dark:text-amber-400' : ''}\"", after: "class=\"italic {row.required ? 'text-amber-800 dark:text-amber-400' : 'text-zinc-400 dark:text-zinc-500'}\"", count: 1 },
  { file: "src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte", before: "class=\"mt-1 block text-amber-600 dark:text-amber-400\"", after: "class=\"mt-1 block text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte", before: "class=\"mt-3 text-sm text-amber-700 dark:text-amber-400\"", after: "class=\"mt-3 text-sm text-amber-800 dark:text-amber-400\"", count: 2 },
  { file: "src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte", before: "class=\"text-amber-700 dark:text-amber-400\"", after: "class=\"text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/orgs/[id]/memories/+page.svelte", before: "class=\"text-sm text-amber-700 dark:text-amber-300\"", after: "class=\"text-sm text-amber-800 dark:text-amber-300\"", count: 1 },
  { file: "src/routes/app/orgs/[id]/runs/+page.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
  { file: "src/routes/app/orgs/[id]/tasks/+page.svelte", before: "class=\"text-sm text-amber-600 dark:text-amber-400\"", after: "class=\"text-sm text-amber-800 dark:text-amber-400\"", count: 1 },
];

describe('small amber text on untinted backgrounds (#3099)', () => {
  for (const { file, before, after, count } of SMALL_TEXT_SITES) {
    it(`${file}: ${after} retains the other classes`, () => {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toContain(before);
      expect(source.split(after).length - 1).toBe(count);
    });
  }

  it('JSON numbers inherit text-xs and use the AA light class', () => {
    const source = readFileSync('src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte', 'utf8');
    expect(source).toContain("number: 'text-amber-800 dark:text-amber-400'");
    expect(source).not.toContain("number: 'text-amber-600 dark:text-amber-400'");
    expect(source.match(/<pre class="[^"]*text-xs[^"]*"[^>]*>\{#each highlighted(?:Data|Properties) as tok\}/g)).toHaveLength(2);
  });
});

// The unfilled queued chip is small text on the surrounding surface.
it('the queued task chip uses the AA light amber and preserves its dark class', () => {
  const classes = taskStateChipClass('queued').split(/\s+/);
  expect(classes).toContain('text-xs');
  expect(classes).toContain('text-amber-800');
  expect(classes).not.toContain('text-amber-700');
  expect(classes).toContain('dark:text-amber-300');
  expect(classes.some((c) => c.startsWith('bg-amber-'))).toBe(false);
});

it('the fixed text also clears AA on the explicit neutral and alarm surfaces', () => {
  // White is the lightest possible opaque surface; red-50 is the task-history alarm card.
  expect((1.05) / (token('amber-800') + 0.05)).toBeGreaterThanOrEqual(4.5);
  expect(ratio('amber-800', 'red-50')).toBeGreaterThanOrEqual(4.5);
  expect(ratio('amber-300', 'red-950')).toBeGreaterThanOrEqual(4.5);
  expect(ratio('amber-400', 'zinc-900')).toBeGreaterThanOrEqual(4.5);
});

// #3118: small amber text on a light amber fill. amber-700 (#c46700) is below
// 4.5:1 even on white, so every such badge takes amber-800. Each entry pins the
// fill the ratio is measured against and the dark classes, which do not change.
const BADGE_SITES: Array<[file: string, fill: string, dark: string]> = [
  ['src/lib/components/ElementSelector.svelte', 'amber-100', 'dark:bg-amber-900 dark:text-amber-300'],
  ['src/lib/components/MemoryBrowser.svelte', 'amber-50', 'dark:bg-amber-950 dark:text-amber-300'],
  ['src/lib/components/NodeList.svelte', 'amber-100', 'dark:bg-amber-950/40 dark:text-amber-400'],
  ['src/lib/components/TeamChatThread.svelte', 'amber-50', 'dark:bg-amber-950 dark:text-amber-300'],
  ['src/lib/components/agent-tester/PersonaScript.svelte', 'amber-100', 'dark:bg-amber-900 dark:text-amber-300'],
  ['src/lib/components/assets/AssetTable.svelte', 'amber-100', 'dark:bg-amber-900/40 dark:text-amber-300'],
  ['src/lib/components/flow/ConversationGroupCard.svelte', 'amber-100', 'dark:bg-amber-900/50 dark:text-amber-300'],
  ['src/lib/components/flow/ConversationInfoPanel.svelte', 'amber-100', 'dark:bg-amber-900/50 dark:text-amber-300'],
  ['src/lib/components/flow/ConversationStagePanel.svelte', 'amber-100', 'dark:bg-amber-900/30 dark:text-amber-400'],
  ['src/lib/components/flow/FlowNodeCard.svelte', 'amber-50', 'dark:bg-amber-950 dark:text-amber-300'],
  ['src/lib/components/worklog.ts', 'amber-100', 'dark:bg-amber-950 dark:text-amber-300'],
  ['src/lib/flow/runs.ts', 'amber-100', 'dark:bg-amber-900/40 dark:text-amber-300'],
  ['src/routes/+page.svelte', 'amber-100', 'dark:bg-amber-900/30 dark:text-amber-300'],
  ['src/routes/app/agents/[id]/+page.svelte', 'amber-100', 'dark:bg-amber-900 dark:text-amber-300'],
  ['src/routes/app/agents/[id]/conversations/+page.svelte', 'amber-50', 'dark:bg-amber-950/30 dark:text-amber-400'],
  ['src/routes/app/orgs/[id]/integrations/+page.svelte', 'amber-100', 'dark:bg-amber-900 dark:text-amber-300'],
  ['src/routes/app/orgs/[id]/memories/+page.svelte', 'amber-100', 'dark:bg-amber-900 dark:text-amber-300'],
  ['src/routes/app/search/+page.svelte', 'amber-100', 'dark:bg-amber-900/40 dark:text-amber-300'],
  ['src/routes/app/search/+page.svelte', 'amber-50', 'dark:bg-amber-900/20 dark:text-amber-300']
];

const lightClasses = (line: string, prefix: 'bg' | 'text') =>
  [...line.matchAll(new RegExp(`(?<![\\w:-])${prefix}-(amber-\\d{2,3})(?![\\d/])`, 'g'))].map((m) => m[1]);
const amberBadgeLines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => lightClasses(l, 'bg').some((c) => /-(50|100|200)$/.test(c)) && lightClasses(l, 'text').length > 0);

describe('small amber badges on amber fills (#3118)', () => {
  for (const [file, fill, dark] of BADGE_SITES) {
    it(`${file}: the ${fill} badge clears 4.5:1 in light and keeps its dark classes`, () => {
      const lines = amberBadgeLines(file).filter((l) => lightClasses(l, 'bg').includes(fill));
      const line = lines.find((l) => l.match(/dark:(?:bg|text)-amber-\d+(?:\/\d+)?/g)?.join(' ') === dark);
      expect(line, `no ${fill} badge with "${dark}"`).toBeDefined();
      expect(lightClasses(line!, 'text')).toEqual(['amber-800']);
      expect(ratio('amber-800', fill)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('no line in src pairs a light amber fill with amber text below 4.5:1', () => {
    const files = (readdirSync('src', { recursive: true }) as string[])
      .filter((f) => /\.(svelte|ts)$/.test(f) && !/\.test\.ts$/.test(f))
      .map((f) => `src/${f}`);
    const pairs = files.flatMap((file) =>
      amberBadgeLines(file).flatMap((l) =>
        lightClasses(l, 'text').flatMap((fg) => lightClasses(l, 'bg').map((bg) => ({ file, fg, bg })))
      )
    );
    expect(pairs.length).toBeGreaterThanOrEqual(BADGE_SITES.length);
    expect(pairs.filter((p) => ratio(p.fg, p.bg) < 4.5)).toEqual([]);
  });
});

// #3117: the landing page "Soon" badge sits on a 10% amber-500 fill over a
// white card, so the text is measured against the composited colour.
describe('landing page Soon badge (#3117)', () => {
  const page = readFileSync('src/routes/+page.svelte', 'utf8');
  const badge = page.match(/<span class="([^"]*)">Soon<\/span>/);
  const classes = badge?.[1].split(/\s+/) ?? [];

  it('clears 4.5:1 on its tinted fill over the white card', () => {
    expect(classes).toEqual(expect.arrayContaining(['text-xs', 'bg-amber-500/10']));
    const light = classes.filter((c) => /^text-amber-\d{3}$/.test(c));
    expect(light).toHaveLength(1);
    const fill = appCss.match(/--color-amber-500:\s*#([0-9a-fA-F]{6});/);
    expect(fill).not.toBeNull();
    // Source-over in sRGB, as the browser composites it.
    const tinted = [0, 2, 4]
      .map((i) => Math.round(parseInt(fill![1].slice(i, i + 2), 16) * 0.1 + 255 * 0.9))
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('');
    expect((hexLuminance(`#${tinted}`) + 0.05) / (token(light[0].slice('text-'.length)) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  // The composite above is only true if the card really is white behind the
  // badge, so the background is read from the source rather than assumed.
  it('has nothing but the white card behind its fill in light', () => {
    const card = page.match(/\{#each clients as client\}\s*<div class="([^"]*)">/);
    // The two wrappers between the card and the badge, each with a class and no
    // other attribute (no inline style).
    const wrappers = page.match(
      /<div class="([^"]*)">\s*<div class="([^"]*)">\s*<h3 [^>]*>\{client\.name\}<\/h3>\s*\{#if client\.soon\}\s*<span [^>]*>Soon</
    );
    expect(card).not.toBeNull();
    expect(wrappers).not.toBeNull();
    const lightBackgrounds = (list: string) => list.split(/\s+/).filter((c) => c.startsWith('bg-'));
    expect(lightBackgrounds(card![1])).toEqual(['bg-white']);
    expect(lightBackgrounds(`${wrappers![1]} ${wrappers![2]}`)).toEqual([]);
    // app.css neither redefines white nor restyles either utility.
    expect(appCss).not.toMatch(/--color-white\s*:/);
    expect(appCss).not.toMatch(/\.bg-white|\.bg-amber-500/);
  });

  it('keeps its dark classes', () => {
    expect(classes.filter((c) => c.startsWith('dark:'))).toEqual(['dark:text-amber-400']);
  });
});

// #3115: the impersonation notice on Waiting on me sits on the page background.
it('the Waiting on me impersonation notice clears 4.5:1 in light and keeps its dark class', () => {
  const lines = readFileSync('src/routes/app/questions/+page.svelte', 'utf8')
    .split('\n')
    .filter((l) => l.includes("t('waiting.impersonating'"));
  expect(lines).toHaveLength(1);
  const classes = lines[0].match(/<p class="([^"]*)"/)![1].split(/\s+/);
  const light = classes.filter((c) => /^text-amber-\d{2,3}$/.test(c));
  expect(light).toHaveLength(1);
  expect(ratio(light[0].slice('text-'.length), 'zinc-50')).toBeGreaterThanOrEqual(4.5);
  expect(classes).toContain('dark:text-amber-300');
});
