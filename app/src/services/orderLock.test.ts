import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { buildHistory } from '../domain/jobHistory';
import { setDiscount } from './discount';
import { addItem } from './estimate';
import { reorderLines, repriceLine, setLineQty } from './flow';
import { checkIn, loadOrderBundle } from './orders';
import { lockOrder, unlockOrder } from './orderLock';
import { ensureSeed } from './seed';

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'L', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Corolla', name: 'Lock Test', phone: '050 333 4455', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('v1.93: the job’s lock', () => {
  it('locked — the prices, the quantity, the order of lines, the discount are refused by hand; unlocked — they change again', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 30000 });
    const b = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: 10000 });
    await lockOrder(o.id);
    expect((await db.orders.get(o.id))!.locked?.at).toBeTruthy();
    await expect(setLineQty(a.id, 2)).rejects.toMatchObject({ code: 'lock.on' });
    await expect(reorderLines(o.id, [b.id, a.id])).rejects.toMatchObject({ code: 'lock.on' });
    await expect(setDiscount(o.id, { pctBp: 1000 })).rejects.toMatchObject({ code: 'lock.on' });
    await expect(repriceLine(a.id, 40000)).rejects.toBeTruthy();
    expect((await db.items.get(a.id))!.qty).toBe(1);

    await unlockOrder(o.id);
    expect((await db.orders.get(o.id))!.locked).toBeUndefined();
    await setLineQty(a.id, 2);
    expect((await db.items.get(a.id))!.qty).toBe(2);

    // Both said in the job's history.
    const bundle = (await loadOrderBundle(o.id))!;
    const said = buildHistory(bundle).map((e) => e.what);
    expect(said).toContain('locked');
    expect(said).toContain('unlocked');
  });
});
