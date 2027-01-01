import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { carOwned, coverIndex, coverOf, coverSeen, dropLeftUnder, isUnder, visitCovers, mulkiyaOf, removeCarPhoto, restoreCarPhoto, settleCarPhoto, settleCarPhotoLater, swapBack, swapCarPhoto, setCover, setMulkiya, setVinPhoto, vinPhotoOf } from './cover';
import { addInspectionPhoto, getOrCreateInspection } from './inspections';
import { loadGallery } from './jobGallery';
import { addMedia } from './media';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

const photo = (n: number) => new Blob([new Uint8Array([0xff, 0xd8, n])], { type: 'image/jpeg' });
const job = (number: string, vehicleId?: string) =>
  checkIn({ vehicleId, plate: { emirate: 'DXB', code: 'A', number }, make: 'Nissan', model: 'Patrol', name: '', phone: '', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

describe("the car's main photo", () => {
  it('is the front three-quarter of the check-in until one is taken for the car', async () => {
    const o = await job('11111');
    expect(await coverOf(o.vehicleId)).toBeUndefined();
    const insp = await getOrCreateInspection(o.id, 'intake');
    const rear = await addInspectionPhoto(insp.id, 'rear', photo(1));
    expect(await coverOf(o.vehicleId)).toBe(rear.id);
    const front = await addInspectionPhoto(insp.id, 'front_left', photo(2));
    await addInspectionPhoto(insp.id, 'dashboard', photo(3));
    expect(await coverOf(o.vehicleId)).toBe(front.id);

    // Taken for the car: it wins, and a new one replaces it.
    const first = await setCover(o.vehicleId, photo(4), o.id);
    expect(await coverOf(o.vehicleId)).toBe(first.id);
    const second = await setCover(o.vehicleId, photo(5), o.id);
    expect(await coverOf(o.vehicleId)).toBe(second.id);
    expect(await db.media.get(first.id)).toBeUndefined();
    expect(await db.media.get(front.id)).toBeDefined();
  });

  it('comes from the latest visit, for many cars at once', async () => {
    const a = await job('22222');
    const b = await job('33333');
    const old = await addInspectionPhoto((await getOrCreateInspection(a.id, 'intake')).id, 'front', photo(1));
    expect(await coverIndex([a.vehicleId, b.vehicleId])).toEqual(new Map([[a.vehicleId, old.id]]));
    // The same car again later: the new visit's photo.
    await db.orders.update(a.id, { stage: 'closed' });
    const again = await job('22222', a.vehicleId);
    expect(again.vehicleId).toBe(a.vehicleId);
    await db.orders.update(again.id, { createdAt: new Date(Date.now() + 60_000).toISOString() });
    const fresh = await addInspectionPhoto((await getOrCreateInspection(again.id, 'intake')).id, 'rear', photo(2));
    expect((await coverIndex([a.vehicleId])).get(a.vehicleId)).toBe(fresh.id);
  });

  it('a regular with many visits: the latest visit that has photos, its best angle (v0.37: visits gone over the latest first)', async () => {
    const first = await job('55555');
    const car = first.vehicleId;
    const other = await job('66666');
    let at = Date.now() - 40 * 86_400_000;
    const visits = [first.id];
    await db.orders.update(first.id, { stage: 'closed', createdAt: new Date(at).toISOString() });
    for (let n = 0; n < 34; n++) {
      const v = await job('55555', car);
      at += 86_400_000;
      await db.orders.update(v.id, { stage: 'closed', createdAt: new Date(at).toISOString() });
      visits.push(v.id);
    }
    // Photos on the 4th visit (a rear, then a front three-quarter) and on the 2nd; none on the thirty after.
    const four = (await getOrCreateInspection(visits[3], 'intake')).id;
    await addInspectionPhoto(four, 'rear', photo(1));
    const best = await addInspectionPhoto(four, 'front_left', photo(2));
    await addInspectionPhoto((await getOrCreateInspection(visits[1], 'intake')).id, 'front_left', photo(3));
    const otherPhoto = await addInspectionPhoto((await getOrCreateInspection(other.id, 'intake')).id, 'front', photo(4));
    expect(await coverIndex([car, other.vehicleId])).toEqual(new Map([[other.vehicleId, otherPhoto.id], [car, best.id]]));
  });
});

describe("the car's photos, edited in their full-screen view", () => {
  it('takes a wrong one off and puts it back (Undo); a check-in act keeps its own', async () => {
    const o = await job('44444');
    const vin = await setVinPhoto(o.vehicleId, photo(1));
    expect(await carOwned([vin.id, undefined])).toEqual(new Set([vin.id]));
    const removed = await removeCarPhoto(vin.id);
    expect(await vinPhotoOf(o.vehicleId)).toBeUndefined();
    expect(await db.mediaBlobs.get(vin.id)).toBeUndefined();
    await restoreCarPhoto(removed);
    expect(await vinPhotoOf(o.vehicleId)).toBe(vin.id);
    expect((await db.mediaBlobs.get(vin.id))?.blob?.size).toBe(3);

    // The Mulkiya photographed in the check-in act: shown on the chip, not the car's own — it is not taken off.
    const act = await addInspectionPhoto((await getOrCreateInspection(o.id, 'intake')).id, 'mulkiya', photo(2));
    expect((await mulkiyaOf(o.vehicleId)).mulkiya).toBe(act.id);
    expect(await carOwned([act.id])).toEqual(new Set());
    await expect(removeCarPhoto(act.id)).rejects.toThrow();
    // A side taken for the car wins over the act's, and taken off, the act's shows again.
    const own = await setMulkiya(o.vehicleId, 'mulkiya', photo(3));
    expect((await mulkiyaOf(o.vehicleId)).mulkiya).toBe(own.id);
    await removeCarPhoto(own.id);
    expect((await mulkiyaOf(o.vehicleId)).mulkiya).toBe(act.id);
  });
});

describe('each visit keeps its own photo (v1.107: «фото меняется также на предыдущих заказах»)', () => {
  const HOUR = 3_600_000;
  const at = (h: number) => new Date(Date.now() + h * HOUR).toISOString();
  const shown = async (...orders: string[]) => {
    const list = (await db.orders.bulkGet(orders)).map((o) => o!);
    const map = await visitCovers(list);
    return orders.map((id) => map.get(id));
  };

  it('a photo taken when the car comes again does not change the job before', async () => {
    const first = await job('71111');
    const before = await setCover(first.vehicleId, photo(1), first.id);
    await db.orders.update(first.id, { stage: 'closed', createdAt: at(-72), arrivedAt: at(-72) });
    const again = await job('71111', first.vehicleId);
    // The new visit shows the car as it was until it is photographed.
    expect(await shown(first.id, again.id)).toEqual([before.id, before.id]);
    const now = await setCover(first.vehicleId, photo(2), again.id);
    expect(await shown(first.id, again.id)).toEqual([before.id, now.id]);
    expect(await coverOf(first.vehicleId)).toBe(now.id);
    // Taken again at this visit: only this visit's goes.
    const better = await setCover(first.vehicleId, photo(3), again.id);
    expect(await db.media.get(now.id)).toBeUndefined();
    expect(await shown(first.id, again.id)).toEqual([before.id, better.id]);
    // Taken off: the visit shows the car as it was before, the old job its own.
    await removeCarPhoto(better.id);
    expect(await shown(first.id, again.id)).toEqual([before.id, before.id]);
  });

  it('a photo kept before v1.107 is the visit it was taken at; one of an old job is changed on that job only', async () => {
    const first = await job('72222');
    await db.orders.update(first.id, { stage: 'closed', createdAt: at(-72), arrivedAt: at(-72) });
    const old = await setCover(first.vehicleId, photo(1), first.id);
    await db.media.update(old.id, { visit: undefined, createdAt: at(-71) });
    const again = await job('72222', first.vehicleId);
    const now = await setCover(first.vehicleId, photo(2), again.id);
    expect(await shown(first.id, again.id)).toEqual([old.id, now.id]);
    const redone = await setCover(first.vehicleId, photo(3), first.id);
    expect(await db.media.get(old.id)).toBeUndefined();
    expect(await shown(first.id, again.id)).toEqual([redone.id, now.id]);
    // The car by itself — its latest visit's photo, though the old job's was taken a moment ago.
    expect((await coverIndex([first.vehicleId])).get(first.vehicleId)).toBe(now.id);
  });

  it('a car first photographed at its second visit: the first job keeps that photo when the third brings another', async () => {
    const a = await job('73333');
    await db.orders.update(a.id, { stage: 'closed', createdAt: at(-96), arrivedAt: at(-96) });
    const b = await job('73333', a.vehicleId);
    const second = await setCover(a.vehicleId, photo(1), b.id);
    await db.orders.update(b.id, { stage: 'closed', createdAt: at(-48), arrivedAt: at(-48) });
    const c = await job('73333', a.vehicleId);
    const third = await setCover(a.vehicleId, photo(2), c.id);
    expect(await shown(a.id, b.id, c.id)).toEqual([second.id, second.id, third.id]);
  });
});

describe('taken again — the one before can be brought back (v1.155, №29: «Фото заменено · Вернуть»)', () => {
  const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  /** The car's second visit, its first one photographed. */
  const twoVisits = async (number: string) => {
    const first = await job(number);
    const old = await setCover(first.vehicleId, photo(1), first.id, { takenAt: at(-71) });
    await db.orders.update(first.id, { stage: 'closed', createdAt: at(-72), arrivedAt: at(-72) });
    return { first: (await db.orders.get(first.id))!, old, again: await job(number, first.vehicleId) };
  };

  it('the photo before is back as it was: its record, its date, its file', async () => {
    const o = await job('81111');
    const was = await setCover(o.vehicleId, photo(1), o.id, { takenAt: '2026-11-20T05:15:00.000Z' });
    const place = { vehicleId: o.vehicleId, slot: 'cover' as const, visit: o.id };
    const r = await swapCarPhoto(place, photo(2));
    expect(r.kept).toEqual([was.id]);
    expect(await coverOf(o.vehicleId, o)).toBe(r.media.id);
    expect(isUnder(was.id)).toBe(true);
    expect(await swapBack(place, r.kept)).toEqual([]);
    expect(await coverOf(o.vehicleId, o)).toBe(was.id);
    expect(await db.media.get(was.id)).toEqual(was);
    expect((await db.mediaBlobs.get(was.id))?.blob?.size).toBe(3);
    expect(await db.media.get(r.media.id)).toBeUndefined();
    expect(isUnder(was.id)).toBe(false);
  });

  it('taken twice: one step back at a time; kept — the ones under it go for good', async () => {
    const o = await job('82222');
    const was = await setCover(o.vehicleId, photo(1), o.id);
    const place = { vehicleId: o.vehicleId, slot: 'cover' as const, visit: o.id };
    const one = await swapCarPhoto(place, photo(2));
    const two = await swapCarPhoto(place, photo(3), one.kept);
    expect(two.kept).toEqual([was.id, one.media.id]);
    const left = await swapBack(place, two.kept);
    expect(await coverOf(o.vehicleId, o)).toBe(one.media.id);
    await settleCarPhoto(left);
    expect(await db.media.get(was.id)).toBeUndefined();
    expect(await coverOf(o.vehicleId, o)).toBe(one.media.id);
    await expect(swapBack(place, [was.id])).rejects.toThrow();
    expect(await coverOf(o.vehicleId, o)).toBe(one.media.id);
  });

  it('the one before added by a device whose clock runs ahead — the new one is shown all the same', async () => {
    const o = await job('83333');
    const was = await setVinPhoto(o.vehicleId, photo(1));
    await db.media.update(was.id, { createdAt: at(1) });
    const r = await swapCarPhoto({ vehicleId: o.vehicleId, slot: 'vin' }, photo(2));
    expect(await vinPhotoOf(o.vehicleId)).toBe(r.media.id);
    await swapBack({ vehicleId: o.vehicleId, slot: 'vin' }, r.kept);
    expect(await vinPhotoOf(o.vehicleId)).toBe(was.id);
  });

  it('a visit with no photo of its own: the new one replaces nothing, the old job keeps its photo', async () => {
    const { first, old, again } = await twoVisits('84444');
    const r = await swapCarPhoto({ vehicleId: first.vehicleId, slot: 'cover', visit: again.id }, photo(2));
    expect(r.kept).toEqual([]);
    expect(isUnder(old.id)).toBe(false);
    expect(await coverOf(first.vehicleId, first)).toBe(old.id);
    expect(await coverOf(first.vehicleId, again)).toBe(r.media.id);
  });

  it('another visit’s photo is said to be its, and is not taken off from here (it went from the old job too)', async () => {
    const { first, old, again } = await twoVisits('85555');
    expect(await coverSeen(again)).toEqual({ id: old.id, own: true, whose: { of: 'last' }, removable: false });
    await expect(removeCarPhoto(old.id, again)).rejects.toThrow();
    expect(await coverOf(first.vehicleId, first)).toBe(old.id);
    expect(await coverSeen(first)).toEqual({ id: old.id, own: true, whose: { of: 'this' }, removable: true });
    await removeCarPhoto(old.id, first);
    expect(await coverSeen(again)).toEqual({ id: undefined, own: false, removable: false });
  });

  it('a check-in act’s photo: its visit said, never taken off', async () => {
    const o = await job('86666');
    const act = await addInspectionPhoto((await getOrCreateInspection(o.id, 'intake')).id, 'front', photo(1));
    expect(await coverSeen(o)).toEqual({ id: act.id, own: false, whose: { of: 'this' }, removable: false });
  });

  it('left under by an app closed meanwhile — gone at a later opening, not at once (another window may still bring it back)', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
    try {
      const o = await job('87777');
      const was = await setCover(o.vehicleId, photo(1), o.id);
      // (as another window left it)
      mem.set('mygarage.photosUnder', JSON.stringify({ [was.id]: Date.now() }));
      const now = await setCover(o.vehicleId, photo(2), o.id, { instead: [] });
      await dropLeftUnder();
      expect(await db.media.get(was.id)).toBeDefined();
      await dropLeftUnder(Date.now() + 16 * 60_000);
      expect(await db.media.get(was.id)).toBeUndefined();
      expect(mem.has('mygarage.photosUnder')).toBe(false);
      expect(await coverOf(o.vehicleId, o)).toBe(now.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // v1.164.1: the new photo deleted before the one under it went — that one was shown again, and a minute later it was gone for good, without a word.
  describe('the new one deleted meanwhile — the one before, shown again, stays', () => {
    const settled = () => new Promise((r) => setTimeout(r, 120));
    it.each(['cover', 'vin', 'mulkiya', 'mulkiya_back'] as const)('%s', async (slot) => {
      const o = await job(`88${{ cover: 101, vin: 102, mulkiya: 103, mulkiya_back: 104 }[slot]}`);
      const place = { vehicleId: o.vehicleId, slot, visit: slot === 'cover' ? o.id : undefined };
      const shown = async () => (slot === 'cover' ? coverOf(o.vehicleId, o) : slot === 'vin' ? vinPhotoOf(o.vehicleId) : (await mulkiyaOf(o.vehicleId))[slot]);
      const first = (await swapCarPhoto(place, photo(1))).media;
      const second = await swapCarPhoto(place, photo(2));
      const third = await swapCarPhoto(place, photo(3), second.kept);
      const inGallery = async () => (await loadGallery((await loadOrderBundle(o.id))!, 'en')).map((x) => x.id);
      expect(await inGallery()).toEqual([third.media.id]);
      settleCarPhotoLater(third.kept, 10);
      await removeCarPhoto(third.media.id);
      expect(await shown()).toBe(second.media.id);
      expect(await inGallery()).toEqual([second.media.id]);
      await settled();
      expect(await shown()).toBe(second.media.id);
      expect((await db.mediaBlobs.get(second.media.id))?.blob?.size).toBe(3);
      expect(isUnder(second.media.id)).toBe(false);
      // (the one under it had still one over it: it goes as it did)
      expect(await db.media.get(first.id)).toBeUndefined();
    });

    it('the delete undone in time — covered again, it goes as it did', async () => {
      const o = await job('88201');
      const place = { vehicleId: o.vehicleId, slot: 'cover' as const, visit: o.id };
      const was = await setCover(o.vehicleId, photo(1), o.id);
      const r = await swapCarPhoto(place, photo(2));
      settleCarPhotoLater(r.kept, 10);
      const removed = await removeCarPhoto(r.media.id, o);
      await restoreCarPhoto(removed);
      await settled();
      expect(await coverOf(o.vehicleId, o)).toBe(r.media.id);
      expect(await db.media.get(was.id)).toBeUndefined();
    });

    it('…undone once the time has come: covered again, it goes at the second look', async () => {
      const o = await job('88202');
      const place = { vehicleId: o.vehicleId, slot: 'cover' as const, visit: o.id };
      const was = await setCover(o.vehicleId, photo(1), o.id);
      const r = await swapCarPhoto(place, photo(2));
      const removed = await removeCarPhoto(r.media.id, o);
      settleCarPhotoLater(r.kept, 60);
      await new Promise((ok) => setTimeout(ok, 80));
      expect(await coverOf(o.vehicleId, o)).toBe(was.id);
      await restoreCarPhoto(removed);
      await settled();
      expect(await coverOf(o.vehicleId, o)).toBe(r.media.id);
      expect(await db.media.get(was.id)).toBeUndefined();
    });

    it('the app closed meanwhile, the new one deleted later — not wiped at the next opening', async () => {
      const mem = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
      try {
        const o = await job('88203');
        const was = await setVinPhoto(o.vehicleId, photo(1));
        mem.set('mygarage.photosUnder', JSON.stringify({ [was.id]: Date.now() }));
        const r = await addMedia({ ownerType: 'vehicle', ownerId: o.vehicleId, slot: 'vin', file: photo(2), after: was.createdAt });
        await removeCarPhoto(r.id);
        expect(await vinPhotoOf(o.vehicleId)).toBe(was.id);
        await dropLeftUnder(Date.now() + 16 * 60_000);
        expect(await vinPhotoOf(o.vehicleId)).toBe(was.id);
        expect(mem.has('mygarage.photosUnder')).toBe(false);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
