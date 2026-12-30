import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putFile } from './api';
import { SyncError } from './error';
import { PART_FIRST, PART_LEAST, PART_MOST, partLost, partSize, partWent, resetPartSize, sendParts } from './parts';

const cfg = { url: 'https://garage.test', token: 't', deviceId: 'd', name: 'phone' } as unknown as Parameters<typeof putFile>[0];
const file = (size: number) => new Blob([new Uint8Array(size)], { type: 'video/mp4' });
const MB = 1024 * 1024;

beforeEach(() => resetPartSize());
afterEach(() => vi.unstubAllGlobals());

/** The server's side of a file in parts; `exact` — one of v1.141.1. */
function server(size: number, opts: { exact?: boolean; lose?: (at: number, n: number) => 'all' | 'half' | undefined } = {}) {
  const s = { have: 0, asked: [] as number[], got: 0 };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const at = Number(new URL(url).searchParams.get('at'));
    const n = (init.body as Blob).size;
    s.asked.push(at);
    if (at === 0 && !(opts.exact && n === 0)) s.have = 0;
    if (at !== s.have) return new Response(JSON.stringify({ ok: false, have: s.have, exact: opts.exact }), { status: 409 });
    const lost = opts.lose?.(at, n);
    if (lost) {
      if (lost === 'half') s.have += Math.floor(n / 2);
      throw new TypeError('network');
    }
    s.have += n;
    s.got += n;
    return new Response(JSON.stringify(s.have < size ? { ok: true, partial: true, have: s.have, exact: opts.exact } : { ok: true, size }), { status: 200 });
  });
  return s;
}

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

  it('a big one goes in parts, bigger while the line is quick, never over 16 MB', async () => {
    const s = server(60 * MB);
    await putFile(cfg, 'v0', 'blob', file(60 * MB));
    expect(s.have).toBe(60 * MB);
    const steps = s.asked.slice(1).map((a, i) => a - s.asked[i]!);
    expect(steps.slice(0, 4)).toEqual([2 * MB, 4 * MB, 8 * MB, 16 * MB]);
    expect(Math.max(...steps)).toBe(PART_MOST);
  });

  it('v1.141.1: the line breaks in the middle — the next try goes on from what is there, not from nothing', async () => {
    let broken = true;
    const s = server(6 * MB, { exact: true, lose: (at) => (!broken || at < 2 * MB ? undefined : at === 2 * MB ? 'half' : 'all') });
    await expect(putFile(cfg, 'v1', 'blob', file(6 * MB))).rejects.toThrow();
    expect(s.have).toBeGreaterThan(2 * MB);
    broken = false;
    await putFile(cfg, 'v1', 'blob', file(6 * MB));
    expect(s.have).toBe(6 * MB);
    expect(s.asked.filter((a) => a === 0)).toHaveLength(1);
  });

  it('a server from before it may still write the end of a lost part: an end this device does not know of — the file anew', async () => {
    let once = true;
    const s = server(6 * MB, { lose: (at) => (once && at === 2 * MB ? ((once = false), 'half') : undefined) });
    await putFile(cfg, 'v2', 'blob', file(6 * MB));
    expect(s.have).toBe(6 * MB);
    expect(s.asked.filter((a) => a === 0)).toHaveLength(2);
  }, 10_000);

  it('a file refused is refused at once', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'file too large' }), { status: 413 }));
    await expect(putFile(cfg, 'v3', 'blob', file(3 * MB))).rejects.toMatchObject({ status: 413 });
  });
});

describe('sendParts', () => {
  const wait = async () => undefined;

  it('a line that takes only small parts: they get smaller and the file ends', async () => {
    let have = 0;
    const sizes: number[] = [];
    const end = await sendParts(
      file(3 * MB),
      async (part, at) => {
        expect(at).toBe(have);
        sizes.push(part.size);
        if (part.size > 600 * 1024) throw new SyncError(0, 'timeout');
        have += part.size;
        return { have };
      },
      { tries: 6, wait },
    );
    expect(end).toBeNull();
    expect(have).toBe(3 * MB);
    expect(sizes[0]).toBe(PART_FIRST);
  });

  it('no step forward — given up after the tries; a step forward gives them anew', async () => {
    let calls = 0;
    await expect(sendParts(file(MB), async () => (calls++, Promise.reject(new SyncError(0, 'offline'))), { tries: 3, wait })).rejects.toMatchObject({ status: 0 });
    expect(calls).toBe(4);
  });

  it('a server that moves it to and fro is not followed for ever', async () => {
    await expect(sendParts(file(MB), async () => ({ have: 5, moved: true }), { tries: 3, wait })).rejects.toThrow('too many parts');
  });

  it('the size: quick — twice, slow — half, lost — a quarter; a small file says nothing of a quick line', () => {
    partWent(1000, 100);
    expect(partSize()).toBe(PART_FIRST);
    partWent(PART_FIRST, 1000);
    expect(partSize()).toBe(2 * PART_FIRST);
    partWent(2 * PART_FIRST, 30_000);
    expect(partSize()).toBe(PART_FIRST);
    for (let i = 0; i < 9; i++) partLost(partSize());
    expect(partSize()).toBe(PART_LEAST);
  });
});
