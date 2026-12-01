import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { realKitEnhance } from './real-kit-forms';

const require = createRequire(import.meta.url);
const kitRoot = dirname(require.resolve('@sveltejs/kit/package.json'));
const kitVersion = (require('@sveltejs/kit/package.json') as { version: string }).version;
const source = readFileSync(join(kitRoot, 'src/runtime/app/forms.js'), 'utf8');

it('loads the installed unchanged Kit source', () => {
  expect(realKitEnhance(source)).toBeTypeOf('function');
});

it.each([
  ['added import', `import { surprise } from './new-runtime.js';\n${source}`, "import { surprise } from './new-runtime.js';"],
  ['added export', `export const surprise = true;\n${source}`, 'export const surprise = true;'],
  ['removed final export', source.replace('export function enhance(form_element, submit = () => {}) {', 'function enhance(form_element, submit = () => {}) {'), 'export function enhance(form_element, submit = () => {}) {'],
  ['changed import', source.replace("import { BROWSER, DEV } from 'esm-env';", "import { BROWSER } from 'esm-env';"), "import { BROWSER } from 'esm-env';"],
])('reports the boundary and version for %s', (_name, changed, boundary) => {
  expect(changed).not.toBe(source);
  expect(() => realKitEnhance(changed)).toThrow('Kit forms source shape changed');
  expect(() => realKitEnhance(changed)).toThrow(kitVersion);
  expect(() => realKitEnhance(changed)).toThrow(boundary);
});
