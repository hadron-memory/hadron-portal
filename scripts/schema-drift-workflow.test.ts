import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #3000 — the install in schema-drift.yml's export step.
 *
 * `.hadron-server` is a sparse checkout with no package.json of its own, inside
 * a workspace that `pnpm install` has just filled. npm takes the nearest
 * ancestor with a package.json or node_modules as the project, so a bare
 * `npm install` there resolves to the portal root, walks pnpm's node_modules
 * and dies with "Cannot read properties of null (reading 'edgesOut')" before
 * any tsx is installed. `--prefix "$PWD"` pins the project to the sparse dir.
 *
 * This reads the workflow text; the install itself needs the network and is
 * proven by the repro in the PR, not here.
 */
const workflow = readFileSync(resolve(__dirname, '../.github/workflows/schema-drift.yml'), 'utf8');
const step = workflow.split(/\n\s*- name: /).find((s) => s.startsWith('Export the live server SDL')) ?? '';
const install = step.split('\n').find((l) => /\bnpm install\b/.test(l)) ?? '';

describe('portal#3000: schema-drift.yml export step', () => {
	it('finds the export step and its npm install', () => {
		expect(step).not.toBe('');
		expect(install).not.toBe('');
	});

	it('pins npm to the sparse checkout instead of the pnpm-installed workspace root', () => {
		expect(install).toContain('--prefix "$PWD"');
	});

	it('does not hide npm output', () => {
		expect(install).not.toMatch(/--silent|--loglevel[= ]silent|\s-s\b|>\s*\/dev\/null/);
	});

	it('still keeps install output off stdout so the SDL redirect stays clean', () => {
		expect(install).toMatch(/1>&2\s*$/);
	});
});
