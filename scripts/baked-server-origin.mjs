#!/usr/bin/env node
/**
 * AT0.15485 — prove, right after `vite build`, that the build carries the
 * server origin it was asked for.
 *
 * svelte.config.js bakes `new URL(PUBLIC_SERVER_URL).origin` into the CSP
 * `connect-src` at build time (the browser's one cross-origin call, the sign-in
 * POST, goes to that origin). An image built for another hadron-server takes the
 * address as a build arg; if it did not reach the build, the image would be a
 * portal whose browser cannot reach its own server, and nothing at build time
 * would say so. The Dockerfile runs this after the build and fails the image.
 *
 * The check lives here so tests can import it; the command the Dockerfile runs is
 * scripts/assert-baked-server-origin.mjs, which always runs it (an entry-point
 * guard here could silently match nothing and let the build pass).
 * The check covers `connect-src` only; `form-action` follows PUBLIC_SERVER_URL at
 * start time (src/hooks.server.ts) and is checked by the CI job on a running image.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every `.js` file under `dir` (source maps repeat the text and prove nothing). */
function jsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** The quoted entries of every `"connect-src": [ ... ]` directive in `text`. */
function connectSrcEntries(text) {
  const entries = [];
  for (const m of text.matchAll(/"connect-src"\s*:\s*\[([^\]]*)\]/g)) {
    for (const s of m[1].matchAll(/"([^"]*)"/g)) entries.push(s[1]);
  }
  return entries;
}

/**
 * @param {string | undefined} serverUrl the PUBLIC_SERVER_URL the build was given
 * @param {string} serverBuildDir adapter-node's `build/server`
 * @returns {string | null} what is wrong, or null when the origin is baked in
 */
export function bakedServerOriginProblem(serverUrl, serverBuildDir) {
  if (!serverUrl) return 'PUBLIC_SERVER_URL is not set, so there is no server origin to check for.';
  let origin;
  try {
    origin = new URL(serverUrl).origin;
  } catch {
    return `PUBLIC_SERVER_URL is not a URL: ${JSON.stringify(serverUrl)}.`;
  }
  if (origin === 'null') return `PUBLIC_SERVER_URL has no origin (use https://host): ${JSON.stringify(serverUrl)}.`;
  if (!existsSync(serverBuildDir)) return `no build output at ${serverBuildDir}: did the build run?`;
  for (const file of jsFiles(serverBuildDir)) {
    if (connectSrcEntries(readFileSync(file, 'utf8')).includes(origin)) return null;
  }
  return `the build's CSP connect-src does not carry ${origin}: the address did not reach svelte.config.js.`;
}
