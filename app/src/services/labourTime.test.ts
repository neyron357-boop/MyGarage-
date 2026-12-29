import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { setAiTransport } from './ai';
import { addItem, ensureLabourLine } from './estimate';
import { aiLabourTime } from './labourTime';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.130, the owner's note №152: how long the work takes, said by the garage's AI on the labour charge. */

let asked: { path: string; body: { car: string; parts: string[] } }[] = [];
let reply: () => unknown = () => ({ min: 100, max: 160, sure: 0.9 });
beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  asked = [];
  reply = () => ({ min: 100, max: 160, sure: 0.9 });
  setAiTransport(async (path, body) => (asked.push({ path, body: body as never }), reply()));
});
afterEach(() => setAiTransport(undefined));

const plain = (i: object) => ({ ...i, _t: 0, labourTime: undefined });
async function job(number = '10101') {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'V', number }, make: 'Honda', model: 'Civic', year: 2013, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS' });
  await ensureLabourLine(o.id);
  const charge = (await db.items.where('orderId').equals(o.id).toArray()).find((i) => i.kind === 'labor' && !i.follow)!;
  return { o, charge };
}

describe('the time of the labour', () => {
  it('asked once for the same work, kept on the charge; its price and name untouched', async () => {
    const { o, charge } = await job();
    expect(await aiLabourTime(o.id, charge.id)).toBe('put');
    const now = (await db.items.get(charge.id))!;
    expect(now.labourTime).toMatchObject({ lo: 90, hi: 150 });
    expect(plain(now)).toEqual(plain(charge));
    expect(await aiLabourTime(o.id, charge.id)).toBe('none');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ path: 'labour-time', body: { car: '2013 Honda Civic', parts: ['FRONT BRAKE PADS'] } });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR' });
    expect(await aiLabourTime(o.id, charge.id)).toBe('put');
    expect(asked).toHaveLength(2);
  });

  it('the work changed while it was asked — the answer is dropped', async () => {
    const { o, charge } = await job();
    reply = () => addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR' }).then(() => ({ min: 100, max: 160, sure: 0.9 }));
    expect(await aiLabourTime(o.id, charge.id)).toBe('none');
    expect((await db.items.get(charge.id))?.labourTime).toBeUndefined();
  });

  it('not sure — nothing to show and not asked again; the AI away — not asked at once', async () => {
    const { o, charge } = await job();
    reply = () => ({ min: 100, max: 160, sure: 0.2 });
    expect(await aiLabourTime(o.id, charge.id)).toBe('none');
    expect((await db.items.get(charge.id))?.labourTime?.hi).toBe(0);
    await aiLabourTime(o.id, charge.id);
    expect(asked).toHaveLength(1);
    const other = await job('10102');
    reply = () => Promise.reject(new Error('404'));
    expect(await aiLabourTime(other.o.id, other.charge.id)).toBe('later');
    expect(await aiLabourTime(other.o.id, other.charge.id)).toBe('later');
    expect(asked).toHaveLength(2);
    expect((await db.items.get(other.charge.id))?.labourTime).toBeUndefined();
  });

  it('no question for a car gone, a job cancelled, work done, or no server', async () => {
    const { o, charge } = await job();
    for (const stage of ['delivered', 'closed', 'cancelled'] as const) {
      await db.orders.update(o.id, { stage });
      expect(await aiLabourTime(o.id, charge.id)).toBe('none');
    }
    await db.orders.update(o.id, { stage: 'in_progress' });
    await db.items.update(charge.id, { done: true });
    expect(await aiLabourTime(o.id, charge.id)).toBe('none');
    setAiTransport(undefined);
    expect(asked).toHaveLength(0);
  });
});
