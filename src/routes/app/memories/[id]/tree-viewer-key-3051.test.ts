import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('re-keys the tree on viewer as well as memory and class changes', () => {
  const layout = readFileSync(new URL('./+layout.svelte', import.meta.url), 'utf8');
  expect(layout).toContain("{#key JSON.stringify([g.id, classView, data.user?.id ?? ''])}");
});
