import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { awaitsArrival } from '../domain/arrival';
import { dubaiDate, shiftDay } from '../domain/dates';
import { periodTotals } from '../domain/ledger';
import { addDebtPayment, loadDebtors } from './debts';
import { markArrived, removeEntry, restoreEntry, updateEntry } from './entries';
import { addItem } from './estimate';
import { approveAll } from './flow';
import { addIncome, loadLedger, setOpeningBalances } from './ledger';
import { addPayment, cashState, quickInvoice } from './money';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/* v1.163 (№37 вариант 2): «Пришёл на счёт? · Да» — a word on the transfer, and nothing of the money reads it. Invented data. */

async function job(aed: number) {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '40404' }, make: 'Toyota', model: 'Camry', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: aed * 100, vatRateBp: 0 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return o;
}
const line = async (id: string) => (await loadLedger()).entries.find((e) => e.id === id)!;
/** All the money says, with the word about the transfer left out. */
const money = async () => {
  const [book, box, debtors, payments, debts, orders] = await Promise.all([loadLedger(), cashState(), loadDebtors(), db.payments.toArray(), db.debts.toArray(), db.orders.toArray()]);
  const bare = (l: object[]) => l.map((x) => ({ ...x, arrived: undefined, _t: undefined }));
  return JSON.stringify({ cash: book.cash, card: book.card, entries: bare(book.entries), sums: periodTotals(book.entries, '2000-01-01', '2099-01-01'), box: box.expected, debtors: debtors.map((d) => [d.customer.id, d.totalFils]), payments: bare(payments), debts, orders });
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('which operations are asked about', () => {
  it('a transfer for a job, an advance, other money in, a debt paid — once, not by its parts', async () => {
    const o = await job(500);
    await db.orders.update(o.id, { stage: 'delivered' });
    const p = await addPayment(o.id, { kind: 'payment', method: 'transfer', amountFils: 10_000 });
    const i = await addIncome({ category: 'sales', amountFils: 5_000, method: 'transfer' });
    const d = await addDebtPayment({ amountFils: 20_000, method: 'transfer', customerId: o.customerId });
    for (const id of [p.id, i.id, d.income.id]) expect(awaitsArrival(await line(id))).toBe(true);
    const parts = (await db.payments.toArray()).filter((x) => x.incomeId);
    expect(parts).toHaveLength(1);
    expect('arrived' in parts[0]).toBe(false);
  });
  it('silent: cash, a card, a refund, a day long past, the book’s past brought in, one written before the question', async () => {
    const o = await job(500);
    const cash = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10_000 });
    const card = await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 10_000 });
    const back = await addPayment(o.id, { kind: 'refund', method: 'transfer', amountFils: 5_000 });
    const old = await addPayment(o.id, { kind: 'payment', method: 'transfer', amountFils: 5_000, date: shiftDay(dubaiDate(), -20) });
    const past = await addIncome({ category: 'sales', amountFils: 5_000, method: 'transfer', past: true });
    const before = await addIncome({ category: 'sales', amountFils: 7_000, method: 'transfer' });
    await db.incomes.update(before.id, { arrived: undefined });
    for (const id of [cash.id, card.id, back.id, old.id, past.id, before.id]) {
      expect(awaitsArrival(await line(id))).toBe(false);
      expect('arrived' in (await line(id))).toBe(false);
    }
    expect(await markArrived({ source: 'income', id: before.id })).toBeUndefined();
  });
});

describe('«Да» and «Отменить»', () => {
  it('the word alone changes: no sum, debt, job, cash box; taken back — asked again', async () => {
    const o = await job(500);
    const p = await addPayment(o.id, { kind: 'payment', method: 'transfer', amountFils: 30_000 });
    const was = await money();
    const undo = await markArrived({ source: 'payment', id: p.id });
    expect((await db.payments.get(p.id))!.arrived).toMatch(/^\d{4}-/);
    expect(awaitsArrival(await line(p.id))).toBe(false);
    expect(await money()).toBe(was);
    expect(await markArrived({ source: 'payment', id: p.id })).toBeUndefined();
    await undo!();
    expect(awaitsArrival(await line(p.id))).toBe(true);
    expect(await money()).toBe(was);
  });
  it('a transfer not said to have come pays the job as any payment does', async () => {
    const o = await job(500);
    await db.orders.update(o.id, { stage: 'delivered' });
    expect(await loadDebtors()).toHaveLength(1);
    await addPayment(o.id, { kind: 'payment', method: 'transfer', amountFils: 50_000 });
    expect((await loadOrderBundle(o.id))!.order.stage).toBe('closed');
    expect(await loadDebtors()).toEqual([]);
  });
  it('the way changed asks again or stops asking; «Отменить» brings back what was said', async () => {
    const o = await job(500);
    const p = await addPayment(o.id, { kind: 'payment', method: 'transfer', amountFils: 30_000 });
    await markArrived({ source: 'payment', id: p.id });
    const said = (await db.payments.get(p.id))!.arrived;
    const back = await updateEntry({ source: 'payment', id: p.id }, { method: 'outside' });
    expect('arrived' in (await db.payments.get(p.id))!).toBe(false);
    await restoreEntry(back);
    expect(await db.payments.get(p.id)).toMatchObject({ method: 'transfer', arrived: said });
    await updateEntry({ source: 'payment', id: p.id }, { amountFils: 20_000 });
    expect((await db.payments.get(p.id))!.arrived).toBe(said);
    const i = await addIncome({ category: 'sales', amountFils: 5_000, method: 'cash' });
    await updateEntry({ source: 'income', id: i.id }, { method: 'transfer' });
    expect(awaitsArrival(await line(i.id))).toBe(true);
  });
  it('changed since — «Отменить» of «Да» leaves it; deleted and back — as it was', async () => {
    const i = await addIncome({ category: 'sales', amountFils: 5_000, method: 'transfer' });
    const undo = await markArrived({ source: 'income', id: i.id });
    await updateEntry({ source: 'income', id: i.id }, { method: 'card' });
    await undo!();
    expect('arrived' in (await db.incomes.get(i.id))!).toBe(false);
    const j = await addIncome({ category: 'sales', amountFils: 5_000, method: 'transfer' });
    const gone = await removeEntry({ source: 'income', id: j.id });
    await restoreEntry(gone);
    expect(awaitsArrival(await line(j.id))).toBe(true);
  });
});
