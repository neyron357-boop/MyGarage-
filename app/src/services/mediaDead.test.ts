import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { cachedMediaUrl, cardUrl, forgetMediaUrl, mediaBlob, mediaUrl } from './media';
import { soundUrl } from '../ui/pictureLoad';

/*
 * v1.126 (№147): Safari drops a stored picture's file when its row is written again — an address made from it shows a broken picture.
 * Here the dead address is played: a stored blob that cannot be read, an address that does not load.
 */
const jpeg = (s: string) => new Blob([s], { type: 'image/jpeg' });
const made: Blob[] = [];

beforeEach(() => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  made.length = 0;
  const make = URL.createObjectURL;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (made.push(b as Blob), make.call(URL, b)));
});
afterEach(() => vi.restoreAllMocks());

describe('a photo’s address that died (v1.126)', () => {
  it('is forgotten and made anew from the photo', async () => {
    await db.mediaBlobs.put({ id: 'm1', blob: jpeg('full'), thumb: jpeg('small'), card: jpeg('card'), up: 1 });
    const first = (await mediaUrl('m1', true))!;
    expect(cachedMediaUrl('m1', true)).toBe(first);
    expect(forgetMediaUrl(first)).toBe(true);
    expect(cachedMediaUrl('m1', true)).toBeUndefined();
    const again = (await mediaUrl('m1', true))!;
    expect(again).not.toBe(first);
    expect(await (await fetch(again)).text()).toBe('small');
  });

  it('a photo just taken: its address is of a copy in memory — the row may be written again', async () => {
    const card = jpeg('card');
    await db.mediaBlobs.put({ id: 'm2', blob: jpeg('full'), card, up: 0 });
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
    await cardUrl('m2');
    expect(read).toHaveBeenCalled();
    expect(await made[0].text()).toBe('card');
    // sent and settled: no copy — its address is the stored picture's
    await db.mediaBlobs.put({ id: 'm3', blob: jpeg('full'), card, up: 1 });
    read.mockClear();
    await cardUrl('m3');
    expect(read).not.toHaveBeenCalled();
  });

  it('its row written again while it was being read: read from the new one', async () => {
    await db.mediaBlobs.put({ id: 'm4', blob: jpeg('full'), thumb: jpeg('small'), up: 0 });
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValueOnce(new DOMException('gone', 'NotReadableError'));
    expect(await mediaUrl('m4', true)).toBeTruthy();
    expect(await made[0].text()).toBe('small');
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValueOnce(new DOMException('gone', 'NotReadableError'));
    expect(await (await mediaBlob('m4'))!.text()).toBe('full');
  });

  it('a server’s address is not one of ours', () => {
    expect(forgetMediaUrl('https://example.test/x')).toBe(false);
  });

  it('soundUrl: a dead one asked for again; never a broken one given', async () => {
    const urls = ['blob:dead', 'blob:alive'];
    expect(await soundUrl(async () => urls.shift(), async (u) => u !== 'blob:dead')).toBe('blob:alive');
    let n = 0;
    expect(await soundUrl(async () => `blob:${++n}`, async () => false)).toBeUndefined();
    expect(n).toBe(3);
    // out of reach: not asked again and again
    n = 0;
    expect(await soundUrl(async () => (n++, 'https://example.test/x'), async () => false)).toBeUndefined();
    expect(n).toBe(1);
  });
});
