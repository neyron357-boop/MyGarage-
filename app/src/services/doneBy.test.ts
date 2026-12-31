import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { boughtOutside, jobProfit } from '../domain/profit';
import type { Outsource } from '../domain/types';
import { addItem } from './estimate';
import { approveAll } from './flow';
import { checkIn, loadOrderBundle } from './orders';
import { payOutsource, putDoneBy, setOutsource } from './parts';
import { ensureSeed } from './seed';
import { addShelfProduct, countShelf, shelfForJob } from './shelf';

/* v1.154.1: «Мы сами» and «Отдать» — a contractor's price goes with him (domain/doneBy.ts). Made-up jobs only. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Toyota', model: 'Corolla', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
async function given(titleEn = 'WHEEL ALIGNMENT') {
  const o = await job();
  const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn, unitPriceFils: 12000 });
  await db.items.update(line.id, { outsource: { state: 'todo', supplierId: 'c1' }, costPriceFils: 9000, purchaseVatFils: 0, costBy: { offer: 'x', fils: 9000 } });
  const now = async () => ({ ...(await db.items.get(line.id))!, _t: undefined });
  const outside = async () => {
    const b = (await loadOrderBundle(o.id))!;
    return jobProfit({ order: b.order, items: b.items, invoices: b.invoices, expenses: [] }).outside;
  };
  return { o, id: line.id, now, outside, was: await now() };
}

describe('who does a line of work', () => {
  it('ours: no contractor’s cost in the job’s money, said in its history; «Отменить» — all of it back', async () => {
    const g = await given();
    expect(await g.outside()).toBe(9000);
    const was = await setOutsource(g.id, undefined);
    expect(boughtOutside(await g.now())).toBe(false);
    expect(await g.outside()).toBe(0);
    const said = (await db.events.where('orderId').equals(g.o.id).toArray()).filter((e) => e.type === 'line_changed');
    expect(said.at(-1)?.payload).toMatchObject({ itemId: g.id, cost: [9000, undefined] });
    await putDoneBy(g.id, was);
    expect(await g.now()).toEqual(g.was);
    expect(await g.outside()).toBe(9000);
  });

  it('an oil change taken back is made with the garage’s own oil again', async () => {
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE' });
    await countShelf(oil.id, 20);
    const g = await given('ENGINE OIL CHANGE');
    expect((await shelfForJob(g.o.id))?.plan ?? []).toEqual([]);
    await setOutsource(g.id, undefined);
    expect((await shelfForJob(g.o.id))?.plan.map((u) => u.role)).toContain('engineOil');
  });

  it('to another contractor — without the first one’s price; «Отменить» — his, with it', async () => {
    const g = await given();
    const was = await setOutsource(g.id, { state: 'todo', supplierId: 'c2' });
    expect([(await g.now()).outsource?.supplierId, (await g.now()).costPriceFils]).toEqual(['c2', undefined]);
    await putDoneBy(g.id, was);
    expect(await g.now()).toEqual(g.was);
  });

  it('sent and back with the same one — his price stays', async () => {
    const g = await given();
    for (const state of ['out', 'back'] as const) await setOutsource(g.id, { ...(await g.now()).outsource!, state });
    expect((await g.now()).costPriceFils).toBe(9000);
  });

  it('paid already — not taken back, and «Отменить» of an earlier step does not unpay it', async () => {
    const g = await given();
    await approveAll(g.o.id);
    const was = await setOutsource(g.id, { ...(await g.now()).outsource, state: 'back' } as Outsource);
    await payOutsource(g.id, 'cash');
    const paid = await g.now();
    await setOutsource(g.id, undefined);
    await putDoneBy(g.id, was);
    expect(await g.now()).toEqual(paid);
  });
});
