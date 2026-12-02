import { describe, expect, it } from 'vitest';
import { classViewNodeTypes, defaultClassView, parseClassView, resolveClassView } from './node-class-view';

const q = (s: string) => new URLSearchParams(s);

describe('the Knowledge / Instructions view (portal#2695)', () => {
  it('defaults to Instructions in a system-class memory and Knowledge in every other, both ways', () => {
    expect(defaultClassView('system')).toBe('instructions');
    for (const c of ['app', 'knowledge', 'personal', 'private', 'group', 'org', '', null, undefined]) expect(defaultClassView(c)).toBe('knowledge');
  });

  it('reads the view from the URL, and the URL wins over the default', () => {
    expect(resolveClassView(q('class=knowledge'), 'system')).toBe('knowledge');
    expect(resolveClassView(q('class=instructions'), 'knowledge')).toBe('instructions');
    expect(resolveClassView(q(''), 'system')).toBe('instructions');
  });

  it('never guesses: a repeated or unknown value is undefined, and the page falls back to the default', () => {
    expect(parseClassView(q('class=system'))).toBeUndefined();
    expect(parseClassView(q('class=knowledge&class=instructions'))).toBeUndefined();
    expect(parseClassView(q(''))).toBeNull();
    expect(resolveClassView(q('class=nope'), 'system')).toBe('instructions');
  });

  it('Instructions names the system type and Knowledge names none', () => {
    expect(classViewNodeTypes('instructions')).toEqual(['system']);
    expect(classViewNodeTypes('knowledge')).toBeNull();
  });
});
