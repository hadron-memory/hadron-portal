import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWithDeadline } from './install-refresh-deadline';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
describe('install refresh deadline', () => {
  it('signals a slow refresh, then reports its late success', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const onTimeout = vi.fn();
    const result = refreshWithDeadline(() => new Promise<void>((resolve) => { release = resolve; }), onTimeout, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(onTimeout).toHaveBeenCalledOnce();
    release();
    await expect(result).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reports a successful refresh and clears its timer', async () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    await expect(refreshWithDeadline(async () => {}, onTimeout, 100)).resolves.toBe(true);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('uses a 10-second default deadline', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const onTimeout = vi.fn();
    const result = refreshWithDeadline(() => new Promise<void>((resolve) => { release = resolve; }), onTimeout);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onTimeout).toHaveBeenCalledOnce();
    release(); await result;
  });
  it('handles a synchronous throw without leaking the timer or exception details', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(refreshWithDeadline(() => { throw new Error('private'); }, () => {}, 100)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith('The install page refresh failed.');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reports a rejected refresh without logging its error details', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(refreshWithDeadline(async () => { throw new Error('private'); }, () => {}, 100)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith('The install page refresh failed.');
    expect(vi.getTimerCount()).toBe(0);
  });
});
