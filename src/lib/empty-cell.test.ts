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

  it('stays blank when the formatter returns null, undefined or whitespace', () => {
    for (const empty of [null, undefined, '   ']) {
      expect(cellTitle('x', () => empty)).toBe('');
      expect(cellText('x', () => empty)).toBe(EMPTY_CELL);
    }
  });

  it('hands null and undefined to the formatter, which decides what they show', () => {
    for (const v of [null, undefined]) {
      const seen: unknown[] = [];
      expect(cellTitle(v, (x) => (seen.push(x), 'none'))).toBe('none');
      expect(seen).toEqual([v]);
    }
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

// A cell value read, whatever the receiver (`cell.`, `context.`, or a
// destructured `getValue`), with or without a type argument (#2789).
// Anything that calls or type-applies it: `(`, `<…>` (nested or not) or `?.(`.
const READ = /\bgetValue\s*(?:\(|<|\?\.)/;
const readsCellValue = (src: string) => READ.test(src);
/** The source with every read that goes through cellText or cellTitle removed. */
const withoutSharedReads = (src: string) =>
  src.replace(
    /\bcell(?:Text|Title)\(\s*(?:[\w$]+\s*\??\.\s*)*getValue\s*(?:<[^;{}]*?>\s*)?(?:\?\.)?\(\s*\)/g,
    '',
  );
const importsEmptyCell = (src: string) => /from\s+(['"])\$lib\/empty-cell\1/.test(src);

// Reads that render nothing. Each is the exact expression, so a second read in
// the same file still fails.
const NOT_RENDERED: Record<string, string[]> = {
  // A filter predicate comparing the row's status with the selected ones.
  'orgs/[id]/runs/+page.svelte': ['row.getValue(columnId)'],
};

describe('the cell-read scan (#2789)', () => {
  it('sees a read on any receiver, a bare call and a typed call', () => {
    for (const src of [
      '{cell.getValue()}',
      '{context.getValue()}',
      '{info?.getValue()}',
      '{getValue ()}',
      '{cell.getValue<string>()}',
      '{cell.getValue<Array<string>>()}',
      '{getValue<Record<string, Set<number>>>()}',
      '{cell.getValue<(() => void) | null>()}',
      '{cell.getValue?.()}',
    ]) {
      expect(readsCellValue(src), src).toBe(true);
      expect(readsCellValue(withoutSharedReads(src)), src).toBe(true);
    }
  });

  it('accepts a read wrapped by cellText or cellTitle, on any receiver', () => {
    for (const src of [
      '{cellText(cell.getValue())}',
      'title={cellTitle( info.getValue(), fmt)}',
      '{cellText(getValue())}',
      '{cellText(cell?.getValue<string>())}',
      '{cellText(cell.getValue<Array<string>>())}',
      '{cellTitle(cell.getValue<(() => void) | null>(), fmt)}',
      '{cellText(cell.getValue?.())}',
    ]) {
      expect(readsCellValue(withoutSharedReads(src)), src).toBe(false);
    }
  });

  it('accepts the import in either quote style', () => {
    expect(importsEmptyCell("import { cellText } from '$lib/empty-cell';")).toBe(true);
    expect(importsEmptyCell('import { cellText } from "$lib/empty-cell";')).toBe(true);
    expect(importsEmptyCell("import { cellText } from '$lib/other';")).toBe(false);
  });
});

const FILES = svelteFiles(ROUTES)
  .filter((p) => readsCellValue(readFileSync(p, 'utf8')))
  .sort();

describe('route table cells use the shared empty rendering (#2603)', () => {
  it('finds the table files it is meant to guard', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(17);
  });

  it('has no exemption for a file it no longer scans', () => {
    const scanned = FILES.map((f) => f.slice(ROUTES.length));
    for (const key of Object.keys(NOT_RENDERED)) expect(scanned).toContain(key);
  });

  for (const file of FILES) {
    it(`${file.slice(ROUTES.length)} reads cell values only through cellText`, () => {
      const src = readFileSync(file, 'utf8');
      expect(importsEmptyCell(src)).toBe(true);
      // Text goes through cellText and a tooltip through cellTitle (#2773);
      // a raw read, `String(cell.getValue() ?? '')` included, is not allowed.
      let rest = withoutSharedReads(src);
      for (const exempt of NOT_RENDERED[file.slice(ROUTES.length)] ?? []) {
        expect(rest, `stale exemption: ${exempt}`).toContain(exempt);
        rest = rest.replace(exempt, '');
      }
      expect(rest).not.toMatch(READ);
    });
  }

  it('the apps list description and agent cells dash through cellText, not || (#2603)', () => {
    const src = readFileSync(join(ROUTES, 'apps/+page.svelte'), 'utf8');
    expect(src).not.toMatch(/\|\|\s*'—'/);
  });
});
