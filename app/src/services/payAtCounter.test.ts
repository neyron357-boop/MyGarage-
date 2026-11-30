import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { removeEntry } from './entries';
import { addItem } from './estimate';
import { approveAll, closeUnpaid, leaveOnDebt, undoLeave } from './flow';
import { setOpeningBalances } from './ledger';
import { addPayment, lastPayMethod, quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.18.2 — the stress audit of 30/11, block Г (paying at the counter): «Без оплаты», «Главному» and «В долг» can be
 * undone (Г1, Г5), the second part of a payment is not offered the first part's way (Г4), a refund gives back no more
 * than was paid (Г6). Made-up jobs.
 */

const signature = () => new Blob(['sig'], { type: 'image/png' });
const due = async (orderId: string) => bundleAmountDue((await loadOrderBundle(orderId))!);

async function invoicedJob(aed: number, customerId?: string) {
  const o = await checkIn({
    plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) },
    make: 'Toyota',
    model: 'Camry',
    customerId,
    name: customerId ? '' : 'Saeed',
    phone: customerId ? '' : '050 765 4321',
    docLanguage: 'en',
    complaint: '',
    arrivedNow: true,
  });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: aed * 100, vatRateBp: 0 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return o;
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('Г1: closed with no money — «Отменить»', () => {
  it('«Без оплаты» undone: the job is back as it was, owing as before', async () => {
    const o = await invoicedJob(500);
    const before = (await db.orders.get(o.id))!;
    const u = await closeUnpaid(o.id);
    expect((await db.orders.get(o.id))!.stage).toBe('closed');
    expect(await due(o.id)).toBe(0);
    expect(await undoLeave(u)).toBe(true);
    const after = (await db.orders.get(o.id))!;
    expect(after.stage).toBe(before.stage);
    expect(after.waived).toBeUndefined();
    expect(after.closedAt).toBeUndefined();
    expect(await due(o.id)).toBe(50_000);
  });

  it('a signed debt written off by «Главному» is open again', async () => {
    const o = await invoicedJob(600);
    const u1 = await leaveOnDebt(o.id, { amountFils: 60_000, dueDate: '2026-12-31', signature: signature() });
    expect(u1.debtId).toBeTruthy();
    const u = await closeUnpaid(o.id, 'owner');
    expect(u.writtenOff).toHaveLength(1);
    expect((await db.debts.get(u.writtenOff[0]))!.status).toBe('written_off');
    expect(await undoLeave(u)).toBe(true);
    expect((await db.debts.get(u.writtenOff[0]))!.status).toBe('open');
    expect((await db.orders.get(o.id))!.stage).toBe('delivered');
  });

  it('nothing changes when the job moved since', async () => {
    const o = await invoicedJob(500);
    const u = await closeUnpaid(o.id);
    await db.orders.update(o.id, { stageChangedAt: new Date(Date.now() + 5000).toISOString() });
    expect(await undoLeave(u)).toBe(false);
    expect((await db.orders.get(o.id))!.stage).toBe('closed');
  });
});

describe('Г5: on credit with a part now — «Отменить»', () => {
  it('the debt just signed goes, the car is back, the part paid now is removed', async () => {
    const o = await invoicedJob(351.75);
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 20_000 });
    const u = await leaveOnDebt(o.id, { amountFils: 15_175, dueDate: '2026-12-31', signature: signature() });
    expect((await db.orders.get(o.id))!.stage).toBe('delivered');
    expect(await undoLeave(u)).toBe(true);
    await removeEntry({ source: 'payment', id: p.id });
    const b = (await loadOrderBundle(o.id))!;
    expect(b.debts).toHaveLength(0);
    expect(b.payments).toHaveLength(0);
    expect(b.order.stage).toBe('ready');
    expect(bundleAmountDue(b)).toBe(35_175);
  });
});

describe('Г4: the second part of a payment', () => {
  it('is not offered the way of the first part of today; another job’s way is', async () => {
    const o = await invoicedJob(500);
    const customerId = (await db.orders.get(o.id))!.customerId;
    await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 10_000 });
    expect(await lastPayMethod(customerId)).toBe('card');
    expect(await lastPayMethod(customerId, o.id)).toBeUndefined();
    const o2 = await invoicedJob(300, customerId);
    expect(await lastPayMethod(customerId, o2.id)).toBe('card');
  });
});

describe('Г6: a refund', () => {
  it('gives back no more than was paid', async () => {
    const o = await invoicedJob(500);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 30_000 });
    await expect(addPayment(o.id, { kind: 'refund', method: 'cash', amountFils: 30_001 })).rejects.toThrow();
    await addPayment(o.id, { kind: 'refund', method: 'cash', amountFils: 20_000 });
    await expect(addPayment(o.id, { kind: 'refund', method: 'cash', amountFils: 10_001 })).rejects.toThrow();
  });
});
