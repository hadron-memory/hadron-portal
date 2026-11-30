import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWithDeadline } from './install-refresh-deadline';

afterEach(() => vi.useRealTimers());
describe('install refresh deadline', () => {
  it('reports an unresolved refresh without discarding the confirmed result', async () => {
    vi.useFakeTimers();
    const result = refreshWithDeadline(() => new Promise<void>(() => {}), 100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(result).resolves.toBe(false);
  });
  it('reports a successful refresh and clears its timer', async () => {
    vi.useFakeTimers();
    await expect(refreshWithDeadline(async () => {}, 100)).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reports a rejected refresh and clears its timer', async () => {
    vi.useFakeTimers();
    await expect(refreshWithDeadline(async () => { throw new Error('refresh'); }, 100)).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
