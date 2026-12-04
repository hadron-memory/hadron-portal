/**
 * portal#1550 (MCP cut P2): the refresh honors hadron-server's disabled-tool
 * switch by name. A disabled tool is skipped because it is registered through
 * the switch, not because its call text happens to miss the regex.
 *
 * The fixtures are written in S1's shape (hadron-server#3208, merge 99246d46):
 * `const off = offTeamTool(server);`, then `off(` with the quoted name on the
 * same line or the next one.
 */
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { MIN_HOSTED, SWITCH, decodeModule, mcpModules, renderAsset, scanSource, serverTools } from './refresh-hosted-mcp-tools.mjs';
import { HOSTED_MCP_TOOLS } from '../src/lib/assets/hosted-mcp-tools';

const kept = `
  server.tool(
    'hadron_kept',
    'A tool that stays.',
  );
`;
const switched = `
import { offTeamTool } from './disabledTools.js';
export function register(server: McpServer) {
  const off = offTeamTool(server); // #3082
  off(
    'hadron_gone',
    'A tool S1 disables.',
  );
  off('hadron_gone_inline',
    'Written the way agentTaskTools writes three of them.',
  );
  server.tool('hadron_kept_beside', 'Kept, in a module that also disables.');
}
`;
// A different local name, one the literal `off(` can't find.
const otherAlias = `
  const disabled = offTeamTool(server);
  disabled(
    'hadron_gone_other',
    'Disabled through a second alias.',
  );
`;
// An alias the generic regex also matches, so only the subtraction removes it.
const genericLooking = `
  const tool = offTeamTool(server);
  tool('hadron_gone_generic', 'Reads as a registration, and is disabled.');
`;
// Enough kept names to clear the floor, so the refusals below are the only reason to throw.
const many = Array.from({ length: MIN_HOSTED }, (_, i) => `server.tool('hadron_filler_${i}', 'x');`).join('\n');

describe('scanSource', () => {
  it('lists a kept tool as registered and not as switched off', () => {
    expect(scanSource(kept)).toEqual({ registered: ['hadron_kept'], switchedOff: [] });
  });

  it('reads a switched-off tool on the same line as off( and on the next', () => {
    const { switchedOff } = scanSource(switched);
    expect(switchedOff).toEqual(['hadron_gone', 'hadron_gone_inline']);
  });

  it('counts a switched-off tool as registered: the switch is a registration', () => {
    expect(scanSource(switched).registered).toEqual(['hadron_gone', 'hadron_gone_inline', 'hadron_kept_beside']);
  });

  it('resolves the alias per module, not the literal off(', () => {
    expect(scanSource(otherAlias).switchedOff).toEqual(['hadron_gone_other']);
  });

  it('resolves an alias with a type annotation', () => {
    const source = `const off: McpServer['tool'] = offTeamTool(server);\noff('hadron_gone_typed', 'x');`;
    expect(scanSource(source).switchedOff).toEqual(['hadron_gone_typed']);
  });

  it('reads a call straight through the helper', () => {
    expect(scanSource(`offTeamTool(server)('hadron_gone_direct', 'x');`).switchedOff).toEqual(['hadron_gone_direct']);
  });

  it('does not take an unrelated function called off for the switch', () => {
    expect(scanSource(`function off(n: string) {}\noff('hadron_unrelated');`).switchedOff).toEqual([]);
  });

  it('reads only the alias itself, not a longer name or a method ending in it', () => {
    const source = `const off = offTeamTool(server);\nkickoff('hadron_longer', 'x');\nthing.off('hadron_method', 'x');`;
    expect(scanSource(source).switchedOff).toEqual([]);
  });

  it('keeps one module\'s alias out of another: each source is read alone', () => {
    expect(scanSource(`off('hadron_elsewhere', 'x');`).switchedOff).toEqual([]);
  });
});

describe('serverTools', () => {
  it('hosts only the kept tool of a module pair in S1\'s shape', () => {
    const { hosted } = serverTools([kept, switched, many]);
    expect(hosted).toContain('hadron_kept');
    expect(hosted).toContain('hadron_kept_beside');
    expect(hosted.filter((n) => n.startsWith('hadron_gone'))).toEqual([]);
  });

  it('collects the switched-off names of every module', () => {
    expect(serverTools([switched, otherAlias, many]).switchedOff).toEqual(['hadron_gone', 'hadron_gone_inline', 'hadron_gone_other']);
  });

  it('subtracts a disabled call the generic regex also matches', () => {
    const { hosted, switchedOff } = serverTools([genericLooking, many]);
    expect(switchedOff).toEqual(['hadron_gone_generic']);
    expect(hosted).not.toContain('hadron_gone_generic');
  });

  it('adds up: hosted is registered minus switched off', () => {
    const { registered, switchedOff, hosted } = serverTools([kept, switched, otherAlias, many]);
    expect(registered).toHaveLength(hosted.length + switchedOff.length);
  });

  it('refuses a ref that shows no switched-off names', () => {
    expect(() => serverTools([kept, many])).toThrow(SWITCH.helper);
  });

  it('refuses a helper renamed out from under it, instead of hosting the disabled tools', () => {
    const renamed = switched.replaceAll('offTeamTool', 'teamToolOff');
    expect(() => serverTools([renamed, many])).toThrow(SWITCH.helper);
  });

  it('refuses a source below the hosted floor', () => {
    expect(() => serverTools([switched])).toThrow(/registration shape/);
  });

  // The kept tools change shape and the regex finds none; the switched-off names still count.
  it('does not let switched-off names clear the floor', () => {
    const offOnly = Array.from({ length: 71 }, (_, i) => `off('hadron_off_${i}', 'x');`).join('\n');
    expect(() => serverTools([`const off = offTeamTool(server);\n${offOnly}`])).toThrow(/registration shape/);
  });
});

describe('mcpModules', () => {
  const entry = (path: string) => ({ path });

  it('keeps the modules under src/mcp and leaves out tests and other files', () => {
    const tree = ['src/mcp/server.ts', 'src/mcp/nested/tools.ts', 'src/mcp/server.test.ts', 'src/lib/other.ts', 'src/mcp/notes.md'].map(entry);
    expect(mcpModules({ tree, truncated: false })).toEqual(['src/mcp/server.ts', 'src/mcp/nested/tools.ts']);
  });

  // hadron-server#6153 gave each module its own mcp folder; the old one is gone from those trees.
  it('keeps the modules of every mcp folder after the hadron-server#6153 move', () => {
    const tree = [
      'src/composition/mcp/server.ts',
      'src/composition/mcp/disabledTools.ts',
      'src/modules/core/mcp/nested/tools.ts',
      'src/modules/team/mcp/agentTaskTools.ts',
      'src/tools/gh/mcp/tools.ts',
      'src/modules/core/mcp/server.test.ts',
      'src/modules/team/lib/agentTasks/teamMetricsCaps.ts',
      'src/modules/team/lib/mcpClient.ts',
      'scripts/mcp/probe.ts',
      'src/modules/core/mcp/notes.md',
    ].map(entry);
    expect(mcpModules({ tree, truncated: false })).toEqual([
      'src/composition/mcp/server.ts',
      'src/composition/mcp/disabledTools.ts',
      'src/modules/core/mcp/nested/tools.ts',
      'src/modules/team/mcp/agentTaskTools.ts',
      'src/tools/gh/mcp/tools.ts',
    ]);
  });

  it('refuses a truncated tree', () => {
    expect(() => mcpModules({ tree: [entry('src/mcp/server.ts')], truncated: true })).toThrow(/truncated/);
  });
});

describe('decodeModule', () => {
  it('decodes a base64 body', () => {
    const content = Buffer.from(`server.tool('hadron_kept')`).toString('base64');
    expect(decodeModule('src/mcp/a.ts', { content, encoding: 'base64' })).toBe(`server.tool('hadron_kept')`);
  });

  // What the contents API sends above 1 MB. server.ts is 765 KB at 99246d46.
  it('refuses a file sent without a body and names it', () => {
    expect(() => decodeModule('src/mcp/server.ts', { content: '', encoding: 'none' })).toThrow('src/mcp/server.ts');
  });
});

describe('renderAsset', () => {
  const sha = '99246d46434256bb977babc2a64fb8a3d9761aa8';
  const input = { sha, date: '2026-11-04', hosted: ['hadron_a', 'hadron_b'], switchedOff: ['hadron_c'] };

  // Evaluated, not grepped: the header's prose names tools of its own.
  function evaluated(source: string) {
    const exports: Record<string, ReadonlySet<string>> = {};
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    new Function('exports', outputText)(exports);
    return exports;
  }

  it('declares both sets', () => {
    const asset = evaluated(renderAsset(input));
    expect([...asset.HOSTED_MCP_TOOLS]).toEqual(['hadron_a', 'hadron_b']);
    expect([...asset.SWITCHED_OFF_MCP_TOOLS]).toEqual(['hadron_c']);
  });

  it('names the commit, the switch and both counts in its header', () => {
    const header = renderAsset(input).split('export const')[0];
    expect(header).toContain(sha.slice(0, 12));
    expect(header).toContain(SWITCH.helper);
    expect(header).toMatch(/2 names hosted/);
    expect(header).toMatch(/1 switched off/);
  });

  it('names the folder it is given, and src/mcp/ when given none', () => {
    expect(renderAsset(input)).toContain('the modules under hadron-server `src/mcp/` at');
    const moved = renderAsset({ ...input, folder: 'src/.../mcp/' });
    expect(moved).toContain('the modules under hadron-server `src/.../mcp/` at');
    // Still one comment and two sets: a folder spelled `src/**/mcp/` would close the header early.
    expect([...evaluated(moved).HOSTED_MCP_TOOLS]).toEqual(['hadron_a', 'hadron_b']);
  });

  it('says the switched-off set is a parity input, not a list to show', () => {
    const [, docblock] = renderAsset(input).split('HOSTED_MCP_TOOLS');
    expect(docblock).toContain('only the parity test');
    expect(docblock).toContain('isn\'t a list of tools that are available');
  });
});

// Here rather than in the asset's parity test: importing this script from src/
// would pull it into `pnpm check`, which doesn't type it.
describe('the committed asset', () => {
  it('stays above the floor the script refuses under', () => {
    expect(HOSTED_MCP_TOOLS.size).toBeGreaterThanOrEqual(MIN_HOSTED);
  });
});
