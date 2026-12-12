import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { inspectSource, type Finding } from './amber-guard';

// src/ and static/ are the shipped portal source and assets; test/spec files,
// declarations and test harnesses do not supply user-facing classes.
// Unexpected symlinks fail closed.
export function inspectRepository(root: string): Finding[] {
  const findings: Finding[] = [];
  const visit = (dir: string): void => {
    if (lstatSync(dir).isSymbolicLink()) throw new Error(`Unreviewed source symlink: ${relative(root, dir)}`);
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Unreviewed source symlink: ${relative(root, path)}`);
      if (entry.isDirectory()) { visit(path); continue; }
      const file = relative(root, path).split(sep).join('/');
      if (!/\.(?:svelte|ts|tsx|js|jsx|mjs|cjs|html|css|json|md|svg|ya?ml)$/.test(file) || /\.(?:test|spec)\./.test(file) || file.endsWith('.d.ts') || file.startsWith('src/lib/test/')) continue;
      findings.push(...inspectSource(file, readFileSync(path, 'utf8')));
    }
  };
  visit(join(root, 'src'));
  if (existsSync(join(root, 'static'))) visit(join(root, 'static'));
  return findings;
}
