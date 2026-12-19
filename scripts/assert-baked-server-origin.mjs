#!/usr/bin/env node
/**
 * AT0.15485 — the command the Dockerfile runs right after `vite build` for the
 * own-server target. Fails the image unless the build's CSP `connect-src` carries
 * the origin of PUBLIC_SERVER_URL. The check itself is in baked-server-origin.mjs.
 *
 * Usage: PUBLIC_SERVER_URL=<origin> node scripts/assert-baked-server-origin.mjs [build/server]
 *
 * No entry-point guard: this file only ever runs as the command, so there is no
 * path on which it exits 0 without having checked.
 */
import { bakedServerOriginProblem } from './baked-server-origin.mjs';

const dir = process.argv[2] ?? 'build/server';
const problem = bakedServerOriginProblem(process.env.PUBLIC_SERVER_URL, dir);
if (problem) {
  console.error(`assert-baked-server-origin: ${problem}`);
  process.exit(1);
}
console.log(`assert-baked-server-origin: ${new URL(process.env.PUBLIC_SERVER_URL).origin} is an entry of the CSP connect-src in ${dir}`);
