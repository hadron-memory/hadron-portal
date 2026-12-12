import { describe, expect, it } from 'vitest';
import { inspectSource, validateFindings } from './amber-guard';

const weak = (file: string, source: string) => inspectSource(file, source).filter((finding) => finding.kind === 'weak');

describe('numeric markup class references', () => {
  it.each(['static/x.html', 'static/x.svg', 'src/x.md'])('decodes decimal and hexadecimal references in %s', (file) => {
    for (const token of ['text-a&#109;ber-600', 'text-&#x61;mber-600', 'text-&#97mber-600', 'text-&#x61mber-600', 'text&#45;amber-600', 'text-amber-&#54;00', 'hover&#58;text-amber-600']) {
      const source = `<p class="${token}">x</p>`;
      expect(weak(file, source), `${file}: ${token}`).toHaveLength(1);
      expect(inspectSource(file, source).filter((finding) => finding.kind === 'unresolved'), token).toHaveLength(0);
    }
  });
  it('distinguishes light, dark and independent occurrences', () => {
    const source = '<p class="dark&#58;text-&#97;mber-600 text-a&#109;ber-600 text-a&#109;ber-600">x</p>';
    const findings = weak('static/x.html', source);
    expect(findings).toHaveLength(2);
    expect(validateFindings(findings, [{ ...findings[0], reason: 'Existing tracked site.' }])).not.toEqual([]);
    expect(weak('static/x.svg', '<text class="dark&#58;text-&#97;mber-600 text-zinc-900">x</text>')).toEqual([]);
  });
  it('does not decode fenced examples, comments, scripts or escaped text as markup', () => {
    const token = 'text-&#97;mber-600';
    for (const [file, source] of [
      ['src/x.md', '```html\n<p class="' + token + '">x</p>\n```'],
      ['static/x.html', '<!-- <p class="' + token + '"> -->'],
      ['static/x.html', '<script>const s = \'<p class="' + token + '">\';</script>'],
      ['src/x.md', '&lt;p class="' + token + '"&gt;'],
    ]) expect(weak(file, source), source).toEqual([]);
  });
  it('keeps unsupported encoded class forms unresolved', () => {
    expect(inspectSource('static/x.html', '<p class="text-&unknown;ber-600">x</p>').some((x) => x.kind === 'unresolved')).toBe(true);
  });
});

describe('logical token accounting', () => {
  it('counts each encoded or concatenated token once', () => {
    expect(weak('src/x.svelte', String.raw`<p class={'text-\u0061mber-600'}>x</p>`)).toHaveLength(1);
    expect(weak('src/x.ts', `const c = 'te' + 'xt-amber-600' + ' x';`)).toHaveLength(1);
    expect(weak('src/x.ts', String.raw`const c = 'dark:text-amber-600 text-\u0061mber-600';`)).toHaveLength(1);
    expect(weak('src/x.svelte', String.raw`<p class={'text-\u0061mber-600 text-\u0061mber-600'}>x</p>`)).toHaveLength(2);
  });
  it('does not let an excepted literal hide a changed assembled constant', () => {
    const source = (color: string) => `<script>const prefix = 'text-'; const suffix = '${color}'; const weak = prefix + suffix; let f;</script>\n<p class={f ? 'text-amber-600' : weak}>x</p>`;
    const prior = weak('src/x.svelte', source('zinc-900'));
    const exception = { ...prior[0], reason: 'Existing tracked literal.' };
    expect(validateFindings(weak('src/x.svelte', source('amber-600')), [exception])).not.toEqual([]);
  });
});
