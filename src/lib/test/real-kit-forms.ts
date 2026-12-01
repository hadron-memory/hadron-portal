/** Load the installed Kit implementation, substituting only its runtime imports.
 * The ordinary client-test alias deliberately makes enhance inert; this loader
 * keeps Kit's actual submit listener and cancellation logic for request tests. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export function realKitEnhance() {
  const require = createRequire(import.meta.url);
  const kitRoot = dirname(require.resolve('@sveltejs/kit/package.json'));
  const source = readFileSync(join(kitRoot, 'src/runtime/app/forms.js'), 'utf8');
  const body = source.replace(/^import .*;$/gm, '').replace(/^export \{ applyAction \};$/m, '').replace(/^export function /gm, 'function ');
  return new Function('BROWSER', 'DEV', 'invalidateAll', 'client_app', 'applyAction', 'server_app', 'devalue', `${body}\nreturn enhance;`)(true, true, () => {}, {}, () => {}, {}, {}) as typeof import('$app/forms').enhance;
}
