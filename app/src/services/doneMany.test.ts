import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addItem, setDoneMany } from './estimate';
import { quickInvoice } from './money';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.61.1 — the owner's shift recording of 09/12: «Выписать инвойс» of a job of 16 lines wrote each line on its own (received,
 * then done), one write after another, ~0.1 s each on the iPhone: the invoice took 4 s. Now one write marks them all — the
 * lines and the journal the same as before.
 */
const plate = () => ({ emirate: 'DXB' as const, code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('«Готово» marks the lines done in one write', () => {
  it('every line done, a bought part received and installed, the customer’s own part only done; the journal as before', async () => {
    const o = await checkIn({ plate: plate(), make: 'Toyota', model: 'Camry', name: 'Ali', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    const parts = [];
    for (let n = 0; n < 6; n++) parts.push(await addItem(o.id, { kind: 'part', block: 'A', titleEn: `BRAKE PAD ${n}`, qty: 1, unitPriceFils: 10000 + n * 100 }));
    const own = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', qty: 1, unitPriceFils: 30000, customerSupplied: true });
    const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', qty: 1, unitPriceFils: 20000 });
    await quickInvoice(o.id);
    const b = (await loadOrderBundle(o.id))!;
    const by = new Map(b.items.map((i) => [i.id, i]));
    for (const p of parts) expect([by.get(p.id)!.done, by.get(p.id)!.procurementStatus, !!by.get(p.id)!.receivedAt]).toEqual([true, 'installed', true]);
    expect([by.get(own.id)!.done, by.get(own.id)!.receivedAt]).toEqual([true, undefined]);
    expect(by.get(work.id)!.done).toBe(true);
    const done = b.events.filter((e) => e.type === 'done').length;
    const received = b.events.filter((e) => e.type === 'procurement').length;
    expect([done, received]).toEqual([8, 6]);
    expect(b.order.stage).toBe('ready');
  });

  it('a line not agreed — nothing is written; those done already are left as they were', async () => {
    const o = await checkIn({ plate: plate(), make: 'Nissan', model: 'Sunny', name: 'Sara', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    const a = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE', qty: 1, unitPriceFils: 10000 });
    await db.items.update(a.id, { approvalState: 'approved' });
    const b = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WASH', qty: 1, unitPriceFils: 2000 });
    await expect(setDoneMany([a.id, b.id])).rejects.toThrow('err.notApproved');
    expect((await db.items.get(a.id))!.done).toBeFalsy();
    await db.items.update(b.id, { approvalState: 'approved', done: true, doneAt: '2026-01-01T08:00:00.000Z' });
    await setDoneMany([a.id, b.id]);
    expect([(await db.items.get(a.id))!.done, (await db.items.get(b.id))!.doneAt]).toEqual([true, '2026-01-01T08:00:00.000Z']);
  });
});
