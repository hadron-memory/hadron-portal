import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #3090 — ci.yml runs its parts at the same time, and one job named `ci`
 * reports for all of them.
 *
 * The risk in that shape is a `ci` that reads green over a part it never
 * looked at: a new job left out of `needs`, a `ci` that is skipped (GitHub
 * reads a skipped check as passing) or a result test that lets `cancelled` or
 * `skipped` through. This reads the workflow text and runs `ci`'s own script.
 */
const workflow = readFileSync(resolve(__dirname, '../.github/workflows/ci.yml'), 'utf8');

/**
 * Job id → that job's text. There is no YAML parser among the dependencies, so
 * this fails closed: every line under `jobs:` indented by two spaces must be a
 * job key it can read, or a comment. A line it skipped would be a job that `ci`
 * never has to wait for.
 */
function jobsOf(text: string) {
	const header = text.match(/^jobs:(?:[ \t]+#.*|[ \t]*)\n/m);
	if (!header) throw new Error('no `jobs:` header this guard can read');
	const key = /^  ([\w-]+):[ \t]*(?:[ \t]#.*)?$/;
	const found = new Map<string, string>();
	let id = '';
	for (const line of text.slice(header.index! + header[0].length).split('\n')) {
		if (/^[^ #]/.test(line)) break; // the next top-level key ends the mapping
		if (/^ {0,2}[^ #]/.test(line)) {
			const match = line.match(key);
			if (!match) throw new Error(`unrecognised line under jobs: ${JSON.stringify(line)}`);
			id = match[1];
		}
		if (id) found.set(id, `${found.get(id) ?? ''}${line}\n`);
	}
	return found;
}
const jobs = jobsOf(workflow);
const gate = jobs.get('ci') ?? '';
const parts = [...jobs.keys()].filter((id) => id !== 'ci');
const needs = (gate.match(/^    needs: \[(.*)\]$/m)?.[1] ?? '').split(',').map((s) => s.trim());

/** Env name → the part whose result it carries. */
const resultEnv = new Map(
	[...gate.matchAll(/^          (\w+): \$\{\{ needs\.([\w-]+)\.result \}\}$/gm)].map(
		(m) => [m[1], m[2]] as const
	)
);
// Only a script that reads those names is run here: any other job's `run` block
// would execute real CI commands in the checkout.
const script = resultEnv.size
	? (gate.split(/^        run: \|\n/m)[1] ?? '').replace(/^          /gm, '')
	: '';

function runScript(source: string, env: Record<string, string>, timeout = 5000) {
	// GitHub's default shell for a `run` step.
	return spawnSync('bash', ['-e', '-c', source], {
		env: { PATH: process.env.PATH, ...env },
		encoding: 'utf8',
		timeout,
		// The call is synchronous: a signal the script can ignore would not end it.
		killSignal: 'SIGKILL'
	});
}
/** `ci`'s exit status for those results, after checking the script ran to its own end. */
function runGate(results: Record<string, string>) {
	const env = Object.fromEntries([...resultEnv].map(([name, part]) => [name, results[part] ?? '']));
	const { status, signal, error, stderr } = runScript(script, env);
	expect({ error: error?.message, signal, stderr }).toEqual({
		error: undefined,
		signal: null,
		stderr: ''
	});
	return status;
}
const allSucceeded = Object.fromEntries(parts.map((part) => [part, 'success']));

describe('portal#3090: the ci result job', () => {
	it('has parts to wait for', () => {
		expect(parts.length).toBeGreaterThanOrEqual(4);
		expect(script).not.toBe('');
	});

	it('needs every other job and reads every result', () => {
		expect([...needs].sort()).toEqual([...parts].sort());
		expect([...resultEnv.values()].sort()).toEqual([...parts].sort());
	});

	it('runs even when a part failed or was cancelled', () => {
		expect(gate).toMatch(/^    if: always\(\)$/m);
	});

	it('gives every job a timeout', () => {
		for (const [id, block] of jobs) expect(block, id).toMatch(/^    timeout-minutes: \d+$/m);
	});

	it('passes when every part succeeded', () => {
		expect(script).not.toBe('');
		expect(runGate(allSucceeded)).toBe(0);
	});

	it.each(['failure', 'cancelled', 'skipped', ''])('fails when any one part is "%s"', (result) => {
		for (const part of parts) {
			expect(script).not.toBe('');
			expect(runGate({ ...allSucceeded, [part]: result }), part).toBe(1);
		}
	});
});

describe('portal#3101 review: the guard itself fails closed', () => {
	const withJob = (line: string) =>
		`on: push\n\njobs:\n  one:\n    runs-on: x\n${line}\n    runs-on: x\n  ci:\n    runs-on: x\n`;

	it('sees a job whose key carries an inline comment', () => {
		expect([...jobsOf(withJob('  lint: # Static checks')).keys()]).toEqual(['one', 'lint', 'ci']);
	});

	it.each(['  "lint":', "  'lint':", '  lint: { runs-on: x }', '  lint : ', '  lint: &anchor'])(
		'refuses a job line it cannot read: %s',
		(line) => {
			expect(() => jobsOf(withJob(line))).toThrow(/unrecognised line under jobs/);
		}
	);

	const two = '  one:\n    runs-on: x\n  ci:\n    runs-on: x\n';

	it('reads a commented `jobs:` header', () => {
		expect([...jobsOf(`on: push\njobs: # CI jobs\n${two}`).keys()]).toEqual(['one', 'ci']);
	});

	it('refuses a workflow with no `jobs:` header it can read', () => {
		expect(() => jobsOf(`on: push\njobs: { one: {} }\n`)).toThrow(/no `jobs:` header/);
	});

	it('stops at the next top-level key', () => {
		const text = `jobs:\n${two}\n# why\nconcurrency:\n  group: x\n`;
		expect([...jobsOf(text).keys()]).toEqual(['one', 'ci']);
	});

	it('kills a script that ignores SIGTERM', () => {
		const started = Date.now();
		const run = runScript('trap "" TERM; sleep 4; true', {}, 200);
		expect(run.signal).toBe('SIGKILL');
		expect(Date.now() - started).toBeLessThan(3000);
	}, 10_000);

	it('stops a script that hangs', () => {
		const run = runScript('sleep 4; true', {}, 200);
		expect((run.error as NodeJS.ErrnoException | undefined)?.code).toBe('ETIMEDOUT');
	}, 10_000);
});
