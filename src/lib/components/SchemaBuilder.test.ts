import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SchemaBuilder from './SchemaBuilder.svelte';

// #2872: at 390px the add-field name input shrank to ~75px because it could
// shrink to zero. The row already wraps; the input needs a floor so it wraps
// instead of squeezing.
const value = JSON.stringify({ objectTypes: { competitor: { fields: {} } } });

describe('SchemaBuilder layout', () => {
  it('the add-field name input keeps a minimum width and the row wraps', () => {
    const { body } = render(SchemaBuilder as never, { props: { value, onchange: () => {} } as never });
    const tag = /<input[^>]*aria-label="Field name"[^>]*>/.exec(body)?.[0] ?? '';
    expect(tag).not.toBe('');
    expect(tag).toMatch(/min-w-\[1[0-9]rem\]|min-w-\[[1-9][0-9]{2}px\]/);
    expect(tag).not.toContain('min-w-0');
    const row = body.slice(0, body.indexOf(tag));
    expect(row.slice(row.lastIndexOf('<div'))).toContain('flex-wrap');
  });

  // #2922: the add-collection row had the same squeeze (~133px at 390px)
  // because its input kept `min-w-0 flex-1`.
  it('the collection name input keeps a minimum width and the row wraps', () => {
    const { body } = render(SchemaBuilder as never, { props: { value, onchange: () => {} } as never });
    const tag = /<input[^>]*aria-label="Collection name"[^>]*>/.exec(body)?.[0] ?? '';
    expect(tag).not.toBe('');
    expect(tag).toMatch(/min-w-\[1[0-9]rem\]|min-w-\[[1-9][0-9]{2}px\]/);
    expect(tag).not.toContain('min-w-0');
    const row = body.slice(0, body.indexOf(tag));
    expect(row.slice(row.lastIndexOf('<div'))).toContain('flex-wrap');
  });
});
