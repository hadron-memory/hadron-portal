/**
 * portal#1392 (Rook's optional §10 pin on #1388): the Blocked chip is the server's `blocked` flag and
 * nothing else. `blocked: null` (the server could not say) and `false` render no chip; only `true` does.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TaskStateChips from './TaskStateChips.svelte';

const chips = (blocked: boolean | null) => render(TaskStateChips, { props: { task: { status: 'PENDING', queued: false, waitingOnChildren: false, blocked } as never } }).body;

describe('TaskStateChips Blocked chip', () => {
  it.each([null, false])('blocked: %s renders no Blocked chip', (blocked) => {
    expect(chips(blocked)).not.toMatch(/>\s*Blocked\s*</);
  });
  it('control: blocked: true renders the Blocked chip', () => {
    expect(chips(true)).toMatch(/>\s*Blocked\s*</);
  });
});

/**
 * portal#2606 (hadron-server#4997, hrn:node:hadronmemory.com:specs:cor:agt:050:01): the marker is the server's `isProject` and
 * nothing else — a top-level handle, a title or a missing field never invents one.
 */
const marked = (isProject: boolean | undefined, handle = 'AT3.4') => render(TaskStateChips, { props: { task: { status: 'PENDING', queued: false, waitingOnChildren: false, blocked: false, isProject, handle } as never } }).body;

describe('TaskStateChips Project chip', () => {
  it('isProject: true renders the Project chip', () => {
    expect(marked(true)).toMatch(/>\s*Project\s*</);
  });
  it.each([false, undefined])('isProject: %s renders no Project chip, whatever the handle says', (v) => {
    expect(marked(v as boolean | undefined, 'AT3')).not.toMatch(/>\s*Project\s*</);
  });
});
