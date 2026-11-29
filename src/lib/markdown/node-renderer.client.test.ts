import { describe, expect, it } from 'vitest';
import { Marked } from 'marked';
import { createNodeMarkdownRenderer, renderNodeMarkdown } from './node-renderer';
import { renderLabelMarks, type WikilinkMap } from './wikilink';

const renderer = createNodeMarkdownRenderer(Marked, {}, {
  unresolvedTitle: 'Unresolved reference: no node at {target}',
});

describe('node Markdown rendering', () => {
  it('renders authored HTML with inline styles alongside Markdown', () => {
    const html = renderNodeMarkdown(
      renderer,
      'some text\n\n<div class="spec-core" style="border-radius: 1em 1em 0 0; padding: 1em; background-color: gray;"></div>\n\nsome other text',
    );
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.textContent).toContain('some text');
    expect(container.textContent).toContain('some other text');
    const spec = container.querySelector('.node-html-spec-core');
    expect(spec).not.toBeNull();
    expect(spec?.getAttribute('style')).toContain('background-color: gray');
  });

  it('sanitizes scripts, event handlers, and unsafe links before insertion', () => {
    const html = renderNodeMarkdown(
      renderer,
      '<script>alert(1)</script>\n\n<style>body { display: none }</style>\n\n<div class="fixed inset-0 z-50 bg-white" style="position:fixed;inset:0;z-index:9999;background-color:white">cover</div>\n\n<img src="x" onerror="alert(2)">\n\n[bad](javascript:alert%283%29)',
    );
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.querySelector('.fixed')).toBeNull();
    expect(container.querySelector('.node-html-fixed')?.getAttribute('style')).toBe('background-color: white;');
    expect(container.querySelector('img')?.hasAttribute('onerror')).toBe(false);
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it('keeps authored forms inert while retaining disabled Markdown task checkboxes', () => {
    const html = renderNodeMarkdown(
      renderer,
      '<form method="POST" action="?/delete"><input type="image" name="hard" src="x"><button formaction="?/delete">Delete</button></form>\n\n<div id="portal-root">content</div>\n\n- [x] done',
    );
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('form, button, [action], [formaction], [name], [id]')).toBeNull();
    expect([...container.querySelectorAll('input')].every((input) => input.type === 'checkbox' && input.disabled)).toBe(true);
    expect(container.querySelector('input[checked]')).not.toBeNull();
  });

  it('keeps wikilink rendering in the node Markdown pipeline', () => {
    const withLink = createNodeMarkdownRenderer(
      Marked,
      { target: { href: '/app/u/hrn:node:hadronmemory.com:dev:target', label: 'Target' } },
      { unresolvedTitle: 'Unresolved reference: no node at {target}' },
    );
    const html = renderNodeMarkdown(withLink, 'See [[target]].');
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('a.wikilink')?.textContent).toBe('Target');
  });
});

// #2719: inline marks (emphasis, strong, code, strikethrough) in a Hadron link's authored label, and nothing else.
describe('marks in wikilink and node-URN link labels (#2719)', () => {
  const TARGET = 'hrn:node:a.com:m:x';
  const links: WikilinkMap = { [TARGET]: { href: '/app/u/hrn%3Anode%3Aa.com%3Am%3Ax', label: 'Fallback *plain*' } };
  const strings = { unresolvedTitle: 'Unresolved reference: no node at {target}' };
  const make = (map = links) => createNodeMarkdownRenderer(Marked, map, strings);
  const dom = (src: string, map = links) => {
    const c = document.createElement('div');
    c.innerHTML = renderNodeMarkdown(make(map), src);
    return c;
  };
  const link = (c: HTMLElement) => c.querySelector('a.wikilink') as HTMLAnchorElement;

  it.each([
    ['[[hrn:node:a.com:m:x|*a*]]', 'em'],
    ['[[hrn:node:a.com:m:x|_a_]]', 'em'],
    ['[**a**](hrn:node:a.com:m:x)', 'strong'],
    ['[[hrn:node:a.com:m:x|`a`]]', 'code'],
    ['[[hrn:node:a.com:m:x|~~a~~]]', 'del'],
  ])('%s renders its mark inside the link', (src, tag) => {
    const a = link(dom(src));
    expect(a.querySelector(tag)?.textContent).toBe('a');
    expect(a.textContent).toBe('a');
  });

  it('marks combine: strong around emphasis, text around them stays', () => {
    const a = link(dom('[[hrn:node:a.com:m:x|so **bold *and* more** end]]'));
    expect(a.querySelector('strong em')?.textContent).toBe('and');
    expect(a.textContent).toBe('so bold and more end');
  });

  // #2720 BLIND P2: a mark may open before a code span and close after it.
  it('a mark can wrap an inline code span', () => {
    const a = link(dom('[[hrn:node:a.com:m:x|**see `foo` now**]]'));
    expect(a.querySelector('strong code')?.textContent).toBe('foo');
    expect(a.textContent).toBe('see foo now');
    const b = link(dom('[[hrn:node:a.com:m:x|*a `b` c*]]'));
    expect(b.querySelector('em code')?.textContent).toBe('b');
  });

  it('a triple-star label is strong around emphasis, not misnested', () => {
    const a = link(dom('[[hrn:node:a.com:m:x|***a***]]'));
    expect(a.querySelector('strong em')?.textContent).toBe('a');
  });

  // #2720 SEC10 P3-1: the code-span arm escapes too.
  it('markup inside a code span is escaped text, not an element', () => {
    const a = link(dom('[[hrn:node:a.com:m:x|`<b>x</b>`]]'));
    expect(a.querySelector('code')?.textContent).toBe('<b>x</b>');
    expect(a.querySelector('b')).toBeNull();
  });

  it('a long run of unclosed strong delimiters renders in linear time', () => {
    const label = '**a '.repeat(32000);
    const start = performance.now();
    renderLabelMarks(label);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('inside inline code the marks are literal', () => {
    const a = link(dom('[[hrn:node:a.com:m:x|`*a*`]]'));
    expect(a.querySelector('code')?.textContent).toBe('*a*');
    expect(a.querySelector('em')).toBeNull();
  });

  it.each([
    ['<b>x</b>'], ['<script>alert(1)</script>'], ['<img src=x onerror=alert(1)>'], ['<https://e.com>'],
  ])('a label containing %s stays literal text: no nested anchor, image or tag', (inner) => {
    const c = dom(`[[hrn:node:a.com:m:x|*m* ${inner}]]`);
    const a = link(c);
    expect(a.querySelector('em')?.textContent).toBe('m');
    expect(a.querySelector('a, img, b, script')).toBeNull();
    expect(c.querySelectorAll('a').length).toBe(1);
    expect(a.textContent).toBe(`m ${inner}`);
    expect(c.querySelector('[onerror]')).toBeNull();
  });

  // The label grammar has no `[` or `]`, so these never form a wikilink at all; whatever marked makes of them,
  // no Hadron link may swallow a link, an image or another wikilink.
  it.each([['[x](https://e.com)'], ['![i](u)'], ['[j](javascript:alert(1))'], ['[[hrn:node:a.com:m:y]]']])(
    'a label containing %s never ends up as a link or image inside a Hadron link',
    (inner) => {
      const c = dom(`[[hrn:node:a.com:m:x|*m* ${inner}]] and [**z**](hrn:node:a.com:m:x)`);
      expect(c.querySelector('a.wikilink a, a.wikilink img')).toBeNull();
      expect(c.querySelector('a[href^="javascript:"]')).toBeNull();
      expect(c.querySelector('a.wikilink strong')?.textContent).toBe('z');
    },
  );

  it('the node-URN form takes the same marks and the same literal rule', () => {
    const c = dom('[*a* <b>x</b> <https://e.com>](hrn:node:a.com:m:x)');
    const a = link(c);
    expect(a.querySelector('em')?.textContent).toBe('a');
    expect(a.querySelector('b')).toBeNull();
    expect(c.querySelectorAll('a').length).toBe(1);
  });

  it('the resolved fallback label (no |label) stays plain text', () => {
    const a = link(dom('[[hrn:node:a.com:m:x]]'));
    expect(a.textContent).toBe('Fallback *plain*');
    expect(a.querySelector('em')).toBeNull();
  });

  it('an unresolved reference shows exactly what was written, marks included as text', () => {
    const c = dom('[[hrn:node:a.com:m:gone|*a*]]', {});
    const span = c.querySelector('.wikilink-unresolved') ?? c.querySelector('span.wikilink');
    expect(span?.textContent).toBe('[[hrn:node:a.com:m:gone|*a*]]');
    expect(span?.querySelector('em')).toBeNull();
  });

  it('chat markdown keeps labels plain (out of scope)', async () => {
    const { renderChatMarkdown } = await import('./chat-markdown');
    const c = document.createElement('div');
    c.innerHTML = renderChatMarkdown('[[hrn:node:a.com:m:x|*a*]] and [**b**](hrn:node:a.com:m:x)');
    expect(c.querySelector('em, strong')).toBeNull();
    expect(c.querySelector('a')).not.toBeNull();
  });
});
