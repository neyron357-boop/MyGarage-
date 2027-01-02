import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow, nowIso } from '../domain/dates';
import { addDebtPayment, loadDebtors } from '../services/debts';
import { removeEntry, updateEntry } from '../services/entries';
import { addItem } from '../services/estimate';
import { approveAll, editInvoice, leaveOnDebt, reopenJob } from '../services/flow';
import { loadLedger, setOpeningBalances } from '../services/ledger';
import { addPayment, cashState, quickInvoice } from '../services/money';
import { bundleAmountDue, checkIn, loadOrderBundle } from '../services/orders';
import { ensureSeed } from '../services/seed';
import { isOwnerSlot, OWNER_TABLES, ownerFeed, type OwnerRecords } from './feed';
import { gotBefore, gotRecord, ownerGot, ownerSettled, ownerUngot, type GotAsk, type GotNo, type GotYes } from './pay';
import type { FeedOp } from './types';

/*
 * v1.168: the owner writes down that a customer paid him. What the server writes by these rules against what the manager's own app
 * writes for the same money («Забрал владелец») — the same debts, the same job, the same book. All invented.
 */

const DAY = '2027-03-10';
const at = (hhmm: string, day = DAY) => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));

async function records(): Promise<OwnerRecords> {
  const out: Record<string, unknown> = {};
  for (const t of OWNER_TABLES) {
    const rows = JSON.parse(JSON.stringify(await db.table(t).toArray())) as { slot?: string; id: string }[];
    out[t] = t === 'settings' ? rows.find((r) => r.id === 'main') : t === 'media' ? rows.filter((r) => isOwnerSlot(r.slot ?? '')) : rows;
  }
  return out as unknown as OwnerRecords;
}
const yes = (x: GotYes | GotNo): GotYes => {
  if ('no' in x) throw new Error(`refused: ${x.no} ${x.due ?? ''}`);
  return x;
};
/** As the devices take it from the server. */
async function write(x: GotYes) {
  for (const c of x.changes) await (c.d ? db.table(c.t).put(c.d) : db.table(c.t).delete(c.k));
}
const counters = async () => new Map((await db.counters.toArray()).map((c) => [c.name, c]));
async function got(ask: Partial<GotAsk> & { f: number }) {
  const have = await counters();
  const x = ownerGot(await records(), { id: 'phone-0001', way: 'transfer', ...ask }, nowIso(), (n) => have.get(n));
  if (!('no' in x)) await write(x);
  return x;
}
const ops = async (): Promise<FeedOp[]> => Object.values(ownerFeed(await records()).ops).flat();
const dueOf = async (id: string) => bundleAmountDue((await loadOrderBundle(id))!);

beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());
const fresh = async () => {
  forgetLastNow();
  at('07:00');
  db.close();
  setDb(new GarageDB(`pay-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
};
beforeEach(fresh);

/** A job with its invoice; `debt` — the car gone with a signed debt. */
async function job(plate: string, price: number, { debt = false, customerId = undefined as string | undefined, type = undefined as 'company' | undefined } = {}) {
  const o = await checkIn({ customerId, plate: { emirate: 'DXB', code: 'A', number: plate }, make: 'Nissan', model: 'Patrol', name: 'Omar Haddad', phone: '050 222 3344', docLanguage: 'en', complaint: '', arrivedNow: true });
  if (type) await db.customers.update(o.customerId, { type, companyName: 'Desert Line LLC' });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'GEARBOX OVERHAUL', unitPriceFils: price });
  await approveAll(o.id);
  const inv = await quickInvoice(o.id);
  if (debt) await leaveOnDebt(o.id, { amountFils: await dueOf(o.id), dueDate: '2027-03-15', signature: new Blob(['s'], { type: 'image/png' }) });
  return { o, inv };
}

describe('a customer paid the owner (v1.168)', () => {
  it('a debt paid whole by its invoice: everything stands as when the manager writes «Забрал владелец»', async () => {
    const after = async (how: 'owner' | 'manager') => {
      await fresh();
      at('10:00');
      const { o, inv } = await job('11111', 100_000, { debt: true });
      at('12:00');
      if (how === 'owner') yes(await got({ inv: inv.id, f: inv.totalFils }));
      else await addPayment(o.id, { kind: 'payment', method: 'outside', amountFils: inv.totalFils });
      const order = (await db.orders.get(o.id))!;
      const [p] = await db.payments.toArray();
      const [e] = (await loadLedger()).entries.filter((x) => x.source === 'payment');
      const ev = (await db.events.where('orderId').equals(o.id).toArray()).filter((x) => x.type === 'payment' || (x.type === 'stage' && x.payload?.to === 'closed')).sort((a, b) => a.at.localeCompare(b.at)).map((x) => x.type);
      return {
        stage: order.stage, closed: !!order.closedAt, due: await dueOf(o.id), debts: (await db.debts.toArray()).map((d) => d.status), debtors: (await loadDebtors()).length,
        pay: [p.kind, p.method, p.amountFils, p.receivedAt.slice(0, 16), p.customerId === order.customerId], line: [e.purse, e.method, e.amountFils, e.category],
        box: (await cashState()).expected, moved: await db.cashMovements.count(), ev,
        log: (await db.moneyLog.toArray()).filter((l) => l.table === 'payments' && l.recId === p.id).length > 0,
      };
    };
    const mine = await after('owner');
    expect(mine).toEqual(await after('manager'));
    expect(mine).toMatchObject({ stage: 'closed', due: 0, debts: ['paid'], debtors: 0, box: 100_000, moved: 0 });
  });

  it('how he was paid is kept: in his feed, on the record; he is not asked twice for one payment', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000);
    const x = yes(await got({ inv: inv.id, f: 40_000, way: 'cheque' }));
    expect(x.k).toBe('payment:own-phone-0001');
    expect((await db.payments.toArray())[0]).toMatchObject({ method: 'outside', byOwner: { way: 'cheque' }, receiptNumber: 'RCO-2027-00001' });
    const [op] = (await ops()).filter((p) => p.k === x.k);
    expect(op).toMatchObject({ kind: 'customer', dir: 'in', way: 'you', got: 'cheque', f: 40_000, who: 'Omar Haddad' });
    expect(gotBefore(await records(), 'phone-0001')).toBe(x.k);
    expect(gotBefore(await records(), 'phone-0002')).toBeUndefined();
    // A car still here: the job goes on, what is left is due.
    expect((await db.orders.get(o.id))!.stage).not.toBe('closed');
    expect(await dueOf(o.id)).toBe(inv.totalFils - 40_000);
    expect(x.news).toMatchObject({ id: 'owner:own-phone-0001', kind: 'ownerPaid', orderId: o.id, title: '👤 Владелец получил 400.00 AED чеком' });
    expect(x.news.body).toBe(`Omar Haddad · Nissan Patrol Dubai A 11111 · №${o.number}`);
  });

  it('a company’s debt: the oldest first, one income — as the manager’s «Оплата долга»', async () => {
    const after = async (how: 'owner' | 'manager') => {
      await fresh();
      at('10:00');
      const a = await job('11111', 100_000, { debt: true, type: 'company' });
      at('11:00');
      const b = await job('22222', 50_000, { debt: true, customerId: a.o.customerId });
      await db.historyInvoices.add({ id: 'h1', customerId: a.o.customerId, vehicleId: a.o.vehicleId, date: '2026-05-04', number: '77', numberKind: 'invoice', plate: 'A 11111', totalFils: 30_000 } as never);
      at('12:00');
      const f = 30_000 + a.inv.totalFils + 10_000;
      if (how === 'owner') expect(yes(await got({ c: a.o.customerId, f, d: '2027-03-08' })).k).toBe('income:own-phone-0001');
      else await addDebtPayment({ customerId: a.o.customerId, amountFils: f, method: 'outside', date: '2027-03-08' });
      const [i] = await db.incomes.toArray();
      return {
        income: [i.date, i.category, i.method, i.amountFils, i.historyParts],
        parts: (await db.payments.toArray()).map((p) => [p.amountFils, p.method, p.receivedAt, !!p.incomeId]).sort((x, y) => Number(x[0]) - Number(y[0])),
        stages: [(await db.orders.get(a.o.id))!.stage, (await db.orders.get(b.o.id))!.stage],
        owed: (await loadDebtors()).map((d) => d.totalFils), box: (await cashState()).expected, feed: ownerFeed(await records()).head.debts.toUs.f,
      };
    };
    const mine = await after('owner');
    expect(mine).toEqual(await after('manager'));
    expect(mine.stages).toEqual(['closed', 'delivered']);
    expect(mine.income.slice(0, 4)).toEqual(['2027-03-08', 'debt', 'outside', 30_000 + 105_000 + 10_000]);
  });

  it('never more than is due, never what is not his to pay', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000, { debt: true });
    expect(await got({ inv: inv.id, f: inv.totalFils + 1 })).toEqual({ no: 'over', due: inv.totalFils });
    expect(await got({ c: o.customerId, f: inv.totalFils + 1 })).toEqual({ no: 'over', due: inv.totalFils });
    for (const bad of [{ f: 0 }, { f: -5 }, { f: 1.5 }, { f: NaN }, { f: '100' as never }, { f: 1, way: 'card' as never }, { f: 1, d: '2027-03-11' }, { f: 1, d: '2025-01-01' }, { f: 1, d: '2027-02-30' }, { f: 1, id: 'x' }, { f: 1, c: 'both' }])
      expect(await got({ inv: inv.id, ...bad }), JSON.stringify(bad)).toEqual({ no: 'bad' });
    expect(await got({ f: 1 })).toEqual({ no: 'bad' });
    expect(await got({ inv: 'nobody', f: 1 })).toEqual({ no: 'none' });
    expect(await got({ c: 'nobody', f: 1 })).toEqual({ no: 'none' });
    yes(await got({ inv: inv.id, f: inv.totalFils }));
    expect(await got({ inv: inv.id, f: 1, id: 'phone-0002' })).toEqual({ no: 'none' });
    expect(await got({ c: o.customerId, f: 1, id: 'phone-0002' })).toEqual({ no: 'none' });
  });

  it('an invoice the manager has open for changes: paid as the customer has it, the job is not closed over them', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000, { debt: true });
    await editInvoice(o.id);
    const line = (await db.items.toArray()).find((i) => i.orderId === o.id)!;
    await db.items.update(line.id, { unitPriceFils: 120_000 });
    const stage = (await db.orders.get(o.id))!.stage;
    expect(stage).not.toBe('closed');
    yes(await got({ inv: inv.id, f: inv.totalFils }));
    expect((await db.orders.get(o.id))!.stage).toBe(stage);
    // Saved dearer: the rest is due.
    await quickInvoice(o.id);
    expect(await dueOf(o.id)).toBe(21_000);
  });

  it('a part of an invoice open for changes: its signed debt stays open', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000, { debt: true });
    await editInvoice(o.id);
    await db.items.where('orderId').equals(o.id).modify({ unitPriceFils: 0 });
    yes(await got({ inv: inv.id, f: 30_000 }));
    expect((await db.debts.toArray()).map((d) => d.status)).toEqual(['open']);
  });

  it('the car back in the workshop: taken back — its signed debt is open again', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000, { debt: true });
    await reopenJob(o.id);
    const x = yes(await got({ inv: inv.id, f: inv.totalFils }));
    expect((await db.debts.toArray()).map((d) => d.status)).toEqual(['paid']);
    await write(yes(ownerUngot(await records(), x.k, nowIso())));
    expect((await db.debts.toArray()).map((d) => d.status)).toEqual(['open']);
  });

  it('a phone’s older copy of the job comes after it: closed once more, and only such a job', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000, { debt: true });
    const other = await job('22222', 50_000, { debt: true });
    const older = (await db.orders.get(o.id))!;
    yes(await got({ inv: inv.id, f: inv.totalFils }));
    expect(ownerSettled(await records(), nowIso())).toEqual([]);
    await db.orders.put({ ...older, complaint: 'typed on the phone' });
    const x = ownerSettled(await records(), nowIso());
    expect(x.map((c) => [c.t, c.k])).toEqual([['orders', o.id]]);
    await write({ k: '', changes: x, news: {} as never });
    expect(await db.orders.get(o.id)).toMatchObject({ stage: 'closed', complaint: 'typed on the phone' });
    expect((await db.orders.get(other.o.id))!.stage).toBe('delivered');
  });

  it('taken back: owed again as before, and nothing of it is left', async () => {
    at('10:00');
    const a = await job('11111', 100_000, { debt: true });
    const before = await loadDebtors();
    for (const ask of [{ id: 'phone-0001', inv: a.inv.id }, { id: 'phone-0002', c: a.o.customerId }]) {
      const x = yes(await got({ ...ask, f: a.inv.totalFils }));
      expect((await db.orders.get(a.o.id))!.stage).toBe('closed');
      const back = yes(ownerUngot(await records(), x.k, nowIso()));
      await write(back);
      expect(back.news).toMatchObject({ id: `owner:own-${ask.id}`, orderId: a.o.id, title: '❌ Владелец отменил свою оплату 1,050.00 AED' });
      expect([await db.payments.count(), await db.incomes.count()]).toEqual([0, 0]);
      expect((await db.orders.get(a.o.id))!.stage).toBe('delivered');
      expect((await db.debts.toArray()).map((d) => d.status)).toEqual(['open']);
      expect((await loadDebtors()).map((d) => d.totalFils)).toEqual(before.map((d) => d.totalFils));
      expect(ownerUngot(await records(), x.k, nowIso())).toEqual({ no: 'none' });
    }
  });

  it('only his own is his to take back: not the manager’s, not one the manager changed since', async () => {
    at('10:00');
    const { o, inv } = await job('11111', 100_000);
    const m = await addPayment(o.id, { kind: 'payment', method: 'outside', amountFils: 10_000 });
    expect(ownerUngot(await records(), `payment:${m.id}`, nowIso())).toEqual({ no: 'none' });
    expect((await ops()).find((p) => p.k === `payment:${m.id}`)!.got).toBeUndefined();
    const x = yes(await got({ inv: inv.id, f: 20_000 }));
    expect(gotRecord(await records(), x.k)).toBeTruthy();
    // Given back to the customer since — it is not taken back from under the refund.
    await addPayment(o.id, { kind: 'refund', method: 'cash', amountFils: 25_000 });
    expect(ownerUngot(await records(), x.k, nowIso())).toEqual({ no: 'moved' });
    // The manager saw the money come to the till after all: it is the till's now.
    await updateEntry({ source: 'payment', id: 'own-phone-0001' }, { method: 'cash' });
    expect(gotRecord(await records(), x.k)).toBeUndefined();
    expect((await ops()).find((p) => p.k === x.k)).toMatchObject({ way: 'cash' });
    expect((await ops()).find((p) => p.k === x.k)!.got).toBeUndefined();
  });

  it('the manager deletes it as any other operation', async () => {
    at('10:00');
    const a = await job('11111', 100_000, { debt: true });
    yes(await got({ c: a.o.customerId, f: a.inv.totalFils }));
    await removeEntry({ source: 'income', id: 'own-phone-0001' });
    expect(await dueOf(a.o.id)).toBe(a.inv.totalFils);
    expect((await loadDebtors()).map((d) => d.totalFils)).toEqual([a.inv.totalFils]);
  });
});
