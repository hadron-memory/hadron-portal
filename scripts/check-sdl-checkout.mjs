#!/usr/bin/env node
/**
 * Does a sparse checkout of hadron-server hold every file its SDL export imports?
 *
 *   node scripts/check-sdl-checkout.mjs <checkout dir>
 *
 * schema-drift.yml checks out a few files of hadron-server and runs its exporter
 * there. Which files the exporter imports is the server's to say: it commits the
 * list as `scripts/sdl-export-files.txt` (hadron-server#4916, kept equal to the
 * exporter's import closure by a server CI guard). From hadron-server#6153 on the
 * schema text is one file per module, so that list grows as modules are cut out.
 *
 * The workflow's sparse list covers those files by pattern. This check is what
 * says so when it stops being true: a listed file the checkout lacks is named
 * here, with the fix, instead of surfacing as a module-not-found inside the
 * exporter. Exit 0 complete, 1 incomplete or no usable manifest, 2 usage.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'scripts/sdl-export-files.txt';

/** A manifest entry: a relative path of plain segments (no `..`, no leading `/`). */
const ENTRY = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** The paths a manifest text lists: one per line, blank lines and `#` comments skipped. */
export function manifestEntries(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

/**
 * Judge the checkout at `dir`. Returns `{ ok, files, errors }`; never throws for
 * a state of the checkout.
 */
export function checkSdlCheckout(dir) {
  const manifestPath = join(dir, MANIFEST);
  if (!existsSync(manifestPath)) {
    return {
      ok: false,
      files: [],
      errors: [
        `the checkout has no ${MANIFEST}: hadron-server no longer commits the list of files its SDL export imports, ` +
          'or the sparse-checkout list in .github/workflows/schema-drift.yml no longer names it',
      ],
    };
  }
  const files = manifestEntries(readFileSync(manifestPath, 'utf8'));
  const errors = [];
  if (files.length === 0) errors.push(`${MANIFEST} lists no file`);
  const bad = files.filter((file) => !ENTRY.test(file));
  for (const file of bad) errors.push(`${MANIFEST} lists ${JSON.stringify(file)}, which is not a plain relative path`);
  const missing = files.filter((file) => {
    if (bad.includes(file)) return false;
    const path = join(dir, file);
    return !existsSync(path) || !statSync(path).isFile();
  });
  if (missing.length) {
    errors.push(
      "hadron-server's SDL export imports these files, which the sparse-checkout list in " +
        `.github/workflows/schema-drift.yml does not cover:\n${missing.map((file) => `  ${file}`).join('\n')}\n` +
        'Add each to that list (a pattern is fine), then run this workflow again.',
    );
  }
  return { ok: errors.length === 0, files, errors };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2];
  if (!dir || process.argv.length !== 3) {
    console.error('usage: node scripts/check-sdl-checkout.mjs <checkout dir>');
    process.exit(2);
  }
  const { ok, files, errors } = checkSdlCheckout(dir);
  if (!ok) {
    for (const error of errors) console.error(`::error::${error.replace(/\n/g, '%0A')}`);
    process.exit(1);
  }
  console.log(`the checkout holds all ${files.length} files of ${MANIFEST}`);
}
