import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * #2832 — the gate's own test. The gate is `scripts/check-conflict-markers.sh`,
 * the same rule as hadron-cli#3446.
 *
 * The marker lines are composed, never written out: this file is tracked, and
 * the gate reads it too.
 */
const ours = '<'.repeat(7);
const base = '|'.repeat(7);
const split = '='.repeat(7);
const theirs = '>'.repeat(7);

const root = resolve(__dirname, '..');
const script = join(root, 'scripts/check-conflict-markers.sh');

// A git hook exports GIT_DIR and friends, and a user's own config can change
// what git does. Neither may reach a fixture repository.
const env: Record<string, string | undefined> = {
	...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1'
};

let dir: string;

/** Write a file and stage it, which is what makes it tracked. */
function track(rel: string, body: string) {
	const path = join(dir, rel);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, body);
	execFileSync('git', ['add', '-f', '--', rel], { cwd: dir, env });
}

function check(cwd = dir, extra: Record<string, string> = {}) {
	const run = spawnSync('bash', [script], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
	return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'conflict-markers-'));
	execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, env });
	track('README.md', 'clean\n');
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('check-conflict-markers.sh', () => {
	it.each([
		['ours', `${ours} HEAD`],
		['diff3 base', `${base} merged common ancestors`],
		['separator', split],
		['theirs', `${theirs} origin/main`],
		['separator with CRLF', `${split}\r`],
		['theirs with CRLF', `${theirs} origin/main\r`]
	])('refuses a lone %s line, naming the file and line', (_name, line) => {
		track('docs/with space é.md', `one\n${line}\nthree\n`);
		const { status, output } = check();
		expect(status, output).toBe(1);
		expect(output).toContain('docs/with space é.md:2:');
	});

	it('passes clean and look-alike lines', () => {
		track(
			'notes.md',
			[
				'Title',
				'='.repeat(6),
				'Longer title',
				'='.repeat(8),
				`${split} trailing text`,
				`  ${ours} indented`,
				`x ${theirs} mid-line`,
				`"${theirs} quoted"`,
				`${ours}<`,
				`${ours}no-space`,
				`${'|'.repeat(6)} short`,
				'| a | table |',
				''
			].join('\n')
		);
		const { status, output } = check();
		expect(status, output).toBe(0);
	});

	it('reads neither untracked nor binary files', () => {
		writeFileSync(join(dir, 'untracked.txt'), `${theirs} x\n`);
		track('blob.bin', `\0\x01\n${split}\n`);
		const { status, output } = check();
		expect(status, output).toBe(0);
	});

	it('covers the whole repository from a subdirectory', () => {
		track('top.txt', `${theirs} origin/main\n`);
		track('sub/clean.txt', 'clean\n');
		const { status, output } = check(join(dir, 'sub'));
		expect(status, output).toBe(1);
		expect(output).toContain('top.txt:1:');
	});

	it('exits 2 outside a repository, where it cannot judge', () => {
		const outside = mkdtempSync(join(tmpdir(), 'conflict-markers-outside-'));
		try {
			const { status, output } = check(outside, { GIT_CEILING_DIRECTORIES: dirname(outside) });
			expect(status, output).toBe(2);
			expect(output).toContain('check-conflict-markers: not inside a git work tree');
		} finally {
			rmSync(outside, { recursive: true, force: true });
		}
	});

	it('exits 2 when git grep fails, which is not "nothing found"', () => {
		writeFileSync(join(dir, '.git', 'index'), 'not an index');
		const { status, output } = check();
		expect(status, output).toBe(2);
		expect(output).toContain('git grep failed');
	});

	it('finds this repository clean', () => {
		const { status, output } = check(root);
		expect(status, output).toBe(0);
	});
});

describe('the wiring', () => {
	// The whole workflow, comments aside: an added `if:`, `continue-on-error:`,
	// path filter or `|| true` each changes it.
	it('runs the gate on every pull request and push to main, and keeps its verdict', () => {
		const workflow = readFileSync(join(root, '.github/workflows/conflict-markers.yml'), 'utf8')
			.split('\n')
			.filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
			.join('\n');
		expect(workflow).toBe(
			[
				'name: conflict-markers',
				'on:',
				'  pull_request:',
				'  push:',
				'    branches: [main]',
				'concurrency:',
				'  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}',
				"  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
				'jobs:',
				'  conflict-markers:',
				'    runs-on: ubuntu-latest',
				'    steps:',
				'      - uses: actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0 # v7',
				'      - name: No tracked text file carries a conflict-marker line',
				'        run: bash scripts/check-conflict-markers.sh'
			].join('\n')
		);
	});

	it('is the package script `check:conflict-markers`', () => {
		const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
		expect(pkg.scripts['check:conflict-markers']).toBe('bash scripts/check-conflict-markers.sh');
	});
});
