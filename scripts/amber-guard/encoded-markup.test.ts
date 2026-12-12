import { describe, expect, it } from 'vitest';
import { inspectSource, validateFindings } from './amber-guard';

const weak = (file: string, source: string) => inspectSource(file, source).filter((finding) => finding.kind === 'weak');

describe('numeric markup class references', () => {
  const cases = ['static/x.html', 'static/x.svg', 'src/x.md'].flatMap((file) =>
    ['text-a&#109;ber-600', 'text-&#x61;mber-600', 'text-&#97mber-600', 'text-&#x61mber-600', 'text&#45;amber-600', 'text-amber-&#54;00', 'hover&#58;text-amber-600'].map((token) => ({ file, token })));
  it.each(cases)('decodes $token in $file', ({ file, token }) => {
    const source = `<p class="${token}">x</p>`;
    expect(weak(file, source)).toHaveLength(1);
    expect(inspectSource(file, source).filter((finding) => finding.kind === 'unresolved')).toHaveLength(0);
  });
  it('distinguishes light, dark and independent occurrences', () => {
    const source = '<p class="dark&#58;text-&#97;mber-600 text-a&#109;ber-600 text-a&#109;ber-600">x</p>';
    const findings = weak('static/x.html', source);
    expect(findings).toHaveLength(2);
    expect(validateFindings(findings, [{ ...findings[0], reason: 'Existing tracked site.' }])).not.toEqual([]);
    expect(weak('static/x.svg', '<text class="dark&#58;text-&#97;mber-600 text-zinc-900">x</text>')).toEqual([]);
    expect(weak('static/x.html', '<p class="dark&#58;text-amber-600">x</p>')).toEqual([]);
    expect(weak('src/x.md', 'A <span class="text-&#97;mber-600">word</span> here.')).toHaveLength(1);
    expect(weak('static/x.html', '<p class="text-&#x61bber-600">x</p>')).toEqual([]);
  });
  it('does not decode fenced examples, comments, scripts or escaped text as markup', () => {
    const token = 'text-&#97;mber-600';
    for (const [file, source] of [
      ['src/x.md', '```html\n<p class="' + token + '">x</p>\n```'],
      ['static/x.html', '<!-- <p class="' + token + '"> -->'],
      ['static/x.html', '<script>const s = \'<p class="' + token + '">\';</script>'],
      ['src/x.md', '&lt;p class="' + token + '"&gt;'],
    ]) expect(weak(file, source), source).toEqual([]);
    const tag = '<span class="hover&#58;text-amber-600">x</span>';
    const mixed = '```html\nExample ' + tag + '\n```\n\nLive ' + tag;
    const findings = weak('src/x.md', mixed);
    expect(findings.filter((x) => x.signature.startsWith('encoded '))).toHaveLength(1);
    expect(findings.filter((x) => x.signature.startsWith('text-amber-600 @'))).toHaveLength(1);
    expect(findings.find((x) => x.signature.startsWith('text-amber-600 @'))?.signature).toContain('Example ');
  });
  it('keeps unsupported encoded class forms unresolved', () => {
    expect(inspectSource('static/x.html', '<p class="text-&unknown;ber-600">x</p>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('static/x.html', '<p class="text-&#x;mber-600">x</p>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('static/x.html', '<p class="text-&#999999999999;mber-600">x</p>').some((x) => x.kind === 'unresolved')).toBe(true);
    expect(inspectSource('static/x.html', `<script>const s = 'text-&#97;mber-600';</script>`).some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it.each([
    '> <div>\n> <span class="text-&#97;mber-600">x</span>\n> </div>',
    '- <div>\n  <span class="text-&#97;mber-600">x</span>\n  </div>',
    '<div>\r\n<span class="text-&#97;mber-600">x</span>\r\n</div>',
  ])('does not crash on valid Markdown nesting or CRLF: %s', (source) => {
    const findings = inspectSource('src/x.md', source);
    expect(findings.some((x) => x.kind === 'weak')).toBe(true);
  });
  it('handles a comment before real Markdown markup and fails closed on ambiguous nested mappings', () => {
    const tag = '<p class="text-&#97;mber-600">x</p>';
    expect(weak('src/x.md', `<!-- ${tag} -->\n\n${tag}`)).toHaveLength(1);
    expect(weak('src/x.md', `<!-- note -->\n${tag}`)).toHaveLength(1);
    const nested = `> \`\`\`html\n> ${tag}\n> \`\`\`\n>\n> <div>\n> ${tag}\n> </div>`;
    expect(inspectSource('src/x.md', nested).some((x) => x.kind === 'unresolved')).toBe(true);
    const inline = `> \`\`\`html\n> ${tag}\n> \`\`\`\n>\n> ${tag}`;
    expect(inspectSource('src/x.md', inline).some((x) => x.kind === 'unresolved')).toBe(true);
    const splitAttribute = `<!-- class="text-\n&#97;mber-600" -->\n\n> <p class="text-\n> &#97;mber-600">x</p>`;
    expect(inspectSource('src/x.md', splitAttribute).some((x) => x.kind === 'unresolved')).toBe(true);
    const rawTag = '<span class="hover&#58;text-amber-600">x</span>';
    const commentFirst = `<!-- Example ${rawTag} -->\n\nLive ${rawTag}`;
    const rawFinding = weak('src/x.md', commentFirst).find((x) => x.signature.startsWith('text-amber-600 @'));
    expect(rawFinding?.signature).toContain('Example ');
    const repeated = `> <div>\n> ${tag}\n> ${tag}\n> </div>`;
    expect(inspectSource('src/x.md', repeated).some((x) => x.signature.startsWith('ambiguous Markdown class @'))).toBe(true);
  });
  it.each([
    '> <div class="row">\r\n> <span class="row">x</span>\r\n> </div>',
    '- ```html\n  example\n  ```\n\n  <div class="row">\n  <br><br>\n  </div>',
    '`<!--` example -->\n\n> <div class="row">\n> <span class="row">x</span>\n> </div>',
  ])('does not report ambiguity for harmless Markdown: %s', (source) => {
    expect(inspectSource('src/x.md', source)).toEqual([]);
  });
  it('still flags plain weak classes in nested Markdown without reporting ambiguity', () => {
    const source = '> <div class="text-amber-600">\n> <span class="text-amber-600">x</span>\n> </div>';
    const findings = inspectSource('src/x.md', source);
    expect(findings.filter((x) => x.kind === 'weak')).toHaveLength(2);
    expect(findings.filter((x) => x.kind === 'unresolved')).toEqual([]);
  });
  it('keeps literal weak tokens visible alongside named references', () => {
    const findings = inspectSource('static/x.html', '<p class="text-amber-600 a&amp;b">x</p>');
    expect(findings.some((x) => x.kind === 'weak')).toBe(true);
    expect(findings.some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it('does not count the same source attribute twice after HTML recovery', () => {
    const source = '<p><b class="text-&#97;mber-600">one<p>two</b>';
    expect(weak('static/x.html', source)).toHaveLength(1);
  });
});

describe('logical token accounting', () => {
  it('detects tokens assembled across inline text and literal attribute parts', () => {
    const source = `<script>const safe = 'font-bold';</script><p class="te{'xt-amber-600'} {safe}">x</p>`;
    expect(weak('src/x.svelte', source).some((x) => x.signature.startsWith('resolved text-amber-600 @'))).toBe(true);
  });
  it('counts each encoded or concatenated token once', () => {
    expect(weak('src/x.svelte', String.raw`<p class={'text-\u0061mber-600'}>x</p>`)).toHaveLength(1);
    expect(weak('src/x.ts', `const c = 'te' + 'xt-amber-600' + ' x';`)).toHaveLength(1);
    expect(weak('src/x.ts', `const c = ('te' + 'xt-amber-600') + ' x';`)).toHaveLength(1);
    expect(weak('src/x.ts', String.raw`const c = 'dark:text-amber-600 text-\u0061mber-600';`)).toHaveLength(1);
    expect(weak('src/x.svelte', String.raw`<p class={'text-\u0061mber-600 text-\u0061mber-600'}>x</p>`)).toHaveLength(2);
  });
  it('does not let an excepted literal hide a changed assembled constant', () => {
    const source = (color: string) => `<script>const prefix = 'text-'; const suffix = '${color}'; const weak = prefix + suffix; let f;</script>\n<p class={f ? 'text-amber-600' : weak}>x</p>`;
    const prior = weak('src/x.svelte', source('zinc-900'));
    const exception = { ...prior[0], reason: 'Existing tracked literal.' };
    expect(validateFindings(weak('src/x.svelte', source('amber-600')), [exception])).not.toEqual([]);
  });
  it('does not duplicate a literal merely because a different token comes from a constant', () => {
    const source = `<script>const safe = 'font-bold';</script><p class={'text-amber-600 ' + safe}>x</p>`;
    expect(weak('src/x.svelte', source)).toHaveLength(1);
    const encoded = String.raw`<script>const safe = 'font-bold';</script><p class={'text-\u0061mber-600 ' + safe}>x</p>`;
    expect(weak('src/x.svelte', encoded)).toHaveLength(1);
  });
  it('detects tokens assembled across an empty local constant', () => {
    const source = `<script>const empty = '';</script><p class="text-{empty}amber-600">x</p>`;
    expect(weak('src/x.svelte', source).some((x) => x.signature.startsWith('resolved text-amber-600 @'))).toBe(true);
    const expression = `<script>const empty = '';</script><p class={'text-' + empty + 'amber-600'}>x</p>`;
    expect(weak('src/x.svelte', expression).some((x) => x.signature.startsWith('resolved text-amber-600 @'))).toBe(true);
    const suffix = `<script>const empty = '';</script><p class={'text-amber-600' + empty}>x</p>`;
    expect(weak('src/x.svelte', suffix)).toHaveLength(1);
  });
});
