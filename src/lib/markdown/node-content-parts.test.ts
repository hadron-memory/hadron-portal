import { describe, expect, it } from 'vitest';
import { parseNodeContent } from './node-content-parts';

describe('parseNodeContent (#505, #2689)', () => {
  it('splits a leading YAML block from the body, delimiters kept in the frontmatter', () => {
    expect(parseNodeContent('---\ntitle: A\ntags:\n  - x\n---\n# Body')).toEqual({
      frontmatter: '---\ntitle: A\ntags:\n  - x\n---',
      body: '# Body',
    });
  });
  it('leaves plain markdown that merely starts with a thematic break whole', () => {
    const text = '---\nIntro paragraph\n\n---\n# Body';
    expect(parseNodeContent(text)).toEqual({ frontmatter: null, body: text });
  });
  it('treats null, undefined and empty as an empty body', () => {
    for (const v of [null, undefined, '']) expect(parseNodeContent(v)).toEqual({ frontmatter: null, body: '' });
  });
  it('leaves a thematic break plus a top-level list whole (#2729: no key: line, not frontmatter)', () => {
    const text = '---\n- one\n- two\n---\n# Body';
    expect(parseNodeContent(text)).toEqual({ frontmatter: null, body: text });
  });
  it('accepts trailing whitespace after the closing delimiter (#2729)', () => {
    expect(parseNodeContent('---\ntitle: A\n---  \n# Body')).toEqual({
      frontmatter: '---\ntitle: A\n---',
      body: '# Body',
    });
  });
});
