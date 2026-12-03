import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import SchedulePreview from './SchedulePreview.svelte';

/** portal#1926 — Create is off until an Agent is chosen when the form has a picker, and the waiting text must say so. */
const html = (props: Record<string, unknown>) => render(SchedulePreview as never, { props: { view: { state: 'incomplete' }, ...props } } as never).body;

describe('the incomplete preview text', () => {
  it('names the Agent when the form has a picker', () => {
    expect(html({ hasAgentPicker: true })).toContain('which Agent runs it');
  });
  it('is the old text with no picker', () => {
    const body = html({ hasAgentPicker: false });
    expect(body).toContain('Choose what runs and when.');
    expect(body).not.toContain('Agent');
  });
});
