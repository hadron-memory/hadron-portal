/** hadron-portal#2837: before hydration a click would post natively and show nothing. */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NodeSchemaCheck from './NodeSchemaCheck.svelte';

describe('node schema check, server rendered (#2837)', () => {
  it('offers the button disabled until the page can show an answer', () => {
    const { body } = render(NodeSchemaCheck, { props: { nodeId: 'n1' } });
    expect(body).toContain('Check schema');
    expect(body).toMatch(/<button[^>]*\sdisabled(=""|\s|>)/);
  });
});
