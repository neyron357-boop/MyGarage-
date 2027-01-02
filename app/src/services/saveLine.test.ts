import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addItem, sendVersion } from './estimate';
import { approveAll, saveLine, statusOf } from './flow';
import { settleDetails } from './autoDetail';
import { saveLineUndo } from './saveLine';
import { withUndo } from './jobUndo';
import { quickInvoice } from './money';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';
import { shopOrders } from './supplierRank';

/* v1.166 (№8): a line the customer was told of stays in its quote until what he was told is another thing. Everything here is made up. */
const job = () => checkIn({ plate: { emirate: 'DXB', code: 'T', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Mitsubishi', model: 'Lancer', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
const told = async () => {
  const o = await job();
  const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNT', titleRu: 'ОПОРА', unitPriceFils: 9500, costPriceFils: 7000, lineOff: { pctBp: 1000 } } as never);
  const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 20000 });
  await sendVersion(o.id, { via: 'whatsapp' } as never);
  return { o, part: (await db.items.get(part.id))!, work };
};
const line = async (id: string) => (await db.items.get(id))!;
const events = async (orderId: string) => (await db.events.where('orderId').equals(orderId).toArray()).map((e) => e.type as string);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('a line’s card saved', () => {
  it('waiting for the customer: our own — the cost, the shop, the number — and it waits as it did', async () => {
    const { o, part } = await told();
    expect(part.approvalState).toBe('pending');
    // (the same words, price and discount come back from the card as new values — no change)
    const same = { titleEn: part.titleEn, qty: 1, unitPriceFils: part.unitPriceFils, vatRateBp: part.vatRateBp, lineOff: { ...part.lineOff! }, customerSupplied: undefined };
    expect(await saveLine(part.id, { ...same, costPriceFils: 6000, partNumber: 'MT-1' })).toBe('kept');
    const now = await line(part.id);
    expect(now).toMatchObject({ approvalState: 'pending', lastVersionId: part.lastVersionId, costPriceFils: 6000, partNumber: 'MT-1', titleRu: 'ОПОРА', unitPriceFils: 9500 });
    expect(await events(o.id)).not.toContain('items_withdrawn');
  });
  it('another price — a draft to be told again; «Отменить» — it waits as before, at the price told', async () => {
    const { o, part, work } = await told();
    const { done, undo } = await withUndo(o.id, () => saveLine(part.id, { unitPriceFils: 12000, unitGrossFils: undefined }));
    expect(done).toBe('again');
    expect(await line(part.id)).toMatchObject({ approvalState: 'draft', unitPriceFils: 12000 });
    expect((await line(work.id)).approvalState).toBe('pending');
    await undo();
    expect(await line(part.id)).toMatchObject({ approvalState: 'pending', lastVersionId: part.lastVersionId, unitPriceFils: 9500 });
  });
  it('his words of it — the name, how many, the description — are told again too', async () => {
    for (const patch of [{ titleEn: 'GEAR MOUNT' }, { qty: 2 }, { detail: 'USED' }]) {
      const { part } = await told();
      expect(await saveLine(part.id, patch)).toBe('again');
      expect(await line(part.id)).toMatchObject({ approvalState: 'draft', ...patch });
    }
  });
  it('agreed: our own — still agreed and done; another price — asked again; the invoice out — refused', async () => {
    const { o, part } = await told();
    await approveAll(o.id);
    await db.items.update(part.id, { done: true });
    expect(await saveLine(part.id, { costPriceFils: 5000 })).toBe('kept');
    expect(await line(part.id)).toMatchObject({ approvalState: 'approved', done: true, costPriceFils: 5000 });
    expect(await saveLine(part.id, { unitPriceFils: 11000, unitGrossFils: undefined })).toBe('again');
    expect((await line(part.id)).approvalState).toBe('draft');
    await approveAll(o.id);
    await quickInvoice(o.id);
    await expect(saveLine(part.id, { unitPriceFils: 1000 })).rejects.toMatchObject({ code: 'err.invoiceExists' });
    expect((await line(part.id)).approvalState).toBe('approved');
    expect(statusOf((await loadOrderBundle(o.id))!)).toBeTruthy();
  });
  it('the app’s own labour: the price its card showed is the price saved, whatever its guess is today', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE MOUNT', unitPriceFils: 9500 });
    const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 0 });
    const guess = { fils: 31000, basis: 'list', jobs: 0 };
    await db.items.update(work.id, { unitPriceFils: 31000, unitGrossFils: undefined, labourGuess: guess as never, autoLabour: true });
    await sendVersion(o.id, { via: 'whatsapp' } as never);
    for (const agreed of [false, true]) {
      if (agreed) await approveAll(o.id);
      await db.items.update(work.id, { labourGuess: guess as never, autoLabour: true });
      expect(await saveLine(work.id, { detail: agreed ? 'BOTH SIDES' : 'ONE SIDE' })).toBe('again');
      expect(await line(work.id)).toMatchObject({ approvalState: 'draft', unitPriceFils: 31000 });
    }
  });
  it('«Отменить» — as he was told it, though its new words were put right meanwhile; the services it brought go', async () => {
    const { o, part } = await told();
    const r = await saveLineUndo(await line(part.id), { titleEn: 'TIE ROD ENDD' }, () => addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 10000 }));
    expect(r.went).toBe('again');
    await db.items.update(part.id, { titleEn: 'TIE ROD END' }); // (the dictionary)
    await r.undo();
    expect(await line(part.id)).toMatchObject({ approvalState: 'pending', titleEn: 'ENGINE MOUNT', lastVersionId: part.lastVersionId });
    expect((await db.items.where('orderId').equals(o.id).toArray()).some((i) => i.titleEn === 'WHEEL ALIGNMENT')).toBe(false);
  });
  it('another shop’s offer on a told line: the description he was told does not change by itself', async () => {
    const { o, part } = await told();
    const offer = (id: string, kind: string, supplierId: string, costFils: number) => ({ id, kind, supplierId, costFils });
    await db.items.update(part.id, { detail: 'AFTERMARKET', autoDetail: { text: 'AFTERMARKET', from: 'offer', offer: 'a', at: '' }, offers: [offer('a', 'aftermarket', 's1', 7000), offer('b', 'oem', 's2', 8000)] as never, supplierId: 's1' });
    expect(await saveLine(part.id, { supplierId: 's2', costPriceFils: 8000 })).toBe('kept');
    await settleDetails(o.id);
    expect(await line(part.id)).toMatchObject({ approvalState: 'pending', detail: 'AFTERMARKET', supplierId: 's2' });
  });
  it('a draft — as any change', async () => {
    const o = await job();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FILTER', unitPriceFils: 0 });
    expect(await saveLine(i.id, { unitPriceFils: 500 })).toBe('draft');
    expect(await line(i.id)).toMatchObject({ approvalState: 'draft', unitPriceFils: 500 });
  });
});

describe('what was ordered from whom (v1.166, №7)', () => {
  it('a job’s parts, its paper and its expense — one purchase; not what was only priced', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'PADS', unitPriceFils: 100, supplierId: 's1', procurementStatus: 'ordered' });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'DISC', unitPriceFils: 100, supplierId: 's1', procurementStatus: 'received' });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HOSE', unitPriceFils: 100, supplierId: 's2' });
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const cat = async (code: string) => (await db.expenseCategories.toArray()).find((c) => c.code === code)!.id;
    const parts = await cat('parts');
    await db.expenses.bulkAdd([
      { id: 'e1', date: day(-20), categoryId: parts, orderId: o.id, supplierId: 's1' },
      { id: 'e2', date: day(-21), categoryId: parts, supplierId: 's1' },
      { id: 'e3', date: day(-22), categoryId: parts, supplierId: 's1', voidedAt: '2026-12-12T08:00:00.000Z' },
      // (a receipt not tied to its job, the day its part was ordered — that purchase; a tow is no purchase of parts)
      { id: 'e4', date: day(0), categoryId: parts, supplierId: 's1' },
      { id: 'e5', date: day(-40), categoryId: await cat('subcontract'), supplierId: 's1' },
    ] as never);
    await db.papers.bulkAdd([
      { id: 'p1', hash: 'a', state: 'done', supplierId: 's1', expenseId: 'e1', date: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z' },
      { id: 'p2', hash: 'b', state: 'twin', supplierId: 's1', date: '2026-12-10', createdAt: '2026-12-10T08:00:00.000Z' },
      { id: 'p3', hash: 'c', state: 'look', supplierId: 's1', date: day(-30), createdAt: '2026-12-10T08:00:00.000Z' },
      { id: 'p4', hash: 'd', state: 'done', kind: 'service', supplierId: 's1', date: day(-50), createdAt: '2026-12-10T08:00:00.000Z' },
    ] as never);
    const list = await shopOrders();
    expect(list.every((x) => x.supplierId === 's1')).toBe(true);
    expect([...new Set(list.map((x) => x.key))].sort()).toEqual([o.id, 'exp:e2', 'paper:p3'].sort());
  });
});
