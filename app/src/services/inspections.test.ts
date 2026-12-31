import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { partOfMark } from '../domain/carBody';
import { addDamageMark, getOrCreateInspection, putMarkBack, setMarkPart } from './inspections';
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
