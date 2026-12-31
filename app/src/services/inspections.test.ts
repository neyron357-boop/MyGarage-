import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { partOfMark } from '../domain/carBody';
import { addDamageMark, addMarkPhoto, getOrCreateInspection, markPhotos, putMarkBack, restoreMarkPhoto, setMarkPart, takeMarkPhoto } from './inspections';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.148 (№21, option 4): another part chosen by hand moves the point there — on the 3D car, the act and the PDF. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const act = async () => {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'T', number: '10111' }, make: 'Toyota', model: 'Camry', name: 'Part Test', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true });
  return getOrCreateInspection(o.id, 'intake');
};
const roof = { view: 'top' as const, x: 0.5, y: 0.55 };

describe('setMarkPart', () => {
  it('puts the point on the part it names; «Отменить» — back exactly', async () => {
    const m = await addDamageMark((await act()).id, { ...roof, type: 'dent', part: 'roof' });
    const was = await setMarkPart(m.id, 'bonnet', 'sedan');
    const now = (await db.damageMarks.get(m.id))!;
    expect(now.part).toBe('bonnet');
    expect(partOfMark('sedan', { view: now.view, x: now.x, y: now.y })).toBe('bonnet');
    expect(now.type).toBe('dent');
    await putMarkBack(m.id, was!);
    expect(await db.damageMarks.get(m.id)).toMatchObject({ ...roof, part: 'roof' });
  });
  it('a point already on that part (only its word was another’s) stays where the finger put it', async () => {
    const m = await addDamageMark((await act()).id, { ...roof, type: 'scratch', part: 'windscreen' });
    await setMarkPart(m.id, 'roof', 'sedan');
    expect(await db.damageMarks.get(m.id)).toMatchObject({ ...roof, part: 'roof' });
  });
  it('a signed act does not change', async () => {
    const insp = await act();
    const m = await addDamageMark(insp.id, { ...roof, type: 'dent', part: 'roof' });
    await db.inspections.update(insp.id, { locked: true });
    await expect(setMarkPart(m.id, 'bonnet', 'sedan')).rejects.toThrow('err.signedLocked');
    expect(await db.damageMarks.get(m.id)).toMatchObject({ ...roof, part: 'roof' });
  });
});

describe('v1.154.1: a point’s photos picked all at once', () => {
  const photo = (n: number) => new Blob([`photo ${n}`], { type: 'image/jpeg' });
  const four = async () => {
    const m = await addDamageMark((await act()).id, { ...roof, type: 'dent', part: 'roof' });
    await Promise.all([1, 2, 3, 4].map((n) => addMarkPhoto(m.id, photo(n))));
    return { m, photos: async () => markPhotos((await db.damageMarks.get(m.id))!) };
  };

  it('every one of them is on the point, none in the base without it', async () => {
    const { m, photos } = await four();
    expect(new Set(await photos()).size).toBe(4);
    expect((await db.media.where('ownerId').equals(m.inspectionId).toArray()).map((x) => x.id).sort()).toEqual([...(await photos())].sort());
  });

  it('one taken off while another comes; «Отменить» — back in its place', async () => {
    const { m, photos } = await four();
    const second = (await photos())[1];
    const [gone] = await Promise.all([takeMarkPhoto(m.id, second), addMarkPhoto(m.id, photo(5))]);
    expect(await photos()).toHaveLength(4);
    await restoreMarkPhoto(m.id, second, gone!.index);
    expect([(await photos()).length, (await photos())[1]]).toEqual([5, second]);
  });

  it('the point taken off meanwhile — its photo is not left behind', async () => {
    const m = await addDamageMark((await act()).id, { ...roof, type: 'dent', part: 'roof' });
    const adding = addMarkPhoto(m.id, photo(1));
    await db.damageMarks.delete(m.id);
    await adding.catch(() => undefined);
    expect(await db.media.where('ownerId').equals(m.inspectionId).count()).toBe(0);
  });
});
