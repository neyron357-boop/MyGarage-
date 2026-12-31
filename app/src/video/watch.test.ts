import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstOf, QUIET, Stalled, watched } from './watch';

const never = () => new Promise<never>(() => undefined);

describe('v1.143.1: work that may never come back', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('silent — given up after its seconds, not before', async () => {
    const got = vi.fn();
    watched('sound', never).catch(got);
    await vi.advanceTimersByTimeAsync((QUIET - 1) * 1000);
    expect(got).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(got.mock.calls[0][0]).toBeInstanceOf(Stalled);
  });

  it('slow but going — waited for as long as it takes', async () => {
    const p = watched('sound', async (alive) => {
      for (let i = 0; i < 10; i++) {
        await new Promise((ok) => setTimeout(ok, (QUIET - 2) * 1000));
        alive();
      }
      return 'made';
    });
    await vi.advanceTimersByTimeAsync(QUIET * 10_000);
    expect(await p).toBe('made');
  });

  it('called off — over at once, though the work never answers', async () => {
    const stop = new AbortController();
    const p = watched('sound', never, stop.signal);
    stop.abort();
    await expect(p).rejects.toBe(stop.signal.reason);
    await expect(watched('sound', never, stop.signal)).rejects.toBe(stop.signal.reason);
  });

  it('its own error is said as it is', async () => {
    const e = new Error('no');
    await expect(watched('sound', () => Promise.reject(e))).rejects.toBe(e);
  });

  it('one way after another; none — the last one’s error; called off — no more of them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const go = vi.fn(async (n: number) => {
      if (n < 3) throw new Error(`way ${n}`);
      return n;
    });
    expect(await firstOf([1, 2, 3, 4], go)).toBe(3);
    expect(go).toHaveBeenCalledTimes(3);
    await expect(firstOf([1, 2], go)).rejects.toThrow('way 2');
    const stop = new AbortController();
    const cut = vi.fn(async () => {
      stop.abort();
      throw new Error('cut');
    });
    await expect(firstOf([1, 2], cut, stop.signal)).rejects.toBe(stop.signal.reason);
    expect(cut).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
