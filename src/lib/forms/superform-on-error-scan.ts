/**
 * portal#2751: finds `superForm(` calls whose options object does not name `onError`.
 *
 * A call is read as `superForm(<initial>, <options>)`: the scan walks to the call's matching close paren
 * (skipping strings, template literals and comments), splits the arguments at the top-level comma, and looks for
 * an `onError` KEY (`onError:` or the shorthand `onError`) at the top level of the options object. A mention in a
 * comment, a longer name such as `onErrorish`, or a nested object's key does not count.
 */
const CALL = /\bsuperForm\s*(?:<[^()]*>)?\s*\(/g;

function skipLiteral(src: string, i: number): number {
  const c = src[i];
  if (c === '/' && src[i + 1] === '/') return src.indexOf('\n', i) === -1 ? src.length : src.indexOf('\n', i);
  if (c === '/' && src[i + 1] === '*') return src.indexOf('*/', i) === -1 ? src.length : src.indexOf('*/', i) + 1;
  if (c === "'" || c === '"' || c === '`') {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === '\\') j++;
      else if (src[j] === c) return j;
    }
    return src.length;
  }
  return i;
}

/** Splits the argument text of a call at its top-level commas. */
function splitArgs(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i++) {
    const skipped = skipLiteral(args, i);
    if (skipped !== i) { i = skipped; continue; }
    const c = args[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 0) { parts.push(args.slice(start, i)); start = i + 1; }
  }
  parts.push(args.slice(start));
  return parts;
}

/** True when `options` (an object literal) has `onError` as a top-level key. */
function namesOnError(options: string): boolean {
  const text = options.trim();
  if (!text.startsWith('{')) return false;
  const inner = text.slice(1, text.lastIndexOf('}'));
  return splitArgs(inner).some((entry) => {
    let code = '';
    for (let i = 0; i < entry.length; i++) {
      const skipped = skipLiteral(entry, i);
      if (skipped !== i) { i = skipped; continue; }
      code += entry[i];
    }
    return /^\s*onError\s*(?:[:,(]|$)/.test(code);
  });
}

/** One entry per `superForm(` call that does not name `onError`; `index` is where the call starts. */
export function findSuperFormCallsWithoutOnError(src: string): { index: number }[] {
  const found: { index: number }[] = [];
  for (const m of src.matchAll(CALL)) {
    const open = m.index + m[0].length;
    let depth = 1;
    let close = -1;
    for (let i = open; i < src.length; i++) {
      const skipped = skipLiteral(src, i);
      if (skipped !== i) { i = skipped; continue; }
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) { close = i; break; }
    }
    if (close === -1) continue;
    const args = splitArgs(src.slice(open, close));
    if (!args[1] || !namesOnError(args[1])) found.push({ index: m.index });
  }
  return found;
}
