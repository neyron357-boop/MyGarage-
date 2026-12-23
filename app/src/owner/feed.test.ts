import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { addDebtPayment, loadCreditors, loadDebtors, payCredit } from '../services/debts';
import { dayReport } from '../domain/dayReport';
import { loadDay } from '../services/dayReport';
import { updateEntry } from '../services/entries';
import { addItem } from '../services/estimate';
import { saveOwner, setOpType } from '../services/finance';
import { approveAll, closeUnpaid, leaveOnDebt } from '../services/flow';
import { addIncomeCategory } from '../services/incomeCategories';
import { addIncome, setOpeningBalances } from '../services/ledger';
import { addCashMovement, addExpense, addPayment, cashState, closeCashDay, paySalary, quickInvoice } from '../services/money';
import { bundleAmountDue, changeStage, checkIn, loadOrderBundle } from '../services/orders';
import { ensureSeed } from '../services/seed';
import { isPaperSlot, OWNER_TABLES, ownerFeed, type OwnerRecords } from './feed';
import { pick } from './sums';
import type { Feed, FeedOp } from './types';

/*
 * The owner's feed (v1.109) made from the same records the manager's screens are made of: an invented day typed the way the manager
 * types it, then every figure of the feed against what the app's own services say of it. Nothing here is the garage's.
 */

const DAY = '2027-03-10';
const at = (hhmm: string, day = DAY) => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const sig = () => new Blob(['sig'], { type: 'image/png' });

/** The records as the server has them: every table's rows, the media only of papers. */
export async function records(): Promise<OwnerRecords> {
  const out: Record<string, unknown> = {};
  for (const t of OWNER_TABLES) {
    const rows = JSON.parse(JSON.stringify(await db.table(t).toArray())) as { slot?: string; id: string }[];
    out[t] = t === 'settings' ? rows.find((r) => r.id === 'main') : t === 'media' ? rows.filter((r) => isPaperSlot(r.slot ?? '')) : rows;
  }
  return out as unknown as OwnerRecords;
}
const feedNow = async () => ownerFeed(await records());
const all = (f: Feed): FeedOp[] => Object.values(f.ops).flat();
const one = (f: Feed, pick: (o: FeedOp) => boolean) => {
  const found = all(f).filter(pick);
  expect(found).toHaveLength(1);
  return found[0];
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  forgetLastNow();
  at('07:00', '2027-03-09');
  db.close();
  setDb(new GarageDB(`owner-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

const car = (plate: string, make: string, model: string, name: string, phone: string) => checkIn({ plate: { emirate: 'DXB', code: 'A', number: plate }, make, model, name, phone, docLanguage: 'en', complaint: '', arrivedNow: true });

/** A day with every kind of money in it. */
async function aDay() {
  const mine = await addIncomeCategory('Hamdan');
  await saveOwner({ name: 'Hamdan', categories: [mine.code] });
  at('08:30');
  const gave = await addIncome({ category: mine.code, amountFils: 50_000, method: 'cash' });
  at('09:00');
  const a = await car('11111', 'Toyota', 'Camry', 'Ahmed Saleh', '050 111 2233');
  await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 20_000, costPriceFils: 12_000 });
  await approveAll(a.id);
  at('10:00');
  await quickInvoice(a.id);
  const dueA = bundleAmountDue((await loadOrderBundle(a.id))!);
  const paid = await addPayment(a.id, { kind: 'payment', method: 'cash', amountFils: dueA });
  await changeStage(a.id, 'closed');
  at('11:00');
  const b = await car('22222', 'Nissan', 'Patrol', 'Omar Haddad', '050 222 3344');
  await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'GEARBOX OVERHAUL', unitPriceFils: 120_000 });
  await approveAll(b.id);
  await quickInvoice(b.id);
  await addPayment(b.id, { kind: 'payment', method: 'card', amountFils: 20_000 });
  at('12:00');
  await leaveOnDebt(b.id, { amountFils: bundleAmountDue((await loadOrderBundle(b.id))!), dueDate: '2027-03-15', signature: sig() });
  at('13:00');
  const c = await car('33333', 'Kia', 'Sportage', 'Yusuf Karimov', '050 333 4455');
  await addItem(c.id, { kind: 'labor', block: 'A', titleEn: 'DIAGNOSTICS', unitPriceFils: 10_000 });
  await approveAll(c.id);
  await quickInvoice(c.id);
  await closeUnpaid(c.id, 'owner');
  at('14:00');
  const parts = await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 12_600, vatFils: 600, method: 'cash', vendor: 'Star Spares', orderId: a.id, receipt: new Blob(['jpg'], { type: 'image/jpeg' }), lines: [{ name: 'FRONT BRAKE PADS', qty: 2, unitFils: 6_000 }] });
  at('14:30');
  const split = await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 30_000, vatFils: 0, method: 'cash', vendor: 'Blue Radiators', parts: [{ method: 'cash', amountFils: 10_000 }, { method: 'credit', amountFils: 20_000 }], note: 'RADIATOR' });
  at('15:00');
  await addExpense({ date: DAY, categoryId: await cat('rent'), amountFils: 15_000, vatFils: 0, method: 'outside' });
  at('16:00');
  await db.employees.add({ id: 'emp1', name: 'Rustam', role: 'mechanic', monthlySalaryFils: 300_000, active: true });
  await paySalary({ employeeId: 'emp1', month: '2027-02', kind: 'salary', amountFils: 30_000, method: 'cash', signature: sig() });
  at('17:00');
  const credit = (await db.expenses.toArray()).find((e) => e.splitId === split.splitId && e.method === 'credit')!;
  await payCredit(credit.id, { amountFils: 5_000, method: 'cash' });
  at('18:00');
  await addDebtPayment({ customerId: b.customerId, orderId: b.id, amountFils: 40_000, method: 'transfer' });
  at('19:00');
  await addCashMovement({ direction: 'out', amountFils: 40_000, reason: 'collection', note: 'handed over' });
  at('21:00');
  const { expected } = await cashState();
  await closeCashDay(expected - 2_000, 'change given wrong');
  at('21:30');
  return { a, b, c, gave, paid, parts, split, credit, dueA };
}

describe('the owner’s feed (v1.109)', () => {
  it('v1.111 (note №127): bought at one shop, paid by another — «Bought from» is the shop, the payer is whom the garage owes', async () => {
    at('09:00');
    for (const [id, name] of [['shop', 'AL NOOR AUTO'], ['payer', 'AHMAD']]) await db.suppliers.add({ id, name, createdAt: '2026-01-01T00:00:00.000Z' });
    const e = await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 30_000, vatFils: 0, method: 'credit', vendor: 'AL NOOR AUTO', supplierId: 'shop', note: 'BRAKE PADS', owedTo: { kind: 'supplier', id: 'payer', name: 'AHMAD' } });
    const own = await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 7_000, vatFils: 0, method: 'credit', vendor: 'AL NOOR AUTO', supplierId: 'shop', note: 'OIL FILTER' });
    const f = await feedNow();
    const buy = one(f, (o) => o.k === `expense:${e.id}`);
    expect(buy).toMatchObject({ kind: 'credit_buy', left: 30_000, note: 'BRAKE PADS' });
    expect([buy.who, buy.owe]).toEqual(['Al Noor Auto', 'Ahmad']);
    const same = one(f, (o) => o.k === `expense:${own.id}`);
    expect([same.who, same.owe]).toEqual(['Al Noor Auto', undefined]);
    expect(f.head.debts.weOwe.list.map((c) => [c.who, c.f, c.items[0].shop])).toEqual([['Ahmad', 30_000, 'Al Noor Auto'], ['Al Noor Auto', 7_000, undefined]]);
    // Everything with him: what he paid for is found under his name, and under the shop's.
    expect(pick(all(f), { who: 'Ahmad' }).map((o) => o.k)).toEqual([buy.k]);
    expect(pick(all(f), { who: 'Al Noor Auto' })).toHaveLength(2);
  });
  it('every operation of the day, each said for what it is', async () => {
    const { a, gave, paid, parts, dueA, credit } = await aDay();
    const f = await feedNow();
    expect(f.head.owner).toBe('Hamdan');
    expect(one(f, (o) => o.k === `income:${gave.id}`)).toMatchObject({ kind: 'from_you', dir: 'in', way: 'cash', f: 50_000, t: '08:30', after: 150_000 });
    expect(one(f, (o) => o.k === `payment:${paid.id}`)).toMatchObject({ kind: 'customer', dir: 'in', way: 'cash', f: dueA, who: 'Ahmed Saleh', job: { n: a.number, car: 'Toyota Camry', plate: 'Dubai A 11111', who: 'Ahmed Saleh' }, inv: { total: dueA, due: 0 } });
    const exp = one(f, (o) => o.k === `expense:${parts.id}`);
    expect(exp).toMatchObject({ kind: 'expense', dir: 'out', way: 'cash', f: 12_600, who: 'Star Spares', lines: [['FRONT BRAKE PADS', 2, 6_000]], job: { n: a.number } });
    expect(exp.pics).toHaveLength(1);
    expect(f.head.cats[exp.cat!].en).toBe('Parts');
    // One purchase paid two ways: the credit part moved no money.
    const both = all(f).filter((o) => o.split);
    expect(both.map((o) => [o.kind, o.way, o.dir, o.f])).toEqual(expect.arrayContaining([['expense', 'cash', 'out', 10_000], ['credit_buy', 'credit', 'none', 20_000]]));
    expect(both.find((o) => o.way === 'credit')).toMatchObject({ k: `expense:${credit.id}`, left: 15_000 });
    expect(one(f, (o) => o.kind === 'debt_paid')).toMatchObject({ dir: 'out', f: 5_000, who: 'Blue Radiators', note: 'RADIATOR' });
    // He paid the rent himself: an expense, past the cash box; the job closed «paid to the owner» — money he took.
    expect(one(f, (o) => o.way === 'you' && o.dir === 'out')).toMatchObject({ kind: 'expense', f: 15_000 });
    expect(one(f, (o) => o.way === 'you' && o.dir === 'in')).toMatchObject({ kind: 'customer', who: 'Yusuf Karimov' });
    const pay = one(f, (o) => o.kind === 'salary');
    expect(pay).toMatchObject({ who: 'Rustam', pay: { kind: 'salary', month: '2027-02' }, f: 30_000 });
    expect(pay.sign).toBeTruthy();
    // A customer's debt paid: one operation, what it went to.
    expect(one(f, (o) => !!o.paid)).toMatchObject({ kind: 'customer', way: 'transfer', f: 40_000, who: 'Omar Haddad', paid: { jobs: [{ car: 'Nissan Patrol', f: 40_000 }] } });
    expect(one(f, (o) => o.kind === 'to_you')).toMatchObject({ dir: 'out', f: 40_000, way: 'cash' });
    expect(one(f, (o) => o.kind === 'count')).toMatchObject({ dir: 'none', count: { diff: -2_000, why: 'change given wrong' } });
  });

  it('each figure is the manager’s: the cash box, the day, who owes whom', async () => {
    await aDay();
    const [f, box, debtors, creditors, day] = await Promise.all([feedNow(), cashState(), loadDebtors(), loadCreditors(), loadDay(DAY)]);
    expect(f.head.cash.f).toBe(box.expected);
    expect(f.head.cash.count).toMatchObject({ d: DAY, t: '21:00', actual: box.lastClosing!.actualFils, diff: -2_000, later: 0 });
    // «Money in» and «Money out» of the daily report — and what the owner took and paid himself.
    const sum = (x: Record<string, number>) => Object.values(x).reduce((s, n) => s + n, 0);
    const month = f.head.months.find((m) => m.m === '2027-03')!;
    const took = all(f).filter((o) => o.k.startsWith('owner_took:')).reduce((s, o) => s + o.f, 0);
    expect(month.in - took).toBe(sum(day.r.money.in));
    expect(month.out).toBe(sum(day.r.money.out));
    expect(f.head.debts.toUs.f).toBe(debtors.reduce((s, d) => s + d.totalFils, 0));
    expect(f.head.debts.toUs.list.map((d) => d.who)).toEqual(['Omar Haddad']);
    expect(f.head.debts.weOwe.f).toBe(creditors.creditors.reduce((s, c) => s + c.leftFils, 0) + creditors.loose.reduce((s, c) => s + c.leftFils, 0));
    expect(f.head.debts.weOwe.list[0]).toMatchObject({ who: 'Blue Radiators', f: 15_000, items: [{ left: 15_000, what: 'RADIATOR' }] });
    expect(dayReport).toBeTypeOf('function');
  });

  it('never in it: phones, VIN, what the manager has still to check', async () => {
    await aDay();
    const text = JSON.stringify(await feedNow());
    for (const x of ['+971', '0501112233', 'proposal', 'receiptMediaId', 'unconfirmed']) expect(text).not.toContain(x);
  });

  it('typed later for an earlier day — its day, no time; a month that did not change keeps its word', async () => {
    const { parts } = await aDay();
    const before = await feedNow();
    at('09:00', '2027-04-02');
    await addExpense({ date: '2027-04-01', categoryId: await cat('rent'), amountFils: 1_000, vatFils: 0, method: 'card' });
    const f = await feedNow();
    const late = one(f, (o) => o.d === '2027-04-01');
    expect(late.t).toBeUndefined();
    expect(f.head.today).toBe('2027-04-02');
    expect(f.head.months.map((m) => m.m)).toEqual(['2027-04', '2027-03']);
    expect(f.head.months[1].h).toBe(before.head.months[0].h);
    await updateEntry({ source: 'expense', id: parts.id }, { amountFils: 13_600 });
    const g = await feedNow();
    expect(g.head.months[1].h).not.toBe(before.head.months[0].h);
    expect(one(g, (o) => o.k === `expense:${parts.id}`).f).toBe(13_600);
  });

  it('moved between the cash box and the bank — neither an income nor an expense of anybody', async () => {
    at('10:00');
    const e = await addExpense({ date: DAY, categoryId: await cat('rent'), amountFils: 7_000, vatFils: 0, method: 'cash', note: 'to the bank' });
    await setOpType(`expense:${e.id}`, 'internal_transfer');
    const f = await feedNow();
    expect(one(f, () => true)).toMatchObject({ kind: 'move', dir: 'out', f: 7_000 });
    // No owner said who he is: nothing is called «from you».
    expect(f.head.owner).toBe('');
  });
});
