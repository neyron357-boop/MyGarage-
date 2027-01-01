import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { moneyLeft } from './archiveCheck';
import { addItem } from './estimate';
import { undoPaid } from './entries';
import { cancelInvoiceAndArchive, editInvoice, leaveOnDebt, reopenJob, reviseLine, setBoardStatus, statusOf, refuseAll } from './flow';
import { withUndo } from './jobUndo';
import { lockOrder } from './orderLock';
import { tasksFor } from './today';
import { updateItem } from './estimate';
import { duplicateJob } from './jobCopy';
import { setOpeningBalances } from './ledger';
import { addExpense, addPayment, quickInvoice } from './money';
import { changeStage, checkIn, loadOrderBundle, loadOrderBundles, loadRowBundles } from './orders';
import { ensureSeed } from './seed';
import { draftLike } from '../domain/bin';
import type { OrderItem } from '../domain/types';

/* v1.139 — package 5 of the audit of 30/12 («чистая доска»). Made-up jobs and numbers. */

const read = async (id: string) => (await loadOrderBundle(id))!;
async function job() {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '34343' }, make: 'Nissan', model: 'Patrol', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 10_000, vatRateBp: 0 });
  return o;
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('to the archive with money open', () => {
  it('an unpaid invoice — said; cancelled by a credit note, the job in the archive, its lines there', async () => {
    const o = await job();
    expect(await moneyLeft(await read(o.id))).toBeUndefined();
    await quickInvoice(o.id);
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'invoice', fils: 10_000, debt: true, cancel: true });
    await cancelInvoiceAndArchive(o.id);
    const b = await read(o.id);
    expect(b.order.archivedAt).toBeTruthy();
    expect(b.invoices.map((i) => i.type).sort()).toEqual(['credit_note', 'simplified_tax_invoice']);
    expect(b.items).toHaveLength(1);
    expect(await moneyLeft(b)).toBeUndefined();
  });
  it('part paid — not cancelled, nothing changed', async () => {
    const o = await job();
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 4_000 });
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'invoice', fils: 6_000, debt: true, cancel: false });
    await expect(cancelInvoiceAndArchive(o.id)).rejects.toMatchObject({ code: 'stageErr.notAllowed' });
    expect((await read(o.id)).order.archivedAt).toBeUndefined();
  });
  it('a locked job — the invoice is not cancelled from here either', async () => {
    const o = await job();
    await quickInvoice(o.id);
    await lockOrder(o.id);
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'invoice', fils: 10_000, debt: true, cancel: false });
    await expect(cancelInvoiceAndArchive(o.id)).rejects.toMatchObject({ code: 'lock.on' });
    expect((await read(o.id)).invoices.map((i) => i.status)).toEqual(['issued']);
  });
  it('an invoice open for changes, its line a draft again — still said, by the paper given', async () => {
    const o = await job();
    await quickInvoice(o.id);
    await editInvoice(o.id);
    await reviseLine((await read(o.id)).items[0]!.id);
    expect(await moneyLeft(await read(o.id))).toMatchObject({ kind: 'invoice', fils: 10_000 });
  });
  it('a prepayment with no invoice — said', async () => {
    const o = await job();
    await addPayment(o.id, { kind: 'prepayment', method: 'cash', amountFils: 5_000 });
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'prepaid', fils: 5_000 });
  });
  it('the car back with a debt signed: on it again; paid and undone — the debt open as it was', async () => {
    const o = await job();
    await quickInvoice(o.id);
    await leaveOnDebt(o.id, { amountFils: 10_000, dueDate: '2027-01-10', signature: new Blob(['x']) });
    await reopenJob(o.id);
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'invoice', fils: 10_000, debt: true, cancel: false, signed: true });
    const signed = (await read(o.id)).debts.map((d) => d.id);
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    expect((await read(o.id)).debts[0]!.status).toBe('paid');
    await undoPaid(p, signed);
    expect((await read(o.id)).debts[0]!.status).toBe('open');
  });
  it('bought for it, no invoice — said', async () => {
    const o = await job();
    await addExpense({ date: '2026-12-30', categoryId: (await db.expenseCategories.toCollection().first())!.id, amountFils: 3_000, vatFils: 0, method: 'cash', note: '', orderId: o.id });
    expect(await moneyLeft(await read(o.id))).toEqual({ kind: 'spent', fils: 3_000 });
  });
});

describe('a copy whose original went', () => {
  it('under «Машины нет» in every read, back when the original is; by hand — here', async () => {
    const o = await job();
    const copy = await duplicateJob(o.id, (await read(o.id)).items.map((i) => i.id));
    const at = async () => statusOf(await read(copy.id)).tab;
    expect(await at()).toBe('me');
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    await changeStage(o.id, 'closed');
    expect(await at()).toBe('away');
    const order = (await db.orders.get(copy.id))!;
    expect([(await loadOrderBundles([order]))[0]!.carLeft, (await loadRowBundles([order]))[0]!.carLeft]).toEqual([true, true]);
    await setBoardStatus([copy.id], 'here');
    expect(await at()).toBe('me');
    await setBoardStatus([copy.id], null);
    expect(await at()).toBe('away');
    await reopenJob(o.id);
    expect(await at()).toBe('me');
  });
  it('its own invoice unpaid — under «Клиент»; «Сегодня» says no car to collect, no promise, and no debt «Долги» does not have', async () => {
    const o = await job();
    const copy = await duplicateJob(o.id, (await read(o.id)).items.map((i) => i.id));
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    await changeStage(o.id, 'closed');
    await quickInvoice(copy.id);
    const ago = new Date(Date.now() - 30 * 3600_000).toISOString();
    await db.orders.update(copy.id, { stageChangedAt: ago, promisedReadyAt: ago });
    const b = await read(copy.id);
    expect([statusOf(b).kind, statusOf(b).tab]).toEqual(['waitPay', 'client']);
    expect(tasksFor([b], undefined)).toEqual([]);
  });
  it('closed and opened again while the original is here — not said to have stayed', async () => {
    const o = await job();
    const copy = await duplicateJob(o.id, (await read(o.id)).items.map((i) => i.id));
    await quickInvoice(copy.id);
    await addPayment(copy.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    await changeStage(copy.id, 'closed');
    await reopenJob(copy.id);
    expect((await db.orders.get(copy.id))!.boardTab).toBeUndefined();
  });
  it('a refusal taken back — the copy stays where it was', async () => {
    const o = await job();
    const copy = await duplicateJob(o.id, (await read(o.id)).items.map((i) => i.id));
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    await changeStage(o.id, 'closed');
    const { undo } = await withUndo(copy.id, () => refuseAll(copy.id));
    expect((await db.orders.get(copy.id))!.stage).toBe('closed');
    await undo();
    expect([(await db.orders.get(copy.id))!.boardTab, statusOf(await read(copy.id)).tab]).toEqual([undefined, 'away']);
    await refuseAll(copy.id);
    await reopenJob(copy.id);
    expect((await db.orders.get(copy.id))!.boardTab).toBe('here');
  });
  it('brought back from the bin — priced now, not a week ago', () => {
    expect(draftLike({ id: 'a', pricedAt: '2026-12-01T00:00:00Z' } as OrderItem, 'b', '2026-12-20T00:00:00Z').pricedAt).toBeUndefined();
  });
  it('the day a price came is kept; a copy starts anew', async () => {
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '34344' }, make: 'Nissan', model: 'Sunny', name: 'Saeed', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER' });
    expect(i.pricedAt).toBeUndefined();
    await updateItem(i.id, { unitPriceFils: 3_000 });
    const at = (await db.items.get(i.id))!.pricedAt;
    expect(at).toBeTruthy();
    await updateItem(i.id, { unitPriceFils: 4_000 });
    expect((await db.items.get(i.id))!.pricedAt).toBe(at);
    const copy = await duplicateJob(o.id, [i.id]);
    expect((await db.items.where('orderId').equals(copy.id).first())!.pricedAt).toBeUndefined();
  });
});
