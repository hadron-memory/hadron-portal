/** Load the installed Kit implementation, substituting only its runtime imports.
 * The ordinary client-test alias deliberately makes enhance inert; this loader
 * keeps Kit's actual submit listener and cancellation logic for request tests. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// sourceOverride is a test seam for exercising changed Kit module boundaries.
export function realKitEnhance(sourceOverride?: string) {
  const require = createRequire(import.meta.url);
  const kitRoot = dirname(require.resolve('@sveltejs/kit/package.json'));
  const source = sourceOverride ?? readFileSync(join(kitRoot, 'src/runtime/app/forms.js'), 'utf8');
  // The pending fetch in these tests never enters Kit's response handler.
  // Check its private module boundary before replacing runtime-only imports.
  const expected = [
    "import * as devalue from 'devalue';",
    "import { BROWSER, DEV } from 'esm-env';",
    "import { invalidateAll } from './navigation.js';",
    "import { app as client_app, applyAction } from '../client/client.js';",
    "import { app as server_app } from '../server/app.js';",
    'export { applyAction };',
    'export function deserialize(result) {',
    'export function enhance(form_element, submit = () => {}) {',
  ];
  const actual = source.match(/^\s*(?:import|export)\b[^\n]*$/gm)?.map((line) => line.trim()) ?? [];
  if (actual.length !== expected.length || actual.some((line, index) => line !== expected[index])) {
    const version = (require('@sveltejs/kit/package.json') as { version: string }).version;
    const index = expected.findIndex((line, i) => line !== actual[i]);
    const mismatch = index < 0 ? expected.length : index;
    throw new Error(`Kit forms source shape changed (Kit ${version}): boundary ${mismatch + 1}, expected ${expected[mismatch] ?? '<end>'}, found ${actual[mismatch] ?? '<end>'}; update real-kit-forms test loader`);
  }
  const body = source.replace(/^import .*;$/gm, '').replace(/^export \{ applyAction \};$/m, '').replace(/^export function /gm, 'function ');
  return new Function('BROWSER', 'DEV', 'invalidateAll', 'client_app', 'applyAction', 'server_app', 'devalue', `${body}\nreturn enhance;`)(true, true, () => {}, {}, () => {}, {}, {}) as typeof import('$app/forms').enhance;
}
