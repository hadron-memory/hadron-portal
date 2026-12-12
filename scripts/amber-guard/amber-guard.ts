import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { parseFragment } from 'parse5';
import { marked } from 'marked';
import { localClassConstants } from './local-class-constants';

export type Finding = { file: string; kind: 'weak' | 'unresolved'; signature: string };
export type Exception = Finding & { reason: string; count?: number };

type Node = { type?: string; start?: number; end?: number; name?: string; value?: unknown; expression?: Node; [key: string]: unknown };

// A class expression is statically closed only if all of its possible output
// fragments are literals. Conditions choose branches; they do not supply text.
function closed(expression: Node | undefined): boolean {
  if (!expression) return false;
  switch (expression.type) {
    case 'Literal': return typeof expression.value === 'string' || typeof expression.value === 'boolean' || expression.value === null;
    case 'ConditionalExpression': return closed(expression.consequent as Node) && closed(expression.alternate as Node);
    case 'LogicalExpression': return closed(expression.left as Node) && closed(expression.right as Node);
    case 'BinaryExpression': return expression.operator === '+' && staticSvelteString(expression) !== null;
    // Interpolation can assemble tokens across several fragments. Keep it
    // unresolved rather than treating each fragment as a complete class.
    case 'TemplateLiteral': return (expression.expressions as Node[]).length === 0;
    default: return false;
  }
}

function staticSvelteString(expression: Node | undefined): string | null {
  if (!expression) return null;
  if (expression.type === 'Literal' && typeof expression.value === 'string') return expression.value;
  if (expression.type === 'BinaryExpression' && expression.operator === '+') {
    const left = staticSvelteString(expression.left as Node);
    const right = staticSvelteString(expression.right as Node);
    return left === null || right === null ? null : left + right;
  }
  return null;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
const signature = (source: string, start: number) => normalize(source.slice(source.lastIndexOf('\n', start - 1) + 1, source.indexOf('\n', start) < 0 ? source.length : source.indexOf('\n', start)));

/** Inspect production source. A weak token is a candidate, not proof of a defect. */
export function inspectSource(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  const rawWeak: { start: number; finding: Finding }[] = [];
  const decodedMarkupRanges: Array<[number, number]> = [];
  const staticRanges: Array<[number, number]> = [];
  const dynamicRanges: Array<[number, number]> = [];
  const encodedTokens = (value: string, start: number, end: number): void => {
    const raw = source.slice(start, end);
    const rawCounts = new Map<string, number>();
    for (const token of raw.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
      const prefix = raw.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
      const key = prefix + token[0];
      rawCounts.set(key, (rawCounts.get(key) ?? 0) + 1);
    }
    for (const token of value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
      const prefix = value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
      if (prefix.split(':').includes('dark')) continue;
      const key = prefix + token[0];
      const count = rawCounts.get(key) ?? 0;
      if (count) { rawCounts.set(key, count - 1); continue; }
      findings.push({ file, kind: 'weak', signature: `encoded ${token[0]} @ ${normalize(source.slice(start, end))}` });
    }
  };
  // Scan whole source, including script-built classes and light-mode variants.
  // Comments are conservative hits; only a dark variant is outside this guard.
  for (const match of (file.endsWith('.json') ? [] : source.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g))) {
    const prefix = source.slice(source.lastIndexOf('\n', match.index - 1) + 1, match.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
    if (prefix.split(':').includes('dark')) continue;
    rawWeak.push({ start: match.index, finding: { file, kind: 'weak', signature: `${match[0]} @ ${signature(source, match.index)}` } });
  }
  for (const match of source.matchAll(/(?<![\w-])color\s*:\s*(?:var\(\s*--color-amber-(?:50|[1-7]00)(?:\s*,[^)]*)?\s*\)|#(?:ffd166|ffb703|fb8500|e07600|c46700)\b)/gi)) {
    findings.push({ file, kind: 'weak', signature: `${normalize(match[0])} @ ${signature(source, match.index)}` });
  }
  for (const match of source.matchAll(/(?<![\w-])text-(?:\[#(?:ffd166|ffb703|fb8500|e07600|c46700)\]|\[var\(--color-amber-(?:50|[1-7]00)\)\]|\(--color-amber-(?:50|[1-7]00)\))/gi)) {
    const prefix = source.slice(source.lastIndexOf('\n', match.index - 1) + 1, match.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
    if (!prefix.split(':').includes('dark')) findings.push({ file, kind: 'weak', signature: `${match[0]} @ ${signature(source, match.index)}` });
  }
  // A partial dynamically built text class cannot be proven safe from tokens.
  const partials = [...source.matchAll(/(?<![\w-])(?:text-(?:amber-)?(?=\$\{|\{|['"`]\s*\+)|['"`]text['"`]\s*\+|text\$\{)/g)];
  if (/\.(?:html|svg|md)$/.test(file)) {
    type MarkupNode = { childNodes?: MarkupNode[]; content?: MarkupNode; attrs?: { name: string; value: string }[]; sourceCodeLocation?: { attrs?: Record<string, { startOffset: number; endOffset: number }> } };
    const seenAttributes = new Set<number>();
    const scanMarkup = (markup: string, offset: number | null, excluded: Array<[number, number]> = [], unmappedCode = false) => {
      const errors: string[] = [];
      const tree = parseFragment(markup, { sourceCodeLocationInfo: true, onParseError: (error) => errors.push(error.code) });
      if (errors.some((error) => error !== 'missing-semicolon-after-character-reference')) findings.push({ file, kind: 'unresolved', signature: `unparseable markup @ ${normalize(markup)}` });
      const visit = (node: MarkupNode): void => {
        for (const attr of node.attrs ?? []) if (attr.name === 'class') {
          const loc = node.sourceCodeLocation?.attrs?.class;
          if (!loc) { findings.push({ file, kind: 'unresolved', signature: `missing class location @ ${normalize(markup.slice(0, 160))}` }); continue; }
          const attrRaw = markup.slice(loc.startOffset, loc.endOffset);
          // Plain classes are already scanned directly from the source; only
          // encoded classes need a source mapping for the parsed value.
          if (!/&(?:#|[a-z])/i.test(attrRaw)) continue;
          // marked normalizes CRLF and strips block/list prefixes. Only map an
          // attribute back when its spelling is unique; ambiguity fails closed.
          const first = offset === null ? source.indexOf(attrRaw) : offset + loc.startOffset;
          if (first < 0 || (offset === null && (unmappedCode || /[\r\n]/.test(attrRaw) || source.indexOf(attrRaw, first + 1) >= 0 || excluded.some(([left, right]) => first >= left && first < right)))) {
            findings.push({ file, kind: 'unresolved', signature: `ambiguous Markdown class @ ${normalize(attrRaw)}` });
            continue;
          }
          const start = first, end = start + attrRaw.length;
          if (seenAttributes.has(start)) continue;
          seenAttributes.add(start);
          const raw = source.slice(start, end);
          if (/&(?:#|[a-z])/i.test(raw)) {
            decodedMarkupRanges.push([start, end]);
            if (/&[a-z][a-z\d]*;?/i.test(raw)) findings.push({ file, kind: 'unresolved', signature: `encoded HTML class @ ${signature(source, start)}` });
            for (const token of attr.value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
              const prefix = attr.value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
              if (!prefix.split(':').includes('dark')) findings.push({ file, kind: 'weak', signature: `encoded ${token[0]} @ ${normalize(raw)}` });
            }
          }
        }
        for (const child of node.childNodes ?? []) visit(child);
        if (node.content) visit(node.content);
      };
      visit(tree as MarkupNode);
    };
    if (file.endsWith('.md')) {
      const tokens = marked.lexer(source);
      const codeRanges: Array<[number, number]> = [];
      const commentRanges: Array<[number, number]> = [...source.matchAll(/<!--[\s\S]*?-->/g)].map((match) => [match.index, match.index + match[0].length]);
      let unmappedCode = false;
      marked.walkTokens(tokens, (token) => {
        if (token.type !== 'code' && token.type !== 'codespan') return;
        if (!source.includes(token.raw)) unmappedCode = true;
        let start = 0;
        while ((start = source.indexOf(token.raw, start)) >= 0) {
          codeRanges.push([start, start + token.raw.length]);
          start += token.raw.length;
        }
      });
      const offsets = new Map<string, number>();
      marked.walkTokens(tokens, (token) => {
        if (token.type !== 'html') return;
        const isComment = token.raw.trimStart().startsWith('<!--');
        const from = offsets.get(token.raw) ?? 0;
        let offset = source.indexOf(token.raw, from);
        while (offset >= 0 && (codeRanges.some(([left, right]) => offset >= left && offset < right) || (!isComment && commentRanges.some(([left, right]) => offset >= left && offset < right)))) offset = source.indexOf(token.raw, offset + 1);
        if (unmappedCode && offset >= 0 && source.indexOf(token.raw, offset + 1) >= 0) offset = -1;
        if (offset >= 0) offsets.set(token.raw, offset + token.raw.length);
        scanMarkup(token.raw, offset < 0 ? null : offset, [...codeRanges, ...commentRanges], unmappedCode);
      });
    } else scanMarkup(source, 0);
  }
  for (const { start, finding } of rawWeak) if (!decodedMarkupRanges.some(([left, right]) => start >= left && start < right)) findings.push(finding);
  // Preserve the old HTML partial-entity warning outside parsed class
  // attributes (including script strings); these are not treated as live markup.
  if (file.endsWith('.html')) for (const match of source.matchAll(/text-(?=&(?:#\d+|#x[\da-f]+|[\w]+);)/gi)) {
    if (!decodedMarkupRanges.some(([left, right]) => match.index >= left && match.index < right)) findings.push({ file, kind: 'unresolved', signature: `encoded HTML class @ ${signature(source, match.index)}` });
  }
  if (file.endsWith('.json')) {
    const visitJson = (value: unknown, path: string): void => {
      if (typeof value === 'string') {
        for (const token of value.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
          const prefix = value.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
          if (!prefix.split(':').includes('dark')) findings.push({ file, kind: 'weak', signature: `JSON ${path} @ ${normalize(value)}` });
        }
      } else if (Array.isArray(value)) value.forEach((entry, index) => visitJson(entry, `${path}[${index}]`));
      else if (value && typeof value === 'object') for (const [key, entry] of Object.entries(value)) visitJson(entry, `${path}.${key}`);
    };
    visitJson(JSON.parse(source), '$');
  }
  const inspectScript = (script: string, offset: number): void => {
    const ast = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') || file.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if ((ast as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics?.length) throw new Error(`Unparseable script in ${file}`);
    const closedTs = (node: ts.Expression): boolean => {
      if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return true;
      if (ts.isParenthesizedExpression(node)) return closedTs(node.expression);
      if (ts.isConditionalExpression(node)) return closedTs(node.whenTrue) && closedTs(node.whenFalse);
      if (ts.isBinaryExpression(node)) return node.operatorToken.kind === ts.SyntaxKind.PlusToken && staticTsString(node) !== null;
      return false;
    };
    const staticTsString = (node: ts.Expression): string | null => {
      if (ts.isStringLiteralLike(node)) return node.text;
      if (ts.isParenthesizedExpression(node)) return staticTsString(node.expression);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = staticTsString(node.left);
        const right = staticTsString(node.right);
        return left === null || right === null ? null : left + right;
      }
      if (ts.isTemplateExpression(node)) {
        const parts = node.templateSpans.map((span) => staticTsString(span.expression));
        return parts.some((part) => part === null) ? null : node.head.text + node.templateSpans.map((span, i) => parts[i] + span.literal.text).join('');
      }
      return null;
    };
    const enclosedInStatic = (node: ts.Node): boolean => {
      let current = node;
      while (ts.isParenthesizedExpression(current.parent)) current = current.parent;
      const parent = current.parent;
      return (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken && staticTsString(parent) !== null) || (ts.isTemplateSpan(parent) && ts.isTemplateExpression(parent.parent) && staticTsString(parent.parent) !== null);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) && ts.isVariableStatement(node.parent.parent) && ts.isSourceFile(node.parent.parent.parent)) {
        const value = staticTsString(node.initializer);
        // A known but incomplete token can still be extended elsewhere.
        const incomplete = value !== null && (['text-amber-50', ...[1,2,3,4,5,6,7].map((n) => `text-amber-${n}00`)].some((token) =>
          Array.from({ length: token.length - 5 }, (_, i) => token.slice(0, i + 5)).some((prefix) => value.endsWith(prefix))) || /text(?:-(?:amber-)?)?\$?\{/.test(value));
        if (value !== null && !incomplete) {
          staticRanges.push([offset + node.initializer.getStart(ast), offset + node.initializer.end]);
        }
      }
      if (ts.isStringLiteralLike(node)) {
        if (!enclosedInStatic(node)) encodedTokens(node.text, offset + node.getStart(ast), offset + node.end);
      }
      if (ts.isPropertyAssignment(node) && ((ts.isIdentifier(node.name) && node.name.text === 'color') || (ts.isStringLiteralLike(node.name) && node.name.text === 'color')) && ts.isStringLiteralLike(node.initializer) && /^(?:#(?:ffd166|ffb703|fb8500|e07600|c46700)|var\(\s*--color-amber-(?:50|[1-7]00)\s*\))$/i.test(node.initializer.text)) {
        findings.push({ file, kind: 'weak', signature: `object color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const value = staticTsString(node);
        if (value !== null) {
          if (!enclosedInStatic(node)) encodedTokens(value, offset + node.getStart(ast), offset + node.end);
        } else dynamicRanges.push([offset + node.getStart(ast), offset + node.end]);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'color' && ts.isPropertyAccessExpression(node.left.expression) && node.left.expression.name.text === 'style') {
        if (ts.isStringLiteralLike(node.right) && /^(?:#(?:ffd166|ffb703|fb8500|e07600|c46700)|var\(\s*--color-amber-(?:50|[1-7]00)(?:\s*,[^)]*)?\s*\))$/i.test(node.right.text)) {
          findings.push({ file, kind: 'weak', signature: `style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
        } else if (!closedTs(node.right)) {
          findings.push({ file, kind: 'unresolved', signature: `dynamic style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'cssText' && ts.isPropertyAccessExpression(node.left.expression) && node.left.expression.name.text === 'style' && !closedTs(node.right)) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic cssText @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setProperty' && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'style' && node.arguments.length >= 2 && (!ts.isStringLiteralLike(node.arguments[0]) || node.arguments[0].text.toLowerCase() === 'color') && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic style property @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setProperty' && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'style' && node.arguments.length >= 2 && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.toLowerCase() === 'color' && ts.isStringLiteralLike(node.arguments[1]) && /^(?:#(?:ffd166|ffb703|fb8500|e07600|c46700)|var\(\s*--color-amber-(?:50|[1-7]00)\s*\))$/i.test(node.arguments[1].text)) {
        findings.push({ file, kind: 'weak', signature: `style color @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isTemplateExpression(node)) {
        const parts = node.templateSpans.map((span) => staticTsString(span.expression));
        if (parts.every((part) => part !== null)) {
          const value = node.head.text + node.templateSpans.map((span, index) => parts[index] + span.literal.text).join('');
          if (!enclosedInStatic(node)) encodedTokens(value, offset + node.getStart(ast), offset + node.end);
        } else dynamicRanges.push([offset + node.getStart(ast), offset + node.end]);
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join' && ts.isArrayLiteralExpression(node.expression.expression)) {
        const parts = node.expression.expression.elements;
        if (parts.some((part) => ts.isStringLiteralLike(part) && /^(?:text|text-|text-amber|text-amber-)$/.test(part.text))) {
          const separator = node.arguments[0];
          const allStatic = parts.every(ts.isStringLiteralLike) && (!separator || ts.isStringLiteralLike(separator));
          const joined = allStatic ? parts.map((part) => (part as ts.StringLiteralLike).text).join(separator ? (separator as ts.StringLiteralLike).text : ',') : null;
          if (joined === null || /(?:^|\s)text-amber-(?:50|[1-7]00)(?:\s|$)/.test(joined)) {
            findings.push({ file, kind: joined === null ? 'unresolved' : 'weak', signature: `assembled class @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
          }
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment && !closedTs(node.right)) {
        const name = ts.isPropertyAccessExpression(node.left) ? node.left.name.text : ts.isElementAccessExpression(node.left) && node.left.argumentExpression && ts.isStringLiteralLike(node.left.argumentExpression) ? node.left.argumentExpression.text : null;
        if (name === 'className') findings.push({ file, kind: 'unresolved', signature: `dynamic className @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
        if (name && ['innerHTML', 'outerHTML'].includes(name)) findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ['add', 'replace', 'toggle'].includes(node.expression.name.text) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'classList' && node.arguments.some((arg) => !closedTs(arg))) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic classList @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setAttribute' && node.arguments.length >= 2 && (!ts.isStringLiteralLike(node.arguments[0]) || node.arguments[0].text.toLowerCase() === 'class') && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic setAttribute @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'insertAdjacentHTML' && node.arguments.length >= 2 && !closedTs(node.arguments[1])) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isJsxAttribute(node) && ['class', 'className'].includes(node.name.getText(ast)) && node.initializer && ts.isJsxExpression(node.initializer) && (!node.initializer.expression || !closedTs(node.initializer.expression))) {
        findings.push({ file, kind: 'unresolved', signature: `dynamic JSX class @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      if (ts.isJsxSpreadAttribute(node)) {
        findings.push({ file, kind: 'unresolved', signature: `JSX spread @ ${normalize(source.slice(offset + node.getStart(ast), offset + node.end))}` });
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  };
  if (file.endsWith('.svelte')) {
    const ast = parse(source, { modern: true }); // parse errors fail closed
    const resolveLocalClass = localClassConstants(source, ast);
    for (const script of [ast.instance, ast.module]) {
      if (script) {
        // Svelte's ESTree Program has source offsets at runtime, although its
        // public Program type omits them.
        const content = script.content as unknown as { start: number; end: number };
        if (!Number.isSafeInteger(content.start) || !Number.isSafeInteger(content.end) || content.start < 0 || content.end < content.start || content.end > source.length) throw new Error(`Missing script offsets in ${file}`);
        inspectScript(source.slice(content.start, content.end), content.start);
      }
    }
    const walk = (value: unknown): void => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) { value.forEach(walk); return; }
      const node = value as Node;
      if (node.type === 'ExpressionTag' && node.expression && typeof node.expression.start === 'number' && typeof node.expression.end === 'number') {
        const start = node.expression.start;
        inspectScript(`(${source.slice(start, node.expression.end)})`, start - 1);
      }
      if ((node.type === 'Attribute' && node.name === 'style') || (node.type === 'StyleDirective' && node.name === 'color')) {
        const parts = Array.isArray(node.value) ? node.value as Node[] : [node.value as Node];
        if (parts.some((part) => part?.type === 'ExpressionTag' && !closed(part.expression))) findings.push({ file, kind: 'unresolved', signature: `dynamic style @ ${normalize(source.slice(node.start, node.end))}` });
        const raw = source.slice(node.start, node.end);
        if (node.type === 'StyleDirective' && /(?:#(?:ffd166|ffb703|fb8500|e07600|c46700)|--color-amber-(?:50|[1-7]00))/i.test(raw)) findings.push({ file, kind: 'weak', signature: `style color @ ${normalize(raw)}` });
      }
      if (node.type === 'Attribute' && node.name === 'fill' && /#(?:ffd166|ffb703|fb8500|e07600|c46700)\b/i.test(source.slice(node.start, node.end))) {
        findings.push({ file, kind: 'weak', signature: `fill @ ${normalize(source.slice(node.start, node.end))}` });
      }
      if (node.type === 'Attribute' && node.name === 'class') {
        const parts = Array.isArray(node.value) ? node.value as Node[] : [node.value as Node];
        const resolved = parts.filter((part) => part.type === 'ExpressionTag').map((part) => ({ part, value: resolveLocalClass(part.expression, parts.length === 1) }));
        if (resolved.some(({ part, value }) => !closed(part.expression) && !value?.usedLocal)) {
          findings.push({ file, kind: 'unresolved', signature: `dynamic class @ ${normalize(source.slice(node.start, node.end))}` });
        }
        const weak = new Map<string, number>();
        const countResolved = (values: string[], masks?: boolean[][], boundaries?: number[][]) => {
          const maximum = new Map<string, number>();
          for (const [index, item] of values.entries()) {
            const counts = new Map<string, number>();
            for (const token of item.matchAll(/(?<![\w-])text-amber-(?:50|[1-7]00)(?![\w-])/g)) {
              const prefix = item.slice(0, token.index).match(/([^\s"'`{}]+:)$/)?.[1] ?? '';
              if (!prefix.split(':').includes('dark') && (!masks || masks[index].slice(token.index, token.index + token[0].length).some(Boolean) || boundaries?.[index].some((i) => i > token.index && i < token.index + token[0].length))) counts.set(token[0], (counts.get(token[0]) ?? 0) + 1);
            }
            for (const [token,count] of counts) maximum.set(token, Math.max(maximum.get(token) ?? 0, count));
          }
          return maximum;
        };
        for (const { value } of resolved) if (value?.usedLocal) {
          for (const [token,count] of countResolved(value.variants.map((v) => v.text), value.variants.map((v) => v.local), value.variants.map((v) => v.emptyBoundaries))) weak.set(token, (weak.get(token) ?? 0) + count);
        }
        // Tokens can be assembled across several adjacent attribute parts.
        // Bound the cross product and fail closed if it cannot be enumerated.
        if (resolved.some(({ value }) => value?.usedLocal)) {
          let whole: { text: string; local: boolean[]; emptyBoundaries: number[] }[] = [{ text: '', local: [], emptyBoundaries: [] }];
          let complete = true;
          for (const part of parts) {
            const value = part.type === 'Text' && typeof part.data === 'string'
              ? [{ text: part.data, local: Array(part.data.length).fill(false) as boolean[], emptyBoundaries: [] as number[] }]
              : part.type === 'ExpressionTag' ? resolveLocalClass(part.expression, parts.length === 1)?.variants : undefined;
            if (!value || whole.length * value.length > 128) { complete = false; break; }
            whole = whole.flatMap((left) => value.map((right) => ({ text: left.text + right.text, local: [...left.local, ...right.local], emptyBoundaries: [...left.emptyBoundaries, left.text.length, ...right.emptyBoundaries.map((i) => i + left.text.length)] })));
          }
          if (complete) {
            for (const [token,count] of countResolved(whole.map((v) => v.text), whole.map((v) => v.local), whole.map((v) => v.emptyBoundaries))) weak.set(token, Math.max(weak.get(token) ?? 0, count));
          }
          else if (!resolved.some(({ part, value }) => !closed(part.expression) && !value?.usedLocal)) {
            findings.push({ file, kind: 'unresolved', signature: `dynamic class @ ${normalize(source.slice(node.start, node.end))}` });
          }
        }
        for (const [token, count] of weak) for (let i = 0; i < count; i++) findings.push({ file, kind: 'weak', signature: `resolved ${token} @ ${normalize(source.slice(node.start, node.end))}` });
        const scanValues = (value: unknown): void => {
          if (!value || typeof value !== 'object') return;
          if (Array.isArray(value)) { value.forEach(scanValues); return; }
          const part = value as Node;
          const text = part.type === 'Text' ? part.data : null;
          if (typeof text === 'string' && typeof part.start === 'number' && typeof part.end === 'number') encodedTokens(text, part.start, part.end);
          for (const [key, child] of Object.entries(part)) if (key !== 'metadata' && key !== 'loc') scanValues(child);
        };
        scanValues(node.value);
      }
      if (node.type === 'SpreadAttribute') {
        findings.push({ file, kind: 'unresolved', signature: `spread attribute @ ${normalize(source.slice(node.start, node.end))}` });
      }
      if (node.type === 'HtmlTag') {
        findings.push({ file, kind: 'unresolved', signature: `dynamic HTML @ ${normalize(source.slice(node.start, node.end))}` });
      }
      // Scripts are scanned as text above. Only markup attributes need this walk.
      for (const [key, child] of Object.entries(node)) {
        if (key !== 'metadata' && key !== 'expression' && key !== 'loc') walk(child);
      }
    };
    walk(ast.fragment);
  } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file)) {
    inspectScript(source, 0);
  }
  for (const match of partials) {
    const contained = ([start,end]: [number,number]) => start <= match.index && end >= match.index + match[0].length;
    if (!staticRanges.some(contained) || dynamicRanges.some(contained)) {
      findings.push({ file, kind: 'unresolved', signature: `partial text class @ ${signature(source, match.index)}` });
    }
  }
  return findings;
}

/** Exceptions are exact, counted, reasoned and must still match a finding. */
export function validateFindings(findings: Finding[], exceptions: Exception[]): string[] {
  const errors: string[] = [];
  const key = (x: Finding) => JSON.stringify([x.file, x.kind, x.signature]);
  const remaining = new Map<string, number>();
  for (const finding of findings) remaining.set(key(finding), (remaining.get(key(finding)) ?? 0) + 1);
  for (const exception of exceptions) {
    const k = key(exception);
    if (!exception.reason.trim()) { errors.push(`Missing reason: ${k}`); continue; }
    const needed = exception.count ?? 1;
    if (!Number.isSafeInteger(needed) || needed < 1) { errors.push(`Invalid count: ${k}`); continue; }
    const count = remaining.get(k) ?? 0;
    if (count < needed) errors.push(`Stale or duplicate exception: ${k}`);
    else remaining.set(k, count - needed);
  }
  for (const [k, count] of remaining) if (count) errors.push(`Unreviewed (${count}): ${k}`);
  return errors;
}
