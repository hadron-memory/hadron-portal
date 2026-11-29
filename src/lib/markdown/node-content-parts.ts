/**
 * #505: a leading YAML frontmatter block (---\n...\n---) is otherwise parsed as a
 * thematic break + setext heading by marked and reads as garbled/invisible
 * metadata. Split it out so it can be shown as its own panel (verbatim,
 * delimiters included) and stripped from the body handed to the renderer.
 *
 * #2689: the node page's Rendered view and its draft Preview both go through
 * this one function, so a preview of a text is what Rendered shows after that
 * text is saved. There is no second parser.
 */
export type NodeContentParts = { frontmatter: string | null; body: string };

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

// Guard against splitting plain Markdown that merely starts with a thematic
// break (e.g. `---\nIntro\n\n---\n# Body`): only treat the block as frontmatter
// if every non-blank line looks like YAML — a `key: value` pair, a list item,
// or an indented continuation, and at least one is a `key: value` pair (#2729:
// a thematic break around a bare list is Markdown, not a frontmatter mapping).
function looksLikeYaml(block: string): boolean {
  const lines = block.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return false;
  const isKey = (line: string) => /^[\w.-]+:(\s|$)/.test(line);
  return (
    lines.some(isKey) &&
    lines.every((line) => isKey(line) || /^\s*-\s/.test(line) || /^\s+\S/.test(line))
  );
}

export function parseNodeContent(content: string | null | undefined): NodeContentParts {
  if (!content) return { frontmatter: null, body: '' };
  const match = FRONTMATTER_RE.exec(content);
  if (match && looksLikeYaml(match[1])) {
    return { frontmatter: match[0].trimEnd(), body: content.slice(match[0].length) };
  }
  return { frontmatter: null, body: content };
}
