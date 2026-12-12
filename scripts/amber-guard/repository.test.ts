import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectRepository } from './repository';

let root = '';
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = ''; });
function fixture(): string {
  root = mkdtempSync(join(tmpdir(), 'amber-guard-'));
  mkdirSync(join(root, 'src', 'nested'), { recursive: true });
  return join(root, 'src', 'nested');
}

describe('repository discovery', () => {
  it('finds untracked production Svelte and script files, but not test fixtures', () => {
    const dir = fixture();
    writeFileSync(join(dir, 'new.svelte'), '<p class="text-sm text-amber-600">new</p>');
    writeFileSync(join(dir, 'color.ts'), "export const c = 'text-amber-700';");
    writeFileSync(join(dir, 'sample.test.ts'), "const example = 'text-amber-500';");
    writeFileSync(join(dir, 'types.d.ts'), "declare const x: 'text-amber-500';");
    mkdirSync(join(root, 'src', 'lib', 'test'), { recursive: true });
    writeFileSync(join(root, 'src', 'lib', 'test', 'helper.ts'), "const x = 'text-amber-500';");
    mkdirSync(join(root, 'static'));
    writeFileSync(join(root, 'static', 'page.html'), '<p class="text-amber-600">static</p>');
    const found = inspectRepository(root);
    expect(found.filter((x) => x.kind === 'weak').map((x) => x.file).sort()).toEqual(['src/nested/color.ts', 'src/nested/new.svelte', 'static/page.html']);
  });

  it('refuses symlinks in source instead of silently omitting their contents', () => {
    const dir = fixture();
    symlinkSync(tmpdir(), join(dir, 'link'));
    expect(() => inspectRepository(root)).toThrow('Unreviewed source symlink');
  });
});
