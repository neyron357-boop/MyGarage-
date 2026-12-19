import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addItem, updateItem } from './estimate';
import { removeLines } from './flow';
import { checkIn } from './orders';
import { fillPriceBook, loadPriceBook, priceHintsFor, purchasesFor } from './priceBook';
import { ensureSeed } from './seed';

/* The price book (v0.91.7): every supplier's price kept with its car — made-up jobs and suppliers only. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  globalThis.localStorage?.removeItem('mygarage.priceBook.filled');
});

const job = (model = 'Camry') =>
  checkIn({ plate: { emirate: 'DXB', code: 'A', number: String(10000 + Math.floor(Math.random() * 80000)) }, make: 'Toyota', model, name: 'Sam', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true, vin: 'JTNB11HK103456789' } as never);

describe('the price book', () => {
  it('a line’s offers go into it with the car; said again the same — once; the line gone — the prices stay; the next job’s line sees them', async () => {
    const o = await job();
    const sup = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', createdAt: new Date().toISOString() } as never)) as string;
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', qty: 1, unitPriceFils: 0 });
    const offers = [
      { id: 'wa:m1:0:0', kind: 'oem' as const, costFils: 18000, supplierId: sup, msg: 'M1' },
      { id: 'wa:m1:0:1', kind: 'aftermarket' as const, costFils: 9500, supplierId: sup, msg: 'M1', brand: 'TRW' },
    ];
    await updateItem(pads.id, { offers });
    let book = await db.priceBook.toArray();
    expect(book.map((p) => [p.part, p.costFils, p.kind, p.make, p.model, p.vin, p.via])).toEqual([
      ['FRONT BRAKE PADS', 18000, 'oem', 'Toyota', 'Camry', 'JTNB11HK103456789', 'wa'],
      ['FRONT BRAKE PADS', 9500, 'aftermarket', 'Toyota', 'Camry', 'JTNB11HK103456789', 'wa'],
    ]);
    const at = book[0].updatedAt;
    await updateItem(pads.id, { offers, qty: 1 });
    expect((await db.priceBook.get('wa:m1:0:0'))!.updatedAt).toBe(at);
    await removeLines([pads.id]);
    expect(await db.priceBook.count()).toBe(2);
    const view = await loadPriceBook();
    expect(view.groups.map((g) => [g.part, g.best?.costFils])).toEqual([['FRONT BRAKE PADS', 9500]]);
    // Another Camry's pads: the prices said before, at once.
    const o2 = await job();
    const pads2 = await addItem(o2.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 0 });
    const h = await priceHintsFor(pads2.id);
    expect(h.hints.map((x) => [x.point.costFils, x.near])).toEqual([
      [18000, 3],
      [9500, 3],
    ]);
    expect(h.suppliers.get(sup)?.name).toBe('Noor Parts');
  });

  it('the offers on the lines before the book — put in it once', async () => {
    const o = await job();
    const sup = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', createdAt: new Date().toISOString() } as never)) as string;
    const f = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', qty: 1, unitPriceFils: 0 });
    await db.items.update(f.id, { offers: [{ id: 'old1', kind: 'oem', costFils: 2500, supplierId: sup }] });
    expect(await db.priceBook.count()).toBe(0);
    expect(await fillPriceBook()).toBe(1);
    expect(await fillPriceBook()).toBe(0);
    expect((await db.priceBook.get('old1'))!.via).toBe('hand');
  });
});

describe('v1.98 (note #87): the history of purchases of a line', () => {
  it('the other jobs’ bought lines and the suppliers’ paper invoices — this car first; a word in a chat is no purchase', async () => {
    const sup = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', createdAt: new Date().toISOString() } as never)) as string;
    const other = (await db.suppliers.add({ id: uid(), name: 'Gulf Auto', phone: '+971501112233', createdAt: new Date().toISOString() } as never)) as string;
    // bought before for a Camry, on a job
    const before = await job();
    const old = await addItem(before.id, { kind: 'part', block: 'A', titleEn: 'Radiator', qty: 1, unitPriceFils: 0 });
    await updateItem(old.id, { supplierId: sup, costPriceFils: 42000, procurementStatus: 'received', detail: 'GENUINE' });
    // a supplier only said a price in its chat (the offer on a line not bought) — no purchase
    const said = await addItem(before.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', qty: 1, unitPriceFils: 0 });
    await updateItem(said.id, { supplierId: other, costPriceFils: 3000 });
    // a supplier's paper invoice: the same part for a Corolla (the make only)
    const paperId = uid();
    await db.papers.add({ id: paperId, mediaId: 'm-paper', state: 'done', supplierId: other, invoiceNo: 'INV-77', date: '2026-09-10', createdAt: new Date().toISOString() } as never);
    await db.priceBook.add({ id: `paper:${paperId}:0`, part: 'RADIATOR', make: 'Toyota', model: 'Corolla', supplierId: other, costFils: 39000, kind: 'aftermarket', via: 'paper', at: '2026-09-10T08:00:00.000Z', orderId: '', itemId: '', paper: paperId, invoiceNo: 'INV-77', updatedAt: new Date().toISOString() } as never);

    const now = await job();
    const line = await addItem(now.id, { kind: 'part', block: 'A', titleEn: 'Radiator', qty: 1, unitPriceFils: 0 });
    const { list, suppliers } = await purchasesFor(line.id);
    expect(list.map((p) => [p.hint.point.supplierId, p.hint.point.costFils, p.hint.point.kind, p.hint.near, p.job?.number === before.number, p.paper?.no])).toEqual([
      [sup, 42000, 'oem', 3, true, undefined],
      [other, 39000, 'aftermarket', 1, false, 'INV-77'],
    ]);
    expect(list[1].paper).toMatchObject({ id: paperId, mediaId: 'm-paper' });
    expect(suppliers.get(sup)?.name).toBe('Noor Parts');
    // the line’s own job’s purchases are not its history
    const same = await addItem(before.id, { kind: 'part', block: 'A', titleEn: 'Radiator', qty: 1, unitPriceFils: 0 });
    expect((await purchasesFor(same.id)).list.map((p) => p.hint.point.costFils)).toEqual([39000]);
  });
});
