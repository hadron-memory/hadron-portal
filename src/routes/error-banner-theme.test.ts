/**
 * portal#2823, widened by portal#2828 from `src/routes/app` to every route under `src/routes`
 * (the invite and contact pages carried the trio too) — an error banner pairs a light base with `dark:` variants,
 * the same pairing as the invite banner (portal#1398) and the Sharing page (portal#2802). The
 * dark-only trio `border-red-800 bg-red-950 text-red-300` renders as a dark maroon box on a
 * light page, so no route may carry any of its three classes without the `dark:` prefix.
 *
 * One guard over the whole tree rather than a pin per banner: the same trio had spread to 48
 * banners in 21 files, and a per-banner pin guards only the banner it was written for.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROUTES = __dirname;
const DARK_ONLY = ['border-red-800', 'bg-red-950', 'text-red-300'] as const;

/** Every line of `source` that carries a dark-only red class with no variant prefix (`dark:`, `hover:`...). */
function darkOnlyRedClasses(source: string): { line: number; token: string }[] {
  const hits: { line: number; token: string }[] = [];
  source.split('\n').forEach((text, index) => {
    for (const token of DARK_ONLY) {
      // A leading `:` means a variant prefix, and `-` or a word character means a longer class name.
      if (new RegExp(`(?<![\\w:-])${token}(?![\\w-])`).test(text)) hits.push({ line: index + 1, token });
    }
  });
  return hits;
}

function svelteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return svelteFiles(path);
    return entry.name.endsWith('.svelte') ? [path] : [];
  });
}

describe('#2823 #2828 #2847 no route uses the dark-only red banner trio', () => {
  it('flags the dark-only trio and nothing that pairs a light base with dark: variants', () => {
    const dark = '<div role="alert" class="rounded-lg border border-red-800 bg-red-950 px-4 py-3 text-sm text-red-300">x</div>';
    expect(darkOnlyRedClasses(dark).map((hit) => hit.token)).toEqual(['border-red-800', 'bg-red-950', 'text-red-300']);

    const paired = '<div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">x</div>';
    expect(darkOnlyRedClasses(paired)).toEqual([]);

    // A variant-prefixed use (a button hover, for example) is not a dark-only banner.
    expect(darkOnlyRedClasses('<button class="hover:bg-red-950 dark:text-red-300">x</button>')).toEqual([]);
    expect(darkOnlyRedClasses('<p class="bg-red-9500">x</p>')).toEqual([]);
  });

  it('finds no dark-only error banner in any route under src/routes', () => {
    const files = svelteFiles(ROUTES);
    // A scan that silently found nothing would pass for the wrong reason.
    expect(files.length).toBeGreaterThan(50);
    // The scan reaches the pages outside routes/app that #2828 widened it for, so narrowing the root back to routes/app fails here.
    const scanned = files.map((file) => relative(ROUTES, file).split(sep).join('/'));
    expect(scanned).toContain('contact/+page.svelte');
    expect(scanned).toContain('invite/[token]/+page.svelte');
    const offenders = files.flatMap((file) =>
      darkOnlyRedClasses(readFileSync(file, 'utf8')).map((hit) => `${relative(ROUTES, file)}:${hit.line} ${hit.token}`),
    );
    expect(offenders).toEqual([]);
  });
});
