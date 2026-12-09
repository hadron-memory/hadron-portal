/**
 * #891 — `pnpm gql:schema` exports a NAMED git revision, never a working tree.
 *
 * Every fixture is disposable: a bare "remote" and clones of it in the OS temp
 * directory, built per test. Nothing here touches a real hadron-server checkout,
 * which is the whole point of the change — the old script read whatever that
 * checkout held, and in a shared workspace that was another worker's branch.
 *
 * The exporter in the fixtures is the server's own, verbatim, so what runs is
 * what `pnpm gql:schema` runs: two files out of git, the portal's `graphql`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPORTER,
  MANIFEST,
  manifestFilesAt,
  MOVED_OPTIONAL_IMPORTS,
  MOVED_TYPEDEFS,
  OPTIONAL_IMPORTS,
  RefreshError,
  TYPEDEFS,
  parseArgs,
  readProvenance,
  refresh,
} from './refresh-schema.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Inside the repo, so the fixtures' `graphql` import resolves to the portal's
// copy exactly as it does for a real run. Gitignored, and removed after each run.
const WORK_ROOT = join(REPO, '.gql-schema-export');

/** hadron-server's exporter, verbatim (scripts/export-graphql-sdl.mjs). */
const REAL_EXPORTER = `import { buildSchema, printSchema, lexicographicSortSchema } from 'graphql';
import { typeDefs } from '../src/api/graphql/schema/typeDefs.js';

try {
  const schema = lexicographicSortSchema(buildSchema(typeDefs));
  process.stdout.write(printSchema(schema) + '\\n');
} catch (e) {
  console.error('✗ GraphQL SDL failed to build:');
  console.error(e);
  process.exit(1);
}
`;

// A type annotation on purpose: the fixture must exercise type stripping, not
// pass because today's typeDefs.ts happens to be plain JavaScript.
const typeDefs = (field: string) => `export const typeDefs: string = \`#graphql
  type Query {
    ${field}: String
  }
\`;
`;

const temps: string[] = [];
function temp(prefix: string) {
  const d = mkdtempSync(join(tmpdir(), `gil-891-${prefix}-`));
  temps.push(d);
  return d;
}
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

function commitFiles(dir: string, files: Record<string, string>, message: string) {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

/**
 * A bare "remote" whose main holds `field`, and a clone of it — the clone's
 * origin/main is current until the remote moves.
 */
function serverFixture(field = 'alpha') {
  const remote = temp('remote');
  git(remote, 'init', '-q', '--bare');
  const seed = temp('seed');
  git(seed, 'init', '-q');
  const sha = commitFiles(seed, { [EXPORTER]: REAL_EXPORTER, [TYPEDEFS]: typeDefs(field) }, `schema ${field}`);
  git(seed, 'push', '-q', remote, 'HEAD:refs/heads/main');
  const server = temp('server');
  execFileSync('git', ['clone', '-q', remote, server], { stdio: 'ignore' });
  return { remote, seed, server, sha };
}

/** A throwaway portal root holding only the snapshot the refresh writes. */
function portalFixture(existing = '# the old snapshot\ntype Query { old: String }\n') {
  const root = temp('portal');
  mkdirSync(join(root, 'schema'));
  writeFileSync(join(root, 'schema', 'schema.graphql'), existing);
  return root;
}

const snapshot = (root: string) => readFileSync(join(root, 'schema', 'schema.graphql'), 'utf8');

function run(opts: { portalRoot: string; server: string; rev?: string; allowStale?: boolean }) {
  const log: string[] = [];
  const result = refresh({ ...opts, workRoot: WORK_ROOT, log: (l: string) => log.push(l) });
  return { result, log };
}

describe('the source is a git revision, never the working tree', () => {
  it('exports the NAMED commit — not the checked-out branch, not uncommitted edits', () => {
    const { server, sha } = serverFixture('alpha');
    // The shared-checkout shape #891 is about: somebody else's branch, and
    // uncommitted work on top of it.
    git(server, 'switch', '-q', '-c', 'someone-elses-branch');
    commitFiles(server, { [TYPEDEFS]: typeDefs('branchOnly') }, 'branch work');
    writeFileSync(join(server, TYPEDEFS), typeDefs('uncommitted'));

    const portal = portalFixture();
    run({ portalRoot: portal, server, rev: sha });

    const out = snapshot(portal);
    expect(out).toContain('alpha: String');
    expect(out).not.toContain('branchOnly');
    expect(out).not.toContain('uncommitted');
    expect(readProvenance(join(portal, 'schema', 'schema.graphql'))).toMatchObject({ sha, rev: sha });
  });

  it('defaults to origin/main and exports it when it matches the remote', () => {
    const { server, sha } = serverFixture('alpha');
    git(server, 'switch', '-q', '-c', 'elsewhere');
    commitFiles(server, { [TYPEDEFS]: typeDefs('branchOnly') }, 'branch work');

    const portal = portalFixture();
    const { log } = run({ portalRoot: portal, server });
    expect(snapshot(portal)).toContain('alpha: String');
    expect(readProvenance(join(portal, 'schema', 'schema.graphql'))).toMatchObject({ sha, rev: 'origin/main' });
    // The source is SAID, not assumed.
    expect(log.join('\n')).toContain(sha.slice(0, 12));
    expect(log.join('\n')).not.toContain('lags the remote');
  });

  it('writes nothing into the server checkout, and leaves a symlinked node_modules alone', () => {
    const { server, sha } = serverFixture('alpha');
    // A node_modules that is a symlink into someone else's tree — the shape
    // pnpm offered to delete during #879.
    const deps = temp('someone-elses-deps');
    writeFileSync(join(deps, 'sentinel'), 'do not touch');
    symlinkSync(deps, join(server, 'node_modules'));
    const before = { status: git(server, 'status', '--porcelain', '--ignored'), files: readdirSync(server).sort() };

    run({ portalRoot: portalFixture(), server, rev: sha });

    expect(git(server, 'status', '--porcelain', '--ignored')).toBe(before.status);
    expect(readdirSync(server).sort()).toEqual(before.files);
    expect(lstatSync(join(server, 'node_modules')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(server, 'node_modules'))).toBe(deps);
    expect(readFileSync(join(deps, 'sentinel'), 'utf8')).toBe('do not touch');
  });
});

describe('a module typeDefs imports comes along when the revision has it', () => {
  // hadron-server#4848: typeDefs.ts imports the team-metrics caps by their `.js` spelling.
  const CAPS = 'export const METRICS_IDS_CAP = 200;\n';
  const withCaps = `import { METRICS_IDS_CAP } from '../../../lib/agentTasks/teamMetricsCaps.js';
export const typeDefs: string = \`#graphql
  type Query {
    ids: String
    "at most \${METRICS_IDS_CAP}"
    capped: String
  }
\`;
`;

  it('exports a typeDefs that imports the caps module', () => {
    const fx = serverFixture('alpha');
    const sha = commitFiles(fx.seed, { [TYPEDEFS]: withCaps, [OPTIONAL_IMPORTS[0]]: CAPS }, 'caps');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    git(fx.server, 'fetch', '-q', 'origin');

    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: sha });
    expect(snapshot(portal)).toContain('at most 200');
  });

  it('still refuses loudly when the revision imports a module nobody copies', () => {
    const fx = serverFixture('alpha');
    const sha = commitFiles(fx.seed, { [TYPEDEFS]: withCaps }, 'caps import without the module');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    git(fx.server, 'fetch', '-q', 'origin');

    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(RefreshError);
    expect(snapshot(portal)).toContain('the old snapshot');
  });
});

describe('a revision from either side of the hadron-server#6153 folder move', () => {
  // The move took typeDefs.ts and the caps module into per-module folders, and
  // the two import lines that reach them changed with it (both as in the server PR).
  const MOVED_EXPORTER = REAL_EXPORTER.replace('../src/api/graphql/schema/', '../src/composition/api/graphql/schema/');
  const CAPS = 'export const METRICS_IDS_CAP = 200;\n';
  const movedWithCaps = `import { METRICS_IDS_CAP } from '../../../../modules/team/lib/agentTasks/teamMetricsCaps.js';
export const typeDefs: string = \`#graphql
  type Query {
    moved: String
    "at most \${METRICS_IDS_CAP}"
    capped: String
  }
\`;
`;

  /** The fixture's main moves on to the new layout: the old typeDefs is gone, as after the real move. */
  function moved(fx: ReturnType<typeof serverFixture>, files: Record<string, string>) {
    git(fx.seed, 'rm', '-q', TYPEDEFS);
    const sha = commitFiles(fx.seed, { [EXPORTER]: MOVED_EXPORTER, ...files }, 'move src/ into per-module folders');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    git(fx.server, 'fetch', '-q', 'origin');
    return sha;
  }

  it('exports typeDefs and the caps module from their moved paths', () => {
    const fx = serverFixture('alpha');
    const sha = moved(fx, { [MOVED_TYPEDEFS]: movedWithCaps, [MOVED_OPTIONAL_IMPORTS[0]]: CAPS });

    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: sha });
    expect(snapshot(portal)).toContain('moved: String');
    expect(snapshot(portal)).toContain('at most 200');
    expect(existsSync(WORK_ROOT)).toBe(false);
  });

  it('exports the commit before the move and the one after it from the same clone', () => {
    const fx = serverFixture('alpha');
    const after = moved(fx, { [MOVED_TYPEDEFS]: typeDefs('moved') });

    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: fx.sha });
    expect(snapshot(portal)).toContain('alpha: String');
    run({ portalRoot: portal, server: fx.server, rev: after });
    expect(snapshot(portal)).toContain('moved: String');
    expect(snapshot(portal)).not.toContain('alpha');
  });

  it('refuses a moved revision whose caps module is missing, as it does on the old layout', () => {
    const fx = serverFixture('alpha');
    const sha = moved(fx, { [MOVED_TYPEDEFS]: movedWithCaps });

    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(/exporter failed/);
    expect(snapshot(portal)).toContain('the old snapshot');
  });
});

describe("a revision whose schema text is in parts (hadron-server#6153): the server's manifest says which files", () => {
  // From hadron-server#6153 on the schema text is one file per module, joined by the composition's typeDefs.ts.
  // The file names below are the server's, but nothing in refresh-schema.mjs names them: they come from the manifest.
  const PARTS_EXPORTER = REAL_EXPORTER.replace('../src/api/graphql/schema/', '../src/composition/api/graphql/schema/');
  const COMPOSITION = 'src/composition/api/graphql/schema/typeDefs.ts';
  const BASE = 'src/shared/api/graphql/schema/typeDefs.ts';
  const AUTH = 'src/modules/auth/api/graphql/schema/typeDefs.ts';
  const NEXT = 'src/modules/core/api/graphql/schema/typeDefs.ts';
  const CAPS_FILE = 'src/modules/team/lib/agentTasks/teamMetricsCaps.ts';
  const files: Record<string, string> = {
    [EXPORTER]: PARTS_EXPORTER,
    [BASE]: 'export const baseTypeDefs: string = `#graphql\n  scalar DateTime\n`;\n',
    [AUTH]: 'export const authTypeDefs: string = `#graphql\n  type User { id: ID! since: DateTime }\n  extend type Query { me: User }\n`;\n',
    [CAPS_FILE]: 'export const METRICS_IDS_CAP = 200;\n',
    [COMPOSITION]: `import { METRICS_IDS_CAP } from '../../../../modules/team/lib/agentTasks/teamMetricsCaps.js';
import { baseTypeDefs } from '../../../../shared/api/graphql/schema/typeDefs.js';
import { authTypeDefs } from '../../../../modules/auth/api/graphql/schema/typeDefs.js';
const restTypeDefs: string = \`#graphql
  type Query {
    "at most \${METRICS_IDS_CAP}"
    capped: String
  }
\`;
export const typeDefs: string = [baseTypeDefs, restTypeDefs, authTypeDefs].join('\\n');
`,
  };
  const manifestOf = (paths: string[]) => `# GENERATED by scripts/check-sdl-export-manifest.mjs\n# one path per line\n${paths.join('\n')}\n`;

  /** The fixture's main moves on to a schema in parts, with the manifest the server would commit beside it. */
  function inParts(fx: ReturnType<typeof serverFixture>, extra: Record<string, string> = {}, manifest?: string) {
    git(fx.seed, 'rm', '-q', TYPEDEFS);
    const all = { ...files, ...extra };
    const listed = Object.keys(all).sort();
    const sha = commitFiles(fx.seed, { ...all, [MANIFEST]: manifest ?? manifestOf(listed) }, 'the schema text in parts');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    git(fx.server, 'fetch', '-q', 'origin');
    return sha;
  }

  it('exports a schema held in several files, none of which this script names', () => {
    const fx = serverFixture('alpha');
    const sha = inParts(fx);
    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: sha });
    expect(snapshot(portal)).toContain('scalar DateTime');
    expect(snapshot(portal)).toContain('me: User');
    expect(snapshot(portal)).toContain('since: DateTime');
    expect(snapshot(portal)).toContain('at most 200');
    expect(existsSync(WORK_ROOT)).toBe(false);
  });

  it('a part the next module adds comes along with no change here', () => {
    const fx = serverFixture('alpha');
    const sha = inParts(fx, {
      [NEXT]: 'export const coreTypeDefs: string = `#graphql\n  extend type Query { nextModule: String }\n`;\n',
      [COMPOSITION]: files[COMPOSITION]
        .replace("import { authTypeDefs }", "import { coreTypeDefs } from '../../../../modules/core/api/graphql/schema/typeDefs.js';\nimport { authTypeDefs }")
        .replace('[baseTypeDefs, restTypeDefs, authTypeDefs]', '[baseTypeDefs, restTypeDefs, authTypeDefs, coreTypeDefs]'),
    });
    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: sha });
    expect(snapshot(portal)).toContain('nextModule: String');
    expect(snapshot(portal)).toContain('me: User');
  });

  it('the manifest decides, not the lists of the older layouts: a file it leaves out is not copied', () => {
    const fx = serverFixture('alpha');
    // The caps module is in the commit and in MOVED_OPTIONAL_IMPORTS, but the manifest does not list it.
    const sha = inParts(fx, {}, manifestOf(Object.keys(files).filter((f) => f !== CAPS_FILE).sort()));
    expect(MOVED_OPTIONAL_IMPORTS).toContain(CAPS_FILE);
    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(/exporter failed/);
    expect(snapshot(portal)).toContain('the old snapshot');
  });

  it('refuses a manifest that lists a file the commit does not have, naming it', () => {
    const fx = serverFixture('alpha');
    const sha = inParts(fx, {}, manifestOf([...Object.keys(files), 'src/modules/gone/api/graphql/schema/typeDefs.ts'].sort()));
    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(/lists src\/modules\/gone\/api\/graphql\/schema\/typeDefs\.ts, which that commit does not have/);
    expect(snapshot(portal)).toContain('the old snapshot');
    expect(existsSync(WORK_ROOT)).toBe(false);
  });

  it.each([
    ['a parent segment', '../outside.ts'],
    ['a parent segment inside', 'src/../../outside.ts'],
    ['an absolute path', '/etc/hostname'],
    ['a home path', '~/outside.ts'],
    ['a dot segment', './scripts/export-graphql-sdl.mjs'],
    ['a space', 'src/a b.ts'],
  ])('refuses a manifest entry that is not a plain relative path: %s', (_name, entry) => {
    const fx = serverFixture('alpha');
    const sha = inParts(fx, {}, manifestOf([...Object.keys(files), entry]));
    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(/not a plain relative path/);
    expect(snapshot(portal)).toContain('the old snapshot');
    expect(existsSync(WORK_ROOT)).toBe(false);
  });

  it('refuses a manifest that does not list the exporter', () => {
    const fx = serverFixture('alpha');
    const sha = inParts(fx, {}, manifestOf(Object.keys(files).filter((f) => f !== EXPORTER).sort()));
    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: sha })).toThrow(/does not list scripts\/export-graphql-sdl\.mjs/);
    expect(snapshot(portal)).toContain('the old snapshot');
  });

  it('reads the manifest of the NAMED commit: a revision from before it is exported from the older lists', () => {
    const fx = serverFixture('alpha');
    const after = inParts(fx);
    expect(manifestFilesAt(fx.server, fx.sha)).toBeNull();
    expect(manifestFilesAt(fx.server, after)).toEqual(Object.keys(files).sort());
    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: fx.sha });
    expect(snapshot(portal)).toContain('alpha: String');
    run({ portalRoot: portal, server: fx.server, rev: after });
    expect(snapshot(portal)).toContain('me: User');
    expect(snapshot(portal)).not.toContain('alpha');
  });

  it('a one-file schema with a manifest (hadron-server main before the cut) is exported from the manifest too', () => {
    const fx = serverFixture('alpha');
    git(fx.seed, 'rm', '-q', TYPEDEFS);
    const sha = commitFiles(fx.seed, {
      [EXPORTER]: PARTS_EXPORTER,
      [COMPOSITION]: typeDefs('oneFile'),
      [MANIFEST]: manifestOf([EXPORTER, COMPOSITION]),
    }, 'one file, with a manifest');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    git(fx.server, 'fetch', '-q', 'origin');
    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: sha });
    expect(snapshot(portal)).toContain('oneFile: String');
  });
});

describe('a stale default is refused, an explicit revision is not', () => {
  function advanceRemote(fx: ReturnType<typeof serverFixture>) {
    const newer = commitFiles(fx.seed, { [TYPEDEFS]: typeDefs('newer') }, 'newer');
    git(fx.seed, 'push', '-q', fx.remote, 'HEAD:refs/heads/main');
    return newer;
  }

  it('refuses origin/main when the remote has moved on, naming both commits — snapshot untouched', () => {
    const fx = serverFixture('alpha');
    const newer = advanceRemote(fx);
    const portal = portalFixture();
    const before = snapshot(portal);

    expect(() => run({ portalRoot: portal, server: fx.server })).toThrow(RefreshError);
    try {
      run({ portalRoot: portal, server: fx.server });
    } catch (e) {
      expect(String((e as Error).message)).toContain(fx.sha.slice(0, 7));
      expect(String((e as Error).message)).toContain(newer.slice(0, 7));
      expect(String((e as Error).message)).toContain('fetch origin main');
    }
    expect(snapshot(portal)).toBe(before);
  });

  it('--allow-stale exports the local ref anyway, and says so', () => {
    const fx = serverFixture('alpha');
    advanceRemote(fx);
    const portal = portalFixture();
    const { log } = run({ portalRoot: portal, server: fx.server, allowStale: true });
    expect(snapshot(portal)).toContain('alpha: String');
    expect(log.join('\n')).toContain('lags the remote');
  });

  it('an explicit --rev is the caller\'s choice and is not second-guessed against the remote', () => {
    const fx = serverFixture('alpha');
    advanceRemote(fx);
    const portal = portalFixture();
    run({ portalRoot: portal, server: fx.server, rev: fx.sha });
    expect(snapshot(portal)).toContain('alpha: String');
  });

  it('when the remote cannot be asked, it exports and SAYS it could not check', () => {
    const fx = serverFixture('alpha');
    rmSync(fx.remote, { recursive: true, force: true }); // offline, in effect
    const portal = portalFixture();
    const { log } = run({ portalRoot: portal, server: fx.server });
    expect(snapshot(portal)).toContain('alpha: String');
    expect(log.join('\n')).toContain('could not ask the remote');
  });
});

describe('failures leave the snapshot exactly as it was', () => {
  it('a revision whose SDL does not build', () => {
    const fx = serverFixture('alpha');
    const bad = commitFiles(fx.server, { [TYPEDEFS]: 'export const typeDefs: string = `type Query {`;\n' }, 'broken');
    const portal = portalFixture();
    const before = snapshot(portal);
    expect(() => run({ portalRoot: portal, server: fx.server, rev: bad })).toThrow(/exporter failed/);
    expect(snapshot(portal)).toBe(before);
    expect(existsSync(WORK_ROOT)).toBe(false);
  });

  it('an exporter that succeeds with no output', () => {
    const fx = serverFixture('alpha');
    const silent = commitFiles(fx.server, { [EXPORTER]: 'process.exit(0);\n' }, 'silent');
    const portal = portalFixture();
    const before = snapshot(portal);
    expect(() => run({ portalRoot: portal, server: fx.server, rev: silent })).toThrow(/no output/);
    expect(snapshot(portal)).toBe(before);
  });

  it('a revision that does not exist, or a repository that is not hadron-server', () => {
    const fx = serverFixture('alpha');
    const portal = portalFixture();
    expect(() => run({ portalRoot: portal, server: fx.server, rev: 'no-such-branch' })).toThrow(/does not exist/);
    const other = temp('not-server');
    git(other, 'init', '-q');
    commitFiles(other, { 'README.md': 'hi' }, 'unrelated');
    expect(() => run({ portalRoot: portal, server: other, rev: 'HEAD' })).toThrow(/really hadron-server/);
    expect(() => run({ portalRoot: portal, server: join(other, 'missing') })).toThrow(/no hadron-server checkout/);
  });

  it('a default origin/main that was never fetched names the fix', () => {
    const lone = temp('lone');
    git(lone, 'init', '-q');
    commitFiles(lone, { [EXPORTER]: REAL_EXPORTER, [TYPEDEFS]: typeDefs('alpha') }, 'no remote');
    expect(() => run({ portalRoot: portalFixture(), server: lone })).toThrow(/origin\/main.*does not exist.*--rev/s);
  });
});

describe('parseArgs', () => {
  it('reads --rev, --server and --allow-stale, and HADRON_SERVER_DIR as the default server', () => {
    expect(parseArgs(['--rev', 'abc', '--allow-stale'], { HADRON_SERVER_DIR: '/s' })).toMatchObject({
      rev: 'abc',
      server: '/s',
      allowStale: true,
    });
    expect(parseArgs(['--server', '/x'], { HADRON_SERVER_DIR: '/s' }).server).toBe('/x');
  });

  it('refuses a flag without its value and anything it does not know', () => {
    expect(() => parseArgs(['--rev'], {})).toThrow(RefreshError);
    expect(() => parseArgs(['--rev', '--allow-stale'], {})).toThrow(RefreshError);
    expect(() => parseArgs(['--force'], {})).toThrow(/unknown argument/);
  });
});
