import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { ownerCheckOf } from '../domain/ownerCheck';
import { jobProfit } from '../domain/profit';
import { addItem } from './estimate';
import { duplicateJob } from './jobCopy';
import { loadJobSpending } from './jobSpending';
import { setOpeningBalances } from './ledger';
import { addExpense, addPayment, quickInvoice } from './money';
import { checkIn, deleteJob, loadOrderBundle } from './orders';
import { closeReturn, createReturn, payOutsource } from './parts';
import { loadReportRecords, reportFor } from './report';
import { ensureSeed } from './seed';
import { amendInvoice } from './flow';
import { addShelfProduct, countShelf, restockShelf, setLineShelf, shelfForJob, shelfLefts, shelfProducts } from './shelf';

/*
 * v1.116: a car's profit is one figure — «Прибыль» on the job, its row on «Инвойсы», the owner's check — whatever its costs were written as.
 * Invented jobs through the app's own services.
 */
const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const spend = async (date: string, code: string, aed: number, more: object = {}) => addExpense({ date, categoryId: await cat(code), amountFils: aed * 100, vatFils: 0, method: 'cash', overLimitComment: 'test', ...more });
const car = (number: string) => checkIn({ plate: { emirate: 'DXB', code: 'A', number }, make: 'Toyota', model: 'Camry', name: 'Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  forgetLastNow();
  at('2027-02-01', '07:00');
  db.close();
  setDb(new GarageDB(`spending-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(0, 0);
});

/** «Готово» and paid whole: only then the job is in the report (v1.117). */
const invoicePaid = async (id: string) => {
  const inv = await quickInvoice(id);
  await addPayment(id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
};

const onJob = async (id: string) => {
  const b = (await loadOrderBundle(id))!;
  return jobProfit({ order: b.order, items: b.items, invoices: b.invoices, ...(await loadJobSpending(id)) });
};
const inReport = async (id: string) => reportFor(await loadReportRecords(), '2027-02-01', '2027-02-28').jobs.find((j) => j.orderId === id)!;

describe('one profit of one car', () => {
  it('a contractor’s bill, a receipt on the car alone, work paid with its own button, a tow — on the job as in the report', async () => {
    at('2027-02-03');
    const o = await car('11111');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unitPriceFils: 40_000, costPriceFils: 20_000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', qty: 1, unitPriceFils: 15_000, costPriceFils: 10_000, outsource: { state: 'back' } });
    const paint = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'PAINTING', qty: 1, unitPriceFils: 50_000, costPriceFils: 30_000, outsource: { state: 'back' } });
    await invoicePaid(o.id);
    await payOutsource(paint.id, 'cash');
    await spend('2027-02-03', 'parts', 210, { vehicleId: o.vehicleId });
    await spend('2027-02-04', 'subcontract', 105, { orderId: o.id });
    await spend('2027-02-04', 'other', 60, { orderId: o.id });
    const [job, row] = [await onJob(o.id), await inReport(o.id)];
    // 1,050 with VAT + 52.50 … the parts 210, the alignment 105 and the painting 315 once each, the tow 60.
    expect([job.parts, job.outside, job.expenses]).toEqual([21_000, 10_500 + 31_500, 6_000]);
    expect([row.parts, row.outside, row.other, row.profit]).toEqual([job.parts, job.outside, job.expenses, job.profit]);
    expect(reportFor(await loadReportRecords(), '2027-02-01', '2027-02-28')).toMatchObject({ general: 0, otherCars: { gross: 0 }, loose: { ids: [] } });
  });

  it('split with «Дублировать»: the receipt stays on the first, the part goes with the second', async () => {
    at('2027-02-05');
    const o = await car('22222');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 50_000 });
    const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unitPriceFils: 40_000, costPriceFils: 20_000 });
    await spend('2027-02-05', 'parts', 210, { orderId: o.id });
    const copy = await duplicateJob(o.id, [pump.id]);
    await db.items.delete(pump.id);
    await invoicePaid(o.id);
    await invoicePaid(copy.id);
    for (const id of [o.id, copy.id]) expect((await inReport(id)).profit).toBe((await onJob(id)).profit);
    expect([(await onJob(o.id)).parts, (await onJob(copy.id)).parts]).toEqual([0, 21_000]);
  });

  it('the original deleted after «Дублировать»: its receipt, on the car alone since, is the copy’s — not the visit’s before it', async () => {
    at('2027-02-02');
    const before = await car('44444');
    await addItem(before.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 50_000 });
    await invoicePaid(before.id);
    at('2027-02-10');
    const o = await checkIn({ vehicleId: before.vehicleId, plate: { emirate: 'DXB', code: 'A', number: '44444' }, make: 'Toyota', model: 'Camry', name: 'Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unitPriceFils: 40_000, costPriceFils: 20_000 });
    await spend('2027-02-10', 'parts', 210, { orderId: o.id });
    const copy = await duplicateJob(o.id);
    await invoicePaid(copy.id);
    await deleteJob(o.id, { withRecords: true });
    expect([(await onJob(before.id)).spent, (await onJob(copy.id)).spent]).toEqual([0, 21_000]);
    expect([(await inReport(before.id)).spent, (await inReport(copy.id)).spent]).toEqual([0, 21_000]);
  });

  it('bought without VAT and paid in advance or in parts: no VAT appears in the owner’s table', async () => {
    at('2027-02-12');
    const o = await car('55555');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'PAINTING', qty: 1, unitPriceFils: 200_000, costPriceFils: 100_000, purchaseVatFils: 0, outsource: { state: 'back', supplierId: 's9' } });
    const table = async () => {
      const [b, s, job] = [(await loadOrderBundle(o.id))!, await loadJobSpending(o.id), await onJob(o.id)];
      const c = ownerCheckOf({ items: b.items, ...s, categoryName: () => 'x', profit: job.profit, partsBeyond: job.partsBeyond, bills: job.bills, covered: job.covered, docLang: 'en', beyondName: 'parts', vatRateBp: 500 });
      return [c.buy.gross, c.vat.in, c.profit.net];
    };
    const same = [100_000, 0, 100_000];
    expect(await table()).toEqual(same);
    await spend('2027-02-12', 'subcontract', 400, { orderId: o.id, supplierId: 's9' });
    expect(await table()).toEqual(same);
    await spend('2027-02-13', 'subcontract', 600, { orderId: o.id, supplierId: 's9' });
    expect(await table()).toEqual(same);
  });

  it('a part returned for cash: off what the car cost, everywhere; the owner’s table adds up to the profit', async () => {
    at('2027-02-06');
    const o = await car('33333');
    const lamp = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT', qty: 1, unitPriceFils: 60_000, costPriceFils: 30_000, supplierId: 's1' });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 20_000 });
    await invoicePaid(o.id);
    await spend('2027-02-06', 'parts', 315, { orderId: o.id });
    await spend('2027-02-07', 'parts', 315, { orderId: o.id });
    await spend('2027-02-07', 'subcontract', 50, { orderId: o.id });
    expect((await onJob(o.id)).parts).toBe(63_000);
    const back = await createReturn(lamp.id, { reason: 'wrong_part', expectedRefundFils: 31_500, refundType: 'money' });
    await closeReturn(back.id, true);
    const job = await onJob(o.id);
    expect([job.parts, job.outside, (await inReport(o.id)).profit]).toEqual([31_500, 5_000, job.profit]);
    const b = (await loadOrderBundle(o.id))!;
    const s = await loadJobSpending(o.id);
    const check = ownerCheckOf({ items: b.items, ...s, categoryName: () => 'x', profit: job.profit, partsBeyond: job.partsBeyond, bills: job.bills, covered: job.covered, docLang: 'en', beyondName: 'parts', vatRateBp: 500 });
    expect(check.sale.gross - check.buy.gross).toBe(job.profit);
  });
});

describe('v1.140 (№27): oil off the garage’s own shelf', () => {
  it('on the job — a cost, at the price it went at; in the report — said beside, not taken off a second time', async () => {
    at('2027-02-03');
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', costFils: 2000 });
    await countShelf(oil.id, 20);
    const o = await car('33333');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE', unitPriceFils: 20_000 });
    expect((await onJob(o.id)).known).toBe(false);
    const inv = await quickInvoice(o.id, { shelf: true });
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    await db.stock.update(oil.id, { costFils: 9000 });
    const [job, row] = [await onJob(o.id), await inReport(o.id)];
    expect([job.shelf, job.spent, job.profit, job.known]).toEqual([8400, 8400, 21_000 - 8400, true]);
    expect([row.parts, row.other, row.profit, row.stock]).toEqual([0, 0, 21_000, 8400]);
    const b = (await loadOrderBundle(o.id))!;
    const check = ownerCheckOf({ items: b.items, expenses: [], categoryName: () => '', profit: job.profit, partsBeyond: 0, shelf: { fils: job.shelf, name: 'Shelf' }, docLang: 'en', beyondName: '', vatRateBp: 500 });
    expect(check.extra).toEqual([{ name: 'Shelf', buy: { net: 8000, vat: 400, gross: 8400 } }]);
  });
  it('a receipt of the job put onto the shelf: the job pays for what it took, the can is the shelf’s', async () => {
    at('2027-02-03');
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil' });
    const o = await car('44444');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE', unitPriceFils: 20_000 });
    const e = await spend('2027-02-03', 'parts', 210, { orderId: o.id, vatFils: 1000 });
    expect((await onJob(o.id)).parts).toBe(21_000);
    // eight litres at 20.00 of it — 168.00 with VAT — onto the shelf
    await restockShelf(oil.id, 8, { expenseId: e.id, costFils: 2000 });
    expect((await onJob(o.id)).parts).toBe(4_200);
    expect((await shelfForJob(o.id))?.plan).toHaveLength(1);
    await quickInvoice(o.id, { shelf: true });
    const job = await onJob(o.id);
    expect([job.parts, job.shelf]).toEqual([4_200, 8_400]);
  });
  const oilJob = async (plate: string, more: { costFils?: number } = { costFils: 2000 }) => {
    at('2027-02-03');
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', ...more });
    await countShelf(oil.id, 20);
    const o = await car(plate);
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE', unitPriceFils: 20_000 });
    return { oil, o, line };
  };
  const can = { lines: [{ name: 'SAMPLELUBE ENGINE OIL 5W-30 4L', qty: 1 }], vatFils: 400 };
  it('the invoice opened for changes and issued again, the litres put right — the price it went at stays', async () => {
    const { oil, o, line } = await oilJob('55555');
    await quickInvoice(o.id, { shelf: true });
    await db.stock.update(oil.id, { costFils: 9000 });
    await amendInvoice(o.id);
    at('2027-02-05');
    await quickInvoice(o.id, { shelf: true });
    expect((await onJob(o.id)).shelf).toBe(8_400);
    await setLineShelf(line.id, 'engineOil', { id: oil.id, qty: 5 });
    expect((await onJob(o.id)).shelf).toBe(10_500);
  });
  it('the oil on a receipt of the car alone — not off the shelf as well', async () => {
    const a = await oilJob('55551');
    await spend('2027-02-03', 'parts', 84, { vehicleId: a.o.vehicleId, ...can });
    expect((await shelfForJob(a.o.id))?.plan ?? []).toEqual([]);
  });
  it('the oil on a receipt recorded after «Готово» — one can is one cost', async () => {
    const b = await oilJob('55552');
    await quickInvoice(b.o.id, { shelf: true });
    expect((await onJob(b.o.id)).spent).toBe(8_400);
    await spend('2027-02-03', 'parts', 84, { orderId: b.o.id, ...can });
    expect([(await onJob(b.o.id)).parts, (await onJob(b.o.id)).shelf]).toEqual([8_400, 0]);
  });
  it('a copy of the job has not taken the oil; a can wholly on the shelf leaves nothing on the job', async () => {
    const { o, oil } = await oilJob('55553');
    await quickInvoice(o.id, { shelf: true });
    const copy = await duplicateJob(o.id);
    expect((await onJob(copy.id)).shelf).toBe(0);
    expect((await shelfLefts(await shelfProducts())).get(oil.id)).toBe(16);
    const e = await spend('2027-02-03', 'parts', 89.51, { orderId: copy.id, vatFils: 426 });
    await restockShelf(oil.id, 4, { expenseId: e.id, costFils: 2131 });
    expect((await onJob(copy.id)).parts).toBe(0);
  });
});
