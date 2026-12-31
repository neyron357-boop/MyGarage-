import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { itemAmounts } from '../domain/items';
import { carCame, copiesAfter, copyableLines, earlierVisits, lineCopy, visitsBefore } from '../domain/jobCopy';
import { invoiceDayFor } from '../domain/jobDay';
import type { OrderItem } from '../domain/types';
import { setDiscount } from './discount';
import { addItem } from './estimate';
import { amendInvoice, approveAll, dropLine, handOver, removeLines } from './flow';
import { activeInvoice } from '../domain/invoice';
import { duplicateJob, undoDuplicate } from './jobCopy';
import { addPayment, quickInvoice } from './money';
import { checkIn, deleteJob, loadOrderBundle, restoreJob } from './orders';
import { loadCustomerCard } from './customerCard';
import { ensureSeed } from './seed';

/*
 * v1.17 — a job's copy (the owner: «дублирование заказа… разделить на два инвойса»): the same customer, car and visit, the
 * lines picked as drafts with their prices, costs and suppliers; nothing sent, agreed, invoiced or paid; the original as it was.
 */

const job = (day?: string) =>
  checkIn({ plate: { emirate: 'DXB', code: 'T', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Copy Test', phone: '050 111 2233', docLanguage: 'en', complaint: 'Brake noise', arrivedNow: true, day });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('v1.17: a job’s copy', () => {
  it('an invoiced, part-paid job: the copy takes the lines picked as drafts — the original keeps its invoice, lines and money', async () => {
    const o = await job();
    const labour = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOR CHARGE', unitPriceFils: 20000 });
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    const discs = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS', unitPriceFils: 50000 });
    await db.items.update(discs.id, { supplierId: 'sup-1', costPriceFils: 35000, procurementStatus: 'received', partNumber: '43512-06190', brand: 'TOYOTA' });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10000 });
    const before = (await loadOrderBundle(o.id))!;

    const c = await duplicateJob(o.id, [discs.id]);
    const b = (await loadOrderBundle(c.id))!;
    expect(c.number).toBeGreaterThan(o.number);
    expect(c.copyOf).toEqual({ id: o.id, number: o.number, itemIds: [discs.id] });
    expect([c.customerId, c.vehicleId, c.complaint, c.docLanguage, c.arrivedAt]).toEqual([o.customerId, o.vehicleId, o.complaint, o.docLanguage, o.arrivedAt]);
    // only the discs — a draft with the original's price, cost, supplier, number, brand; where the purchase stands (fitted, as
    // the original's invoice left it — the same part)
    const lines = b.items.filter((i) => i.kind !== 'discount');
    expect(lines).toHaveLength(1);
    const d = lines[0];
    expect(d.id).not.toBe(discs.id);
    expect(d).toMatchObject({ orderId: c.id, titleEn: 'FRONT BRAKE DISCS', unitPriceFils: 50000, supplierId: 'sup-1', costPriceFils: 35000, procurementStatus: before.items.find((i) => i.id === discs.id)!.procurementStatus, partNumber: '43512-06190', brand: 'TOYOTA', approvalState: 'draft', done: false });
    expect(d.lastVersionId).toBeUndefined();
    // no documents, no money of its own; the labour left on the original — the app does not add one to the copy
    expect([b.invoices.length, b.payments.length, b.versions.length]).toEqual([0, 0, 0]);
    expect(b.order.labourOff).toBe(true);
    // the original as it was
    const after = (await loadOrderBundle(o.id))!;
    expect(after.items.map((i) => [i.id, i.approvalState])).toEqual(before.items.map((i) => [i.id, i.approvalState]));
    expect(after.invoices.map((i) => i.id)).toEqual([inv.id]);
    expect(after.payments).toHaveLength(1);
    expect(after.order.stage).toBe(before.order.stage);
    void labour;
    void pads;

    // «Готово» on the copy — its own invoice, of its own lines
    const inv2 = await quickInvoice(c.id);
    expect(inv2.id).not.toBe(inv.id);
    expect(inv2.totalFils).toBe(itemAmounts(d).gross);

    // …and the original's invoice split as the owner does it: «Изменить» (a credit note), the discs taken off, «Готово» — a new
    // invoice of what is left; the two invoices together — the first one's total
    await amendInvoice(o.id);
    await removeLines([discs.id]);
    const inv3 = await quickInvoice(o.id);
    const now = (await loadOrderBundle(o.id))!;
    expect(activeInvoice(now.invoices)?.id).toBe(inv3.id);
    expect(inv3.totalFils + inv2.totalFils).toBe(inv.totalFils);
  });

  it('no lines picked — all the job shows, in its order; a refused line and the discount’s lines are not taken, the percentage is set anew', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', unitPriceFils: 4000 });
    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 6000 });
    const gone = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'CABIN FILTER', unitPriceFils: 5000 });
    await approveAll(o.id);
    await dropLine(gone.id);
    await setDiscount(o.id, { pctBp: 1000 });
    const c = await duplicateJob(o.id);
    const items = (await loadOrderBundle(c.id))!.items;
    const names = items.filter((i) => i.kind !== 'discount').sort((x, y) => (x.position ?? 0) - (y.position ?? 0)).map((i) => i.titleEn);
    expect(names.filter((n) => !/LABOU?R/.test(n ?? ''))).toEqual(['OIL FILTER', 'AIR FILTER']);
    const off = items.filter((i) => i.kind === 'discount');
    expect(off.length).toBeGreaterThan(0);
    expect(off.every((x) => x.discountPctBp === 1000 && x.approvalState === 'draft')).toBe(true);
    void a;
    void b;
  });

  it('a job typed in after the fact: the copy is of its day too — its invoice on that day', async () => {
    const day = dubaiDate(new Date(Date.now() - 5 * 86400_000).toISOString());
    const o = await job(day);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'WHEEL ALIGNMENT', unitPriceFils: 15000 });
    const c = await duplicateJob(o.id);
    expect(c.backdated).toBe(true);
    expect(dubaiDate(c.arrivedAt!)).toBe(day);
    expect(dubaiDate(c.createdAt)).toBe(day);
    // «Готово» offers the job's day (`invoiceDayFor`, as on the screen)
    expect(invoiceDayFor(c)).toBe(day);
    const inv = await quickInvoice(c.id, { day: invoiceDayFor(c) });
    expect(dubaiDate(inv.issuedAt)).toBe(day);
  });

  it('«Отменить» right after: the copy goes; the original stays', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY 70AH', unitPriceFils: 40000 });
    const c = await duplicateJob(o.id);
    await undoDuplicate(c.id);
    expect(await db.orders.get(c.id)).toBeUndefined();
    expect(await db.items.where('orderId').equals(c.id).count()).toBe(0);
    expect(await db.orders.get(o.id)).toBeDefined();
    // not a job that is no copy
    await undoDuplicate(o.id);
    expect(await db.orders.get(o.id)).toBeDefined();
  });
});

describe('v1.17: what a line keeps', () => {
  const line = (x: Partial<OrderItem>): OrderItem => ({ id: 'i1', orderId: 'o1', kind: 'part', block: 'A', qty: 2, unit: 'pcs', unitPriceFils: 10000, vatRateBp: 500, approvalState: 'approved', done: true, createdAt: '2026-11-01T08:00:00.000Z', ...x });
  it('a draft of its own: not sent, agreed or done; not the job’s photos; work done outside — who, not its payment', () => {
    // (v1.138: what the shop asks now is not copied — the new line is in no request)
    expect(lineCopy(line({ shopNow: { fils: 200, was: 180, offer: 'x', supplierId: 's', at: '2026-11-02T08:00:00.000Z' } }), { orderId: 'o2', id: 'i2', at: '2026-11-30T08:00:00.000Z', position: 3 }).shopNow).toBeUndefined();
    const c = lineCopy(line({ lastVersionId: 'v1', introducedInVersionId: 'v1', doneAt: '2026-11-02T08:00:00.000Z', mediaIds: ['m1'], diagramIds: ['d1'], lineOff: { pctBp: 1000 }, outsource: { supplierId: 's9', state: 'back', expenseId: 'e1', sentAt: 'x' } }), { orderId: 'o2', id: 'i2', at: '2026-11-30T08:00:00.000Z', position: 3 });
    expect(c).toMatchObject({ id: 'i2', orderId: 'o2', approvalState: 'draft', done: false, position: 3, qty: 2, unitPriceFils: 10000, lineOff: { pctBp: 1000 }, outsource: { supplierId: 's9', state: 'back' } });
    for (const k of ['lastVersionId', 'introducedInVersionId', 'doneAt', 'mediaIds', 'diagramIds'] as const) expect(c[k]).toBeUndefined();
    expect(c.outsource?.expenseId).toBeUndefined();
  });
  it('the lines a copy can take: drafts, sent, agreed — not refused, cancelled or the discount', () => {
    const ls = [line({ id: 'a', approvalState: 'draft', position: 1 }), line({ id: 'b', approvalState: 'declined' }), line({ id: 'c', approvalState: 'cancelled' }), line({ id: 'd', kind: 'discount' }), line({ id: 'e', approvalState: 'pending', position: 0 })];
    expect(copyableLines({}, ls).map((i) => i.id)).toEqual(['e', 'a']);
  });
});

describe('v1.18.5 — the stress audit of 30/11, block В', () => {
  it('В4: the copy remembers which of the original’s lines it took', async () => {
    const o = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 30000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS', unitPriceFils: 50000 });
    const c = await duplicateJob(o.id, [pads.id]);
    expect(c.copyOf?.itemIds).toEqual([pads.id]);
  });
});

describe('the car’s visits before this one (v1.148)', () => {
  const o = (id: string, day: string, more: Partial<Parameters<typeof visitsBefore>[0][number]> = {}) => ({ id, stage: 'closed' as const, arrivedAt: `${day}T08:00:00Z`, createdAt: `${day}T08:00:00Z`, ...more });
  const now = o('now', '2026-12-20', { stage: 'diagnostics' });
  it('counts a job and its copies once; not this visit, not a cancelled, a booked or a later one', () => {
    const all = [now, o('a', '2026-03-01'), o('a2', '2026-03-01', { copyOf: { id: 'a', number: 1 } }), o('b', '2026-08-01'), o('x', '2026-09-01', { stage: 'cancelled' }), o('y', '2026-10-01', { stage: 'booked' }), o('later', '2027-01-04'), o('copy', '2026-12-20', { copyOf: { id: 'now', number: 9 } })];
    expect(visitsBefore(all, now)).toBe(2);
    expect(earlierVisits(all, now).map((x) => x.id)).toEqual(['a', 'a2', 'b']);
  });
  it('a car here for the first time: none', () => expect(visitsBefore([now], now)).toBe(0));
  it('a copy of a copy — the same visit, whichever is asked and in any order (v1.154.1)', () => {
    const a = o('a', '2026-12-20');
    const b = o('b', '2026-12-20', { copyOf: { id: 'a', number: 1 } });
    const c = o('c', '2026-12-20', { copyOf: { id: 'b', number: 2 } });
    const d = o('d', '2026-12-20', { copyOf: { id: 'a', number: 1 } });
    const all = [a, b, c, d];
    expect(all.map((x) => visitsBefore(all, x))).toEqual([0, 0, 0, 0]);
    const next = o('next', '2026-12-28', { stage: 'diagnostics' });
    for (const list of [all, [c, a, d, b], [d, c, b, a]]) expect(visitsBefore([...list, next], next)).toBe(1);
    // the original gone — its copies are still one; two jobs of one day that are no copies — two
    expect(visitsBefore([b, d, next], next)).toBe(1);
    expect(visitsBefore([a, o('z', '2026-12-20'), next], next)).toBe(2);
  });
  it('the car came for it: not a booking or a request it never came for, not a cancelled one (v1.154.1)', () => {
    expect((['diagnostics', 'ready', 'delivered', 'closed'] as const).map((stage) => carCame({ stage }))).toEqual([true, true, true, true]);
    expect([carCame({ stage: 'booked' }), carCame({ stage: 'cancelled' }), carCame({ stage: 'intake', boardTab: 'request' })]).toEqual([false, false, false]);
    // done and closed, though nobody said it came
    expect(carCame({ stage: 'closed', boardTab: 'request' })).toBe(true);
    expect(visitsBefore([o('r', '2026-08-01', { stage: 'intake', boardTab: 'request', arrivedAt: undefined }), now], now)).toBe(0);
  });
  it('the car came and went: «Машины нет» by hand does not undo the visit — open still or put in the archive (v1.154.1)', () => {
    const gone = o('g', '2026-08-01', { stage: 'diagnostics', boardTab: 'request' });
    expect(carCame(gone)).toBe(true);
    expect(visitsBefore([gone, now], now)).toBe(1);
    // cancelled or only booked — still none
    expect([carCame({ ...gone, stage: 'cancelled' }), carCame({ ...gone, stage: 'booked' })]).toEqual([false, false]);
  });
});

describe('a job deleted out of a chain of copies (v1.154.1)', () => {
  it('its copies are of the job it was made from; the first of them, a job that is no copy and the others — as they were', () => {
    const a = { id: 'a' };
    const b = { id: 'b', copyOf: { id: 'a', number: 1, itemIds: ['x'] } };
    const c = { id: 'c', copyOf: { id: 'b', number: 2, itemIds: ['y'] } };
    const d = { id: 'd', copyOf: { id: 'a', number: 1 } };
    expect(copiesAfter(b, [a, b, c, d])).toEqual([{ id: 'c', copyOf: { id: 'a', number: 1 }, was: c.copyOf }]);
    expect(copiesAfter(a, [a, b, c, d])).toEqual([]);
    expect(copiesAfter(c, [a, b, c, d])).toEqual([]);
  });

  /** A paid and handed over; B its copy; C a copy of B, invoiced and paid too. */
  const chain = async () => {
    const pay = async (id: string) => {
      await approveAll(id);
      const inv = await quickInvoice(id);
      await addPayment(id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    };
    const a = await job();
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 20000 });
    const b = await duplicateJob(a.id);
    const c = await duplicateJob(b.id);
    await pay(a.id);
    await handOver(a.id);
    await pay(c.id);
    return { a, b, c };
  };
  const visits = async (id: string) => {
    const o = (await db.orders.get(id))!;
    return visitsBefore(await db.orders.where('vehicleId').equals(o.vehicleId).toArray(), o);
  };
  const step = async (id: string) => (await loadCustomerCard((await db.orders.get(id))!.customerId))!.now.find((x) => x.b.order.id === id)?.step;

  it('the middle one deleted: still one visit, he is not called for a car that left; «Отменить» — as before', async () => {
    const { a, b, c } = await chain();
    const before = await db.orders.get(c.id);
    expect([await visits(c.id), await step(c.id)]).toEqual([0, 'handOver']);
    const gone = await deleteJob(b.id);
    expect((await db.orders.get(c.id))!.copyOf).toEqual({ id: a.id, number: a.number });
    expect([await visits(c.id), await step(c.id), (await loadOrderBundle(c.id))!.carLeft]).toEqual([0, 'handOver', true]);
    await restoreJob(gone);
    expect((await db.orders.get(c.id))!.copyOf).toEqual(before!.copyOf);
    expect((await db.orders.get(b.id))!.copyOf).toEqual(b.copyOf);
    expect([await visits(c.id), await step(c.id)]).toEqual([0, 'handOver']);
  });

  it('two of a longer chain deleted one after the other, both brought back: one visit all along', async () => {
    const { a, b, c } = await chain();
    const d = await duplicateJob(c.id);
    const goneB = await deleteJob(b.id);
    const goneC = await deleteJob(c.id, { withRecords: true });
    expect((await db.orders.get(d.id))!.copyOf?.id).toBe(a.id);
    expect(await visits(d.id)).toBe(0);
    await restoreJob(goneB);
    await restoreJob(goneC);
    expect((await db.orders.get(d.id))!.copyOf?.id).toBe(c.id);
    expect([await visits(d.id), await visits(c.id), await visits(b.id)]).toEqual([0, 0, 0]);
  });
});
