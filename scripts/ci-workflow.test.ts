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

/** Job id → that job's text, split on the two-space keys under `jobs:`. */
const jobs = new Map(
	workflow
		.slice(workflow.indexOf('\njobs:\n') + '\njobs:\n'.length)
		.split(/^(?=  [\w-]+:$)/m)
		.filter((block) => /^  [\w-]+:$/m.test(block))
		.map((block) => [block.match(/^  ([\w-]+):$/m)![1], block] as const)
);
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

function runGate(results: Record<string, string>) {
	const env = Object.fromEntries([...resultEnv].map(([name, part]) => [name, results[part] ?? '']));
	// GitHub's default shell for a `run` step.
	return spawnSync('bash', ['-e', '-c', script], { env: { PATH: process.env.PATH, ...env } }).status;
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
