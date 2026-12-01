import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { realKitEnhance } from './real-kit-forms';

it('reports a named error when Kit introduces an unexpected import', () => {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('@sveltejs/kit/package.json'));
  const source = readFileSync(join(root, 'src/runtime/app/forms.js'), 'utf8');
  const changed = "import { surprise } from './new-runtime.js';\n" + source;
  expect(() => (realKitEnhance as (source: string) => unknown)(changed)).toThrow('Kit forms source shape changed');
});
