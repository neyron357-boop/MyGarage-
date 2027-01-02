import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callJson, SyncError } from './api';
import { setSyncConfig, type SyncConfig } from './config';
import { HEDGE_MS, hedged } from './hedge';
import { NEAR, setNear } from './route';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setSyncConfig(null);
  setNear(undefined);
});
/** A road that says its word after `ms`; `calls` — which were asked, `cut` — which were let go. */
function roads(...says: { ms: number; ok?: string; bad?: string }[]) {
  const calls: boolean[] = [];
  const cut: boolean[] = [];
  const ask = (again: boolean, stop: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      calls.push(again);
      const s = says[again ? 1 : 0];
      const timer = setTimeout(() => (s.ok ? resolve(s.ok) : reject(new Error(s.bad))), s.ms);
      stop.addEventListener('abort', () => {
        cut.push(again);
        clearTimeout(timer);
        reject(new Error('stopped'));
      });
    });
  return { ask, calls, cut };
}
const ended = (p: Promise<string>) => p.then((r) => r, (e: Error) => `! ${e.message}`);

describe('v1.169 (№13) — a send with no answer asked by the other road', () => {
  it('answered in time — asked once', async () => {
    const r = roads({ ms: 2000, ok: 'a' }, { ms: 1, ok: 'b' });
    const p = ended(hedged(r.ask));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await p).toBe('a');
    expect(r.calls).toEqual([false]);
  });
  it('silent — the other road after a few seconds, and the stuck one let go', async () => {
    const r = roads({ ms: 80_000, ok: 'a' }, { ms: 500, ok: 'b' });
    const stuck = vi.fn();
    const p = ended(hedged(r.ask, { stuck }));
    await vi.advanceTimersByTimeAsync(HEDGE_MS + 600);
    expect(await p).toBe('b');
    expect(stuck).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.cut).toEqual([false]);
    expect(stuck).toHaveBeenCalledTimes(1);
  });
  it('both answer together (the message was slow, not the road) — the road stays', async () => {
    const r = roads({ ms: 9000, ok: 'a' }, { ms: 2900, ok: 'b' });
    const stuck = vi.fn();
    const p = ended(hedged(r.ask, { stuck }));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await p).toBe('b');
    expect(stuck).not.toHaveBeenCalled();
  });
  it('the other road is not there — the first is waited for as before', async () => {
    const r = roads({ ms: 30_000, ok: 'a' }, { ms: 100, bad: 'offline' });
    const p = ended(hedged(r.ask));
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await p).toBe('a');
  });
  it('a refusal at once is a refusal; one after the second was asked waits for its word', async () => {
    const quick = roads({ ms: 300, bad: 'no such chat' }, { ms: 1, ok: 'b' });
    expect(await Promise.all([ended(hedged(quick.ask)), vi.advanceTimersByTimeAsync(10_000)]).then((x) => x[0])).toBe('! no such chat');
    expect(quick.calls).toEqual([false]);
    const late = roads({ ms: 7000, bad: 'offline' }, { ms: 3000, ok: 'b' });
    expect(await Promise.all([ended(hedged(late.ask)), vi.advanceTimersByTimeAsync(10_000)]).then((x) => x[0])).toBe('b');
    // (the one before this line was reset while the message was on its way by the other: never «not sent» of what goes)
    const slow = roads({ ms: 7000, bad: 'offline' }, { ms: 30_000, ok: 'b' });
    expect(await Promise.all([ended(hedged(slow.ask)), vi.advanceTimersByTimeAsync(40_000)]).then((x) => x[0])).toBe('b');
    const absent = (e: unknown) => (e as Error).message === 'offline';
    const both = roads({ ms: 7000, bad: 'offline' }, { ms: 9000, bad: 'timeout' });
    expect(await Promise.all([ended(hedged(both.ask, { absent })), vi.advanceTimersByTimeAsync(40_000)]).then((x) => x[0])).toBe('! timeout');
    const alone = roads({ ms: 7000, bad: 'not sent' }, { ms: 9000, bad: 'offline' });
    expect(await Promise.all([ended(hedged(alone.ask, { absent })), vi.advanceTimersByTimeAsync(40_000)]).then((x) => x[0])).toBe('! not sent');
  });
  it('on the server’s own computer the second ask goes by the tunnel, the words the same', async () => {
    const cfg: SyncConfig = { url: 'https://garage.trycloudflare.com', token: 't1', deviceId: 'd1', deviceName: 'PC', pairedAt: '2026-12-17T00:00:00Z' };
    setSyncConfig(cfg);
    setNear({ token: 't1', ok: true, at: Date.now(), again: 0 });
    const asked: [string, string][] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      asked.push([url, String(init.body)]);
      if (!url.startsWith(NEAR)) return Promise.resolve(new Response('{"msg":1}', { status: 200 }));
      return new Promise((_, no) => init.signal!.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' }))));
    });
    const p = hedged((far, stop) => callJson(cfg, '/api/wa/send', { method: 'POST', body: { key: 'p:1' }, far, stop }));
    await vi.advanceTimersByTimeAsync(HEDGE_MS + 10);
    expect(await p).toEqual({ msg: 1 });
    expect(asked).toEqual([
      [`${NEAR}/api/wa/send`, '{"key":"p:1"}'],
      [`${cfg.url}/api/wa/send`, '{"key":"p:1"}'],
    ]);
    expect(new SyncError(0, 'x').status).toBe(0);
  });
});
