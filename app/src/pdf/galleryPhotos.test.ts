import { afterEach, describe, expect, it, vi } from 'vitest';

/* v1.135: where a gallery's photos come from — this device first, the server not waited for for ever. No browser here: the codec is played. */

const media = vi.hoisted(() => ({ here: {} as Record<string, { blob?: Blob; card?: Blob }>, asked: [] as string[], server: (_id: string): Promise<Blob | undefined> => Promise.resolve(undefined) }));
vi.mock('../services/media', () => ({
  mediaHere: async (id: string) => media.here[id] ?? {},
  mediaBlob: (id: string) => (media.asked.push(`photo ${id}`), media.server(id)),
  cardBlob: (id: string) => (media.asked.push(`card ${id}`), media.server(id)),
  compressImage: async (f: Blob) => {
    if (f.type === 'bad') throw new Error('not a picture');
    return { blob: f, thumb: f };
  },
  blobToDataUrl: async (f: Blob) => `data:${await f.text()}`,
}));
const { photosOf } = await import('./gallery');

const file = (words: string, type = 'image/jpeg') => new Blob([words], { type });
vi.stubGlobal('createImageBitmap', async () => ({ width: 3, height: 4, close: () => undefined }));

afterEach(() => {
  vi.useRealTimers();
  media.here = {};
  media.asked = [];
  media.server = () => Promise.resolve(undefined);
});

describe('a gallery’s photos', () => {
  it('those here ask the server nothing; a file of many is content with the cards', async () => {
    const ids = Array.from({ length: 41 }, (_, i) => `m${i}`);
    for (const id of ids) media.here[id] = { card: file('card') };
    media.here.m0 = { blob: file('own') };
    const got = await photosOf(ids);
    expect(got.get('m0')).toEqual({ src: 'data:own', ratio: 0.75 });
    expect(got.get('m40')?.src).toBe('data:card');
    expect(media.asked).toEqual([]);
  });

  it('a broken file — its card; none anywhere — an empty place', async () => {
    media.here = { a: { blob: file('x', 'bad'), card: file('card') } };
    const got = await photosOf(['a', 'b']);
    expect(got.get('a')?.src).toBe('data:card');
    expect(got.get('b')).toEqual({ ratio: 4 / 3 });
  });

  it('a connection that hangs is waited for once, not for every photo', async () => {
    vi.useFakeTimers();
    media.server = () => new Promise(() => undefined);
    const ids = Array.from({ length: 30 }, (_, i) => `m${i}`);
    for (const id of ids.slice(0, 20)) media.here[id] = { card: file('card') };
    let got: Awaited<ReturnType<typeof photosOf>> | undefined;
    void photosOf(ids).then((x) => (got = x));
    await vi.advanceTimersByTimeAsync(45_000);
    expect(got && [...got.values()].filter((p) => p.src).length).toBe(20);
    expect(media.asked.length).toBeLessThanOrEqual(6);
  });
});
