import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMPTY_CELL, cellText, cellTitle } from './empty-cell';

describe('cellText (#2603): one empty-value rendering for apps and orgs table cells', () => {
  it('renders null, undefined, the empty string and whitespace as the dash', () => {
    for (const v of [null, undefined, '', '   ']) expect(cellText(v)).toBe(EMPTY_CELL);
    expect(EMPTY_CELL).toBe('—');
  });

  it('keeps real values, including false and 0', () => {
    expect(cellText('abc')).toBe('abc');
    expect(cellText(0)).toBe('0');
    expect(cellText(false)).toBe('false');
  });

  it('applies the formatter first and dashes an empty result', () => {
    expect(cellText(5, (v) => `#${v}`)).toBe('#5');
    expect(cellText('x', () => '')).toBe(EMPTY_CELL);
  });
});

describe('cellTitle (#2773): one title rule, a null cell says no more than its dash', () => {
  it('is blank for every value the dash stands for', () => {
    for (const v of [null, undefined, '', '   ']) expect(cellTitle(v)).toBe('');
  });

  it('is the full text for a real value, including false and 0', () => {
    expect(cellTitle('a long value')).toBe('a long value');
    expect(cellTitle(0)).toBe('0');
    expect(cellTitle(false)).toBe('false');
  });

  it('titles the formatted text, and stays blank when the formatter result is empty', () => {
    expect(cellTitle(5, (v) => `#${v}`)).toBe('#5');
    expect(cellTitle('x', () => '')).toBe('');
  });
});

// Every route file under routes/app that reads a cell value must go through
// cellText (#2603 apps and orgs, #2773 every other tree); the scan is
// whitespace-tolerant and independent of the markup around the call, and it
// covers every .svelte file under routes/app.
const ROUTES = fileURLToPath(new URL('../routes/app/', import.meta.url));

function svelteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? svelteFiles(p) : e.name.endsWith('.svelte') ? [p] : [];
  });
}

const FILES = svelteFiles(ROUTES)
  .filter((p) => /\bcell\s*\.\s*getValue\s*\(/.test(readFileSync(p, 'utf8')))
  .sort();

describe('route table cells use the shared empty rendering (#2603)', () => {
  it('finds the table files it is meant to guard', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(17);
  });

  for (const file of FILES) {
    it(`${file.slice(ROUTES.length)} reads cell values only through cellText`, () => {
      const src = readFileSync(file, 'utf8');
      expect(src).toMatch(/from\s+'\$lib\/empty-cell'/);
      // Text goes through cellText and a tooltip through cellTitle (#2773);
      // a raw read, `String(cell.getValue() ?? '')` included, is not allowed.
      const rest = src.replace(/cell(?:Text|Title)\(\s*cell\s*\.\s*getValue\s*\(\s*\)/g, '');
      expect(rest).not.toMatch(/\bcell\s*\.\s*getValue\s*\(/);
    });
  }

  it('the apps list description and agent cells dash through cellText, not || (#2603)', () => {
    const src = readFileSync(join(ROUTES, 'apps/+page.svelte'), 'utf8');
    expect(src).not.toMatch(/\|\|\s*'—'/);
  });
});
