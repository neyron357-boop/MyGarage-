import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILE_PART, putFile, WHOLE_FILE_MAX } from './api';

const cfg = { url: 'https://garage.test', token: 't', deviceId: 'd', name: 'phone' } as unknown as Parameters<typeof putFile>[0];

afterEach(() => vi.unstubAllGlobals());

describe('putFile (v1.19: a video up to 200 MB through a tunnel that takes no request over 100 MB)', () => {
  it('a small file goes whole, as before', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ ok: true, size: 3 }), { status: 200 });
    });
    await putFile(cfg, 'm1', 'blob', new Blob([new Uint8Array(3)], { type: 'image/jpeg' }));
    expect(calls).toEqual(['https://garage.test/api/media/m1/blob']);
  });

  it('a big one goes in parts of 16 MB, a part lost on the way fails the send, the next one ends whole', async () => {
    const size = WHOLE_FILE_MAX + FILE_PART + 5;
    let have = 0;
    let lostOnce = false;
    const asked: number[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const at = Number(new URL(url).searchParams.get('at'));
      asked.push(at);
      if (at !== have) return new Response(JSON.stringify({ ok: false, have }), { status: 409 });
      const n = (init.body as Blob).size;
      // the second part is lost on the way once: the server never got it
      if (at === FILE_PART && !lostOnce) {
        lostOnce = true;
        throw new TypeError('network');
      }
      have += n;
      return new Response(JSON.stringify(have < size ? { ok: true, partial: true, have } : { ok: true, size }), { status: 200 });
    });
    await expect(putFile(cfg, 'v1', 'blob', new Blob([new Uint8Array(size)], { type: 'video/mp4' }))).rejects.toThrow();
    // the next try starts again from the beginning and ends whole
    have = 0;
    await putFile(cfg, 'v1', 'blob', new Blob([new Uint8Array(size)], { type: 'video/mp4' }));
    expect(have).toBe(size);
    expect(asked.filter((a) => a === 0)).toHaveLength(2);
  });

  it('a server holding part of the file is gone on from: no part is sent twice after a 409', async () => {
    const size = 3 * FILE_PART + 1;
    let have = 2 * FILE_PART;
    const asked: number[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const at = Number(new URL(url).searchParams.get('at'));
      asked.push(at);
      if (at === 0) have = 0;
      if (at !== have) return new Response(JSON.stringify({ ok: false, have }), { status: 409 });
      have += (init.body as Blob).size;
      return new Response(JSON.stringify(have < size ? { ok: true, partial: true, have } : { ok: true, size }), { status: 200 });
    });
    await putFile(cfg, 'v2', 'blob', new Blob([new Uint8Array(size)], { type: 'video/mp4' }));
    expect(have).toBe(size);
    expect(asked).toEqual([0, FILE_PART, 2 * FILE_PART, 3 * FILE_PART]);
  });
});
