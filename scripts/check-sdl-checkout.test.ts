import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSdlCheckout, MANIFEST, manifestEntries } from './check-sdl-checkout.mjs';

/**
 * hadron-server#6153: the server's schema text is one file per module. schema-drift.yml takes those files by
 * pattern, and scripts/check-sdl-checkout.mjs fails the run, naming the file, when the server's own list of what
 * its SDL export imports (scripts/sdl-export-files.txt) names one the checkout lacks.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'check-sdl-checkout.mjs');
const workflow = readFileSync(resolve(HERE, '../.github/workflows/schema-drift.yml'), 'utf8');

const temps: string[] = [];
afterEach(() => {
	while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});
function checkout(files: Record<string, string>) {
	const dir = mkdtempSync(join(tmpdir(), 'sdl-checkout-'));
	temps.push(dir);
	for (const [path, body] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), body);
	}
	return dir;
}
const manifestOf = (paths: string[]) => `# GENERATED\n# one path per line\n\n${paths.join('\n')}\n`;

/** hadron-server's manifest once auth's part of the schema text is cut out (hadron-server#6153). */
const IN_PARTS = [
	'scripts/export-graphql-sdl.mjs',
	'src/composition/api/graphql/schema/typeDefs.ts',
	'src/modules/auth/api/graphql/schema/typeDefs.ts',
	'src/modules/team/lib/agentTasks/teamMetricsCaps.ts',
	'src/shared/api/graphql/schema/typeDefs.ts',
];
/** The manifests of the layouts before it, which the workflow must keep covering. */
const ONE_FILE = ['scripts/export-graphql-sdl.mjs', 'src/composition/api/graphql/schema/typeDefs.ts', 'src/modules/team/lib/agentTasks/teamMetricsCaps.ts'];
const BEFORE_THE_MOVE = ['scripts/export-graphql-sdl.mjs', 'src/api/graphql/schema/typeDefs.ts', 'src/lib/agentTasks/teamMetricsCaps.ts'];

describe('check-sdl-checkout', () => {
	it('reads the manifest: one path per line, comments and blank lines skipped', () => {
		expect(manifestEntries('# a\n\n  a.ts  \n# b\nsrc/b.ts\n')).toEqual(['a.ts', 'src/b.ts']);
	});

	it('passes a checkout that holds every listed file', () => {
		const dir = checkout({ [MANIFEST]: manifestOf(IN_PARTS), ...Object.fromEntries(IN_PARTS.map((f) => [f, 'x'])) });
		expect(checkSdlCheckout(dir)).toEqual({ ok: true, files: IN_PARTS, errors: [] });
		const run = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
		expect(run.status).toBe(0);
		expect(run.stdout).toContain('all 5 files');
	});

	it('fails a checkout that lacks a listed file, naming each one and the fix', () => {
		const held = IN_PARTS.filter((f) => !f.includes('/auth/') && !f.includes('/shared/'));
		const dir = checkout({ [MANIFEST]: manifestOf(IN_PARTS), ...Object.fromEntries(held.map((f) => [f, 'x'])) });
		const result = checkSdlCheckout(dir);
		expect(result.ok).toBe(false);
		expect(result.errors).toHaveLength(1);
		expect(result.errors[0]).toContain('  src/modules/auth/api/graphql/schema/typeDefs.ts\n');
		expect(result.errors[0]).toContain('  src/shared/api/graphql/schema/typeDefs.ts\n');
		expect(result.errors[0]).not.toContain('teamMetricsCaps');
		expect(result.errors[0]).toContain('.github/workflows/schema-drift.yml');
		const run = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
		expect(run.status).toBe(1);
		expect(run.stderr).toContain('::error::');
		expect(run.stderr).toContain('src/shared/api/graphql/schema/typeDefs.ts');
	});

	it('a directory at a listed path is not the file', () => {
		const dir = checkout({ [MANIFEST]: manifestOf(['a/b.ts']), 'a/b.ts/c': 'x' });
		expect(checkSdlCheckout(dir).ok).toBe(false);
	});

	it('fails when the checkout has no manifest, and says what that means', () => {
		const result = checkSdlCheckout(checkout({ 'scripts/export-graphql-sdl.mjs': 'x' }));
		expect(result.ok).toBe(false);
		expect(result.errors[0]).toContain(`no ${MANIFEST}`);
	});

	it('fails an empty manifest', () => {
		expect(checkSdlCheckout(checkout({ [MANIFEST]: '# nothing\n' })).errors).toEqual([`${MANIFEST} lists no file`]);
	});

	it.each(['../outside.ts', '/etc/hostname', 'src/../../x.ts', './a.ts', 'a b.ts'])('refuses the entry %s without looking for it', (entry) => {
		const dir = checkout({ [MANIFEST]: manifestOf(['ok.ts', entry]), 'ok.ts': 'x' });
		const result = checkSdlCheckout(dir);
		expect(result.ok).toBe(false);
		expect(result.errors).toEqual([`${MANIFEST} lists ${JSON.stringify(entry)}, which is not a plain relative path`]);
	});

	it('exits 2 without exactly one argument', () => {
		expect(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status).toBe(2);
		expect(spawnSync(process.execPath, [SCRIPT, 'a', 'b'], { encoding: 'utf8' }).status).toBe(2);
	});
});

describe('schema-drift.yml covers what the server lists', () => {
	const steps = workflow.split(/\n\s*- name: /);
	const checkoutStep = steps.find((s) => s.startsWith('Check out hadron-server SDL source')) ?? '';
	const patterns = (checkoutStep.match(/sparse-checkout: \|\n((?: {12}\S.*\n)+)/)?.[1] ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
	/** A non-cone sparse pattern as git reads it here: `*` is any run of characters within one path segment. */
	const covers = (pattern: string, path: string) =>
		new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`).test(path);
	const covered = (path: string) => patterns.some((pattern) => covers(pattern, path));

	it('finds the sparse list, and it is not in cone mode (patterns are read as patterns)', () => {
		expect(patterns.length).toBeGreaterThan(4);
		expect(checkoutStep).toContain('sparse-checkout-cone-mode: false');
	});

	it.each([
		['the schema in parts', IN_PARTS],
		['one schema file, after the folder move', ONE_FILE],
		['one schema file, before the folder move', BEFORE_THE_MOVE],
	])('every file of the manifest is covered: %s', (_name, files) => {
		expect(files.filter((file) => !covered(file))).toEqual([]);
	});

	it('the manifest itself is checked out', () => {
		expect(covered(MANIFEST)).toBe(true);
	});

	it("a module that is cut out later is covered with no change: its part is a typeDefs.ts in its schema folder", () => {
		for (const module of ['core', 'platform', 'proj', 'team', 'anything']) {
			expect(covered(`src/modules/${module}/api/graphql/schema/typeDefs.ts`)).toBe(true);
		}
		expect(covered('src/tools/webfetch/api/graphql/schema/typeDefs.ts')).toBe(true);
	});

	it('the patterns take schema text and the two named files only, nothing else of the private repository', () => {
		for (const path of [
			'src/modules/auth/api/graphql/schema/resolvers.ts',
			'src/modules/auth/lib/auth/jwt.ts',
			'src/modules/auth/api/graphql/schema/deep/typeDefs.ts',
			'src/modules/a/b/api/graphql/schema/typeDefs.ts',
			'prisma/schema.prisma',
			'.env',
			'scripts/docker-start.sh',
		]) {
			expect(covered(path), path).toBe(false);
		}
		expect(patterns.filter((p) => p.includes('*')).every((p) => p.endsWith('/api/graphql/schema/typeDefs.ts'))).toBe(true);
		expect(patterns.some((p) => p.includes('**'))).toBe(false);
	});

	it('the completeness check runs between the checkout and the export, and is not allowed to fail quietly', () => {
		const names = steps.map((s) => s.split('\n')[0]);
		const at = (prefix: string) => names.findIndex((n) => n.startsWith(prefix));
		expect(at('Check out hadron-server SDL source')).toBeGreaterThan(0);
		expect(at('Check that the checkout holds every file the export imports')).toBe(at('Check out hadron-server SDL source') + 1);
		expect(at('Export the live server SDL')).toBe(at('Check that the checkout holds every file the export imports') + 1);
		const step = steps.find((s) => s.startsWith('Check that the checkout holds every file the export imports')) ?? '';
		expect(step).toContain('run: node scripts/check-sdl-checkout.mjs .hadron-server');
		expect(step).toContain("if: steps.gate.outputs.enabled == 'true'");
		expect(step).not.toContain('continue-on-error');
	});
});
