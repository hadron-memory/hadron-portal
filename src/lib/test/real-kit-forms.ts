/** Load the installed Kit implementation, substituting only its runtime imports.
 * The ordinary client-test alias deliberately makes enhance inert; this loader
 * keeps Kit's actual submit listener and cancellation logic for request tests. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const kitRootDir = () => dirname(createRequire(import.meta.url).resolve('@sveltejs/kit/package.json'));

/** The serializer Kit itself resolves, so a test can answer a submit with the wire format Kit reads. */
export function kitDevalue() {
  return createRequire(join(kitRootDir(), 'package.json'))('devalue') as {
    parse: (text: string, revivers?: Record<string, unknown>) => unknown;
    stringify: (value: unknown) => string;
  };
}

export function realKitEnhance(sourceOverride?: string) {
  const kitRoot = kitRootDir();
  const source = sourceOverride ?? readFileSync(join(kitRoot, 'src/runtime/app/forms.js'), 'utf8');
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
    throw new Error('Kit forms source shape changed: update real-kit-forms test loader for the installed version');
  }
  const body = source.replace(/^import .*;$/gm, '').replace(/^export \{ applyAction \};$/m, '').replace(/^export function /gm, 'function ');
  return new Function('BROWSER', 'DEV', 'invalidateAll', 'client_app', 'applyAction', 'server_app', 'devalue', `${body}\nreturn enhance;`)(true, true, () => {}, { decoders: {} }, () => {}, {}, kitDevalue()) as typeof import('$app/forms').enhance;
}
