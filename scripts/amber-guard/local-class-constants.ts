import ts from 'typescript';

type SvelteNode = { type?: string; start?: number; end?: number; name?: string; [key: string]: unknown };
type SvelteAst = { instance: unknown; module: unknown; fragment: unknown };
type Variant = { text: string; local: boolean[]; emptyBoundaries: number[] };
type Value = { values: string[]; usedLocal: boolean; variants: Variant[] };
const LIMIT = 128;

/** Resolve only unambiguous immutable, file-local strings. Unknown is never safe. */
export function localClassConstants(source: string, tree: SvelteAst) {
  const declarations = new Map<string, ts.Expression[]>();
  const bindingCounts = new Map<string, number>();
  const writes = new Set<string>();
  const count = (name: string) => bindingCounts.set(name, (bindingCounts.get(name) ?? 0) + 1);
  const tsNames = (name: ts.BindingName): string[] => ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((e) => ts.isBindingElement(e) ? tsNames(e.name) : []);
  const writeTs = (node: ts.Node) => {
    if (ts.isIdentifier(node)) writes.add(node.text);
    else ts.forEachChild(node, writeTs);
  };
  for (const section of [tree.instance, tree.module]) {
    if (!section) continue;
    const content = (section as { content: { start: number; end: number } }).content;
    const script = source.slice(content.start, content.end);
    const ast = ts.createSourceFile('component.ts', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n)) {
        const names = tsNames(n.name); names.forEach(count);
        const list = n.parent;
        if (names.length === 1 && ts.isIdentifier(n.name) && n.initializer && ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) && ts.isVariableStatement(list.parent) && ts.isSourceFile(list.parent.parent)) {
          declarations.set(n.name.text, [n.initializer]);
        }
      } else if (ts.isParameter(n)) tsNames(n.name).forEach(count);
      else if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name) count(n.name.text);
      else if (ts.isImportClause(n) && n.name) count(n.name.text);
      else if (ts.isImportSpecifier(n) || ts.isNamespaceImport(n) || ts.isImportEqualsDeclaration(n)) count(n.name.text);
      if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) writeTs(n.left);
      if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) writeTs(n.operand);
      if ((ts.isForOfStatement(n) || ts.isForInStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) writeTs(n.initializer);
      ts.forEachChild(n, visit);
    };
    visit(ast);
  }
  // Svelte scopes (each/await/snippet/const and inline functions) can shadow a
  // script constant. Reject that name everywhere instead of guessing its scope.
  const pattern = (value: unknown, into: (name: string) => void): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach((v) => pattern(v, into)); return; }
    const n = value as SvelteNode;
    if (n.type === 'Identifier' && n.name) { into(n.name); return; }
    if (n.type === 'Property') { pattern(n.value, into); return; }
    for (const [k,v] of Object.entries(n)) if (!['metadata','loc','start','end'].includes(k)) pattern(v, into);
  };
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const n = value as SvelteNode;
    if (n.type === 'EachBlock') { pattern(n.context, count); if (typeof n.index === 'string') count(n.index); }
    if (n.type === 'AwaitBlock') { pattern(n.value, count); pattern(n.error, count); }
    if (n.type === 'SnippetBlock') { pattern(n.expression, count); pattern(n.parameters, count); }
    if (n.type === 'VariableDeclarator') pattern(n.id, count);
    if (['FunctionExpression','ArrowFunctionExpression','FunctionDeclaration'].includes(n.type ?? '')) { pattern(n.id, count); pattern(n.params, count); }
    if (n.type === 'CatchClause') pattern(n.param, count);
    if (n.type === 'LetDirective') {
      if (n.expression) pattern(n.expression, count);
      else if (n.name) count(n.name);
    }
    if (n.type === 'BindDirective') pattern(n.expression, (name) => writes.add(name));
    if (n.type === 'AssignmentExpression') pattern(n.left, (name) => writes.add(name));
    if (n.type === 'UpdateExpression') pattern(n.argument, (name) => writes.add(name));
    for (const [k,v] of Object.entries(n)) if (!['metadata','loc','start','end'].includes(k)) walk(v);
  };
  walk(tree.fragment);

  const make = (variants: Variant[], usedLocal = false): Value => ({ variants, values: [...new Set(variants.map((v) => v.text))], usedLocal });
  const literal = (text: string): Variant => ({ text, local: Array(text.length).fill(false), emptyBoundaries: [] });
  const combine = (a: Value | null, b: Value | null, join: (x: string, y: string) => string): Value | null => {
    if (!a || !b || a.variants.length * b.variants.length > LIMIT) return null;
    return make(a.variants.flatMap((x) => b.variants.map((y) => {
      const text = join(x.text, y.text);
      return { text, local: [...x.local, ...y.local, ...Array(text.length - x.text.length - y.text.length).fill(false)], emptyBoundaries: [...x.emptyBoundaries, ...y.emptyBoundaries.map((i) => i + x.text.length)] };
    })), a.usedLocal || b.usedLocal);
  };
  const evaluate = (n: ts.Expression, seen: Set<string>, allowFalsy = true): Value | null => {
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isTypeAssertionExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n)) return evaluate(n.expression, seen, allowFalsy);
    if (ts.isStringLiteralLike(n)) return make([literal(n.text)]);
    // JS `+` is numeric until a string participates; treating every literal as
    // a string could turn 100 + 500 into 100500 and hide an amber-600 token.
    if (ts.isNumericLiteral(n)) return null;
    // Boolean/null addition also performs numeric coercion (false + false = 0).
    if (n.kind === ts.SyntaxKind.FalseKeyword || n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(n)) {
      const name = n.text; const decl = declarations.get(name);
      if (!decl || bindingCounts.get(name) !== 1 || writes.has(name) || seen.has(name)) return null;
      const value = evaluate(decl[0], new Set([...seen,name]), allowFalsy);
      return value ? make(value.variants.map((v) => ({ text: v.text, local: Array(v.text.length).fill(true), emptyBoundaries: v.text.length ? [] : [0] })), true) : null;
    }
    if (ts.isConditionalExpression(n)) {
      const a = evaluate(n.whenTrue, seen, allowFalsy), b = evaluate(n.whenFalse, seen, allowFalsy);
      if (!a || !b || a.variants.length + b.variants.length > LIMIT) return null;
      return make([...a.variants, ...b.variants], a.usedLocal || b.usedLocal);
    }
    if (ts.isBinaryExpression(n)) {
      if (n.operatorToken.kind === ts.SyntaxKind.PlusToken) return combine(evaluate(n.left,seen,false),evaluate(n.right,seen,false),(a,b)=>a+b);
      if (n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (!allowFalsy) return null;
        const right=evaluate(n.right,seen,allowFalsy); return right ? make([literal(''), ...right.variants], right.usedLocal) : null;
      }
      if (n.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        const a=evaluate(n.left,seen,allowFalsy), b=evaluate(n.right,seen,allowFalsy); if (!a || !b || a.variants.length+b.variants.length>LIMIT) return null;
        return make([...a.variants,...b.variants], a.usedLocal || b.usedLocal);
      }
    }
    if (ts.isTemplateExpression(n)) {
      let value: Value | null = make([literal(n.head.text)]);
      for (const span of n.templateSpans) value=combine(value,evaluate(span.expression,seen,false),(a,b)=>a+b+span.literal.text);
      return value;
    }
    return null;
  };
  return (node: SvelteNode | undefined, allowFalsy = true): Value | null => {
    if (!node || typeof node.start !== 'number' || typeof node.end !== 'number') return null;
    const ast=ts.createSourceFile('expression.ts',`(${source.slice(node.start,node.end)})`,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
    if ((ast as ts.SourceFile & {parseDiagnostics?: readonly ts.Diagnostic[]}).parseDiagnostics?.length) return null;
    const first=ast.statements[0];
    return first && ts.isExpressionStatement(first) ? evaluate(first.expression,new Set(),allowFalsy) : null;
  };
}
