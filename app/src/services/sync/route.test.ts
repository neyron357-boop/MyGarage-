import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSyncConfig, type SyncConfig } from './config';
import { addressed, forgetVia, NEAR, nearLost, nearNow, onNearLost, serverBase, serverFetch, setNear } from './route';

const cfg: SyncConfig = { url: 'https://garage.trycloudflare.com', token: 't1', deviceId: 'd1', deviceName: 'PC', pairedAt: '2026-12-17T00:00:00Z' };
const ok = (headers: Record<string, string> = {}, status = 200) => new Response('{}', { status, headers });

beforeEach(() => {
  setSyncConfig(cfg);
  setNear(undefined);
  forgetVia();
});
afterEach(() => {
  vi.unstubAllGlobals();
  setSyncConfig(null);
});

describe('v1.89 — where a call goes (the server audit 17/12)', () => {
  it('on the server’s own computer every call goes straight to it; anywhere else, and a new address tried — as it is', () => {
    expect(serverBase(cfg)).toBe(cfg.url);
    setNear({ token: 't1', ok: true, at: Date.now(), again: 0 });
    expect(serverBase(cfg)).toBe(NEAR);
    // findServer tries a new address with the same key: that address, not this computer
    expect(serverBase({ url: 'https://new.trycloudflare.com', token: 't1' })).toBe('https://new.trycloudflare.com');
    // another key (a device paired again): not this computer's answer
    expect(serverBase({ url: cfg.url, token: 'other' })).toBe(cfg.url);
  });

  it('the one address only after the server said it takes it; at its own address before and from an older server', async () => {
    const asked: { url: string; path?: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push({ url, path: (init.headers as Record<string, string>)['X-Path'] });
      return ok({ 'X-Via-Ok': '1' });
    });
    await serverFetch(cfg, '/api/sync/poll?after=1&boot=b', { headers: { Authorization: 'Bearer t1' } });
    await serverFetch(cfg, '/api/sync/poll?after=2&boot=b', { headers: { Authorization: 'Bearer t1' } });
    await serverFetch(cfg, '/api/wa/messages?chat=x%40c.us&limit=40', { headers: { Authorization: 'Bearer t1' } });
    expect(asked).toEqual([
      { url: `${cfg.url}/api/sync/poll?after=1&boot=b`, path: undefined },
      { url: `${cfg.url}/api/via`, path: '/api/sync/poll?after=2&boot=b' },
      { url: `${cfg.url}/api/via`, path: '/api/wa/messages?chat=x%40c.us&limit=40' },
    ]);
  });

  it('a server that stopped taking it (an older one put back) is asked at its own address again, the same call once more', async () => {
    let old = false;
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      if (old) return url.endsWith('/api/via') ? ok({}, 404) : ok();
      return ok({ 'X-Via-Ok': '1' });
    });
    await serverFetch(cfg, '/api/status');
    old = true;
    const res = await serverFetch(cfg, '/api/sync/pull?since=5');
    expect(res.status).toBe(200);
    expect(asked.slice(1)).toEqual([`${cfg.url}/api/via`, `${cfg.url}/api/sync/pull?since=5`]);
    expect(addressed(cfg.url, '/api/status', {}).via).toBe(false);
  });

  it('this computer’s server not answering is let go for the tunnel, and said so', async () => {
    setNear({ token: 't1', ok: true, at: Date.now(), again: 0 });
    const told = vi.fn();
    onNearLost(told);
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(serverFetch(cfg, '/api/wa/chats?limit=1000')).rejects.toThrow();
    expect(told).toHaveBeenCalledTimes(1);
    expect(nearNow()?.ok).toBe(false);
    expect(serverBase(cfg)).toBe(cfg.url);
    // lost once: not said twice
    nearLost();
    expect(told).toHaveBeenCalledTimes(1);
    onNearLost(() => undefined);
  });

  it('a call stopped on purpose does not let this computer’s server go', async () => {
    setNear({ token: 't1', ok: true, at: Date.now(), again: 0 });
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('stopped', 'AbortError');
    });
    await expect(serverFetch(cfg, '/api/sync/events')).rejects.toThrow();
    expect(serverBase(cfg)).toBe(NEAR);
  });
});
