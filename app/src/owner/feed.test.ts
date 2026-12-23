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
import { invoicePaidAt } from '../domain/invoice';
import { invoicePageView } from '../pdf/documents';
import { setCover } from '../services/cover';
import { amendInvoice, approveAll, closeUnpaid, editInvoice, leaveOnDebt, reviseLine } from '../services/flow';
import { addIncomeCategory } from '../services/incomeCategories';
import { addIncome, setOpeningBalances } from '../services/ledger';
import { addCashMovement, addExpense, addPayment, cashState, closeCashDay, discountIssuedInvoice, paySalary, quickInvoice } from '../services/money';
import { bundleAmountDue, changeStage, checkIn, loadOrderBundle } from '../services/orders';
import { ensureSeed } from '../services/seed';
import { invoiceKept, invoicePaper, isOwnerSlot, OWNER_TABLES, ownerFeed, type OwnerRecords } from './feed';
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

/** The records as the server has them: every table's rows, the media only of papers and the cars' main photos. */
export async function records(): Promise<OwnerRecords> {
  const out: Record<string, unknown> = {};
  for (const t of OWNER_TABLES) {
    const rows = JSON.parse(JSON.stringify(await db.table(t).toArray())) as { slot?: string; id: string }[];
    out[t] = t === 'settings' ? rows.find((r) => r.id === 'main') : t === 'media' ? rows.filter((r) => isOwnerSlot(r.slot ?? '')) : rows;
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

  it('v1.112: the invoices given to customers — what each came to, what is paid, when the rest is due', async () => {
    const { a, b, c, dueA } = await aDay();
    const f = await feedNow();
    const list = Object.values(f.inv).flat();
    const [ia, ib, ic] = [a, b, c].map((o) => list.find((i) => i.j === o.number)!);
    expect(list).toHaveLength(3);
    expect(ia).toMatchObject({ n: `INV-2027-${a.number}`, d: DAY, who: 'Ahmed Saleh', c: a.customerId, car: 'Toyota Camry', plate: 'Dubai A 11111', model: 'toyota-camry', f: dueA, paid: dueA, due: 0, st: 'paid', on: DAY, lines: [{ n: 'FRONT BRAKE PADS', f: dueA }] });
    // Left on a debt, paid twice in part: what the debt still is, and its day.
    const owes = f.head.debts.toUs.list[0];
    expect(ib.lines).toEqual([{ n: 'GEARBOX OVERHAUL', f: ib.f, w: 1 }]);
    expect(ib.here).toBeUndefined();
    expect(ib).toMatchObject({ st: 'part', paid: 60_000, due: ib.f - 60_000, by: '2027-03-15', c: owes.id });
    expect(owes.rows.flatMap((r) => r.jobs).find((j) => j.n === b.number)!.f).toBe(ib.due);
    // Paid to the owner himself: paid, and it says to whom.
    expect(ic).toMatchObject({ st: 'paid', due: 0, you: 1, paid: ic.f });
    expect(f.head.inv).toEqual([{ m: '2027-03', n: 3, f: ia.f + ib.f + ic.f, due: ib.due, h: expect.any(String) }]);
    // Each invoice is the records' own, to the fils: its lines give its total.
    for (const i of list) {
      const rec = (await db.invoices.get(i.id))!;
      expect([i.f, i.vat]).toEqual([rec.totalFils, rec.vatFils]);
      expect(i.lines.reduce((n, l) => n + l.f, 0) - (i.off ?? 0)).toBe(i.f);
    }
    // What the garage paid for the parts is nowhere.
    expect(JSON.stringify(f.inv)).not.toContain('12000');
  });

  it('v1.112: a discount, a changed and a cancelled invoice; the car’s photo of that visit', async () => {
    at('09:00');
    const o = await car('44444', 'Lexus', 'ES', 'Daniel Okoye', '050 444 5566');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', detail: 'AFTERMARKET', unitPriceFils: 50_000 });
    await approveAll(o.id);
    await setCover(o.vehicleId, new Blob(['jpg'], { type: 'image/jpeg' }), o.id);
    await quickInvoice(o.id);
    const one = async () => Object.values((await feedNow()).inv).flat();
    const [first] = await one();
    expect(first).toMatchObject({ st: 'open', paid: 0, due: 52_500, f: 52_500, lines: [{ n: 'RADIATOR', f: 52_500, x: 'AFTERMARKET' }] });
    // (still in the garage: not a debt yet, no day it is due)
    expect(first.by).toBeUndefined();
    expect(first.here).toBe(1);
    const cover = (await db.media.where('ownerId').equals(o.vehicleId).toArray()).find((m) => m.slot === 'cover')!;
    expect(first.pic).toBe(cover.id);
    await discountIssuedInvoice(o.id, { pctBp: 1000 });
    const [less, ...rest] = await one();
    expect(rest).toHaveLength(0);
    expect(less).toMatchObject({ n: first.n, f: 47_250, off: 5_250, lines: [{ n: 'RADIATOR', f: 52_500, x: 'AFTERMARKET' }] });
    // Cancelled, nothing in its place yet: said so, and in no sum.
    await amendInvoice(o.id);
    const f = await feedNow();
    expect(Object.values(f.inv).flat()).toMatchObject([{ st: 'off', due: 0, paid: 0 }]);
    expect(f.head.inv).toMatchObject([{ n: 0, f: 0, due: 0 }]);
    // The new one takes its place.
    await quickInvoice(o.id);
    expect((await one()).map((i) => i.st)).toEqual(['open']);
  });

  it('v1.112: closed without payment, a part of it paid; the rest given to the owner; open for changes — it stands as it was', async () => {
    at('09:00');
    const make = async (plate: string, who: string, phone: string) => {
      const o = await car(plate, 'Toyota', 'Camry', who, phone);
      await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 100_000 });
      await approveAll(o.id);
      await quickInvoice(o.id);
      return o;
    };
    const a = await make('55551', 'AHMED', '050 555 0001');
    const b = await make('55552', 'AHMED', '050 555 0002');
    const c = await make('55553', 'SALEM', '050 555 0003');
    await addPayment(a.id, { kind: 'payment', amountFils: 30_000, method: 'card' });
    await closeUnpaid(a.id);
    await addPayment(b.id, { kind: 'payment', amountFils: 30_000, method: 'card' });
    await closeUnpaid(b.id, 'owner');
    const of = async (o: { number: number }) => Object.values((await feedNow()).inv).flat().find((i) => i.j === o.number)!;
    // Nobody will pay the rest: not «paid».
    expect(await of(a)).toMatchObject({ st: 'free', f: 105_000, paid: 30_000, due: 0 });
    expect(await of(b)).toMatchObject({ st: 'paid', f: 105_000, paid: 105_000, due: 0 });
    expect((await of(b)).you).toBeUndefined();
    // Two customers of one name: each operation says whose it is.
    const mine = Object.values((await feedNow()).ops).flat().filter((o) => o.c === a.customerId);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((o) => o.job?.n === a.number)).toBe(true);
    // The manager changes it: its line is a draft again — for the owner nothing has changed yet.
    const before = await of(c);
    await editInvoice(c.id);
    const line = (await db.items.where('orderId').equals(c.id).toArray()).find((i) => i.titleEn === 'RADIATOR')!;
    await reviseLine(line.id);
    expect(await of(c)).toEqual(before);
    expect(invoicePaper(await records(), before.id)!.view.number).toBe(before.n);
  });

  it('v1.112: not paid yet — the file it was given as; paid, changed since, numbered anew — drawn', async () => {
    const { a, b } = await aDay();
    const r = await records();
    const list = Object.values(ownerFeed(r).inv).flat();
    const [ia, ib] = [a, b].map((o) => list.find((i) => i.j === o.number)!);
    const kept = (i: { n: string }, x = {}) => [{ id: 'pdf', createdAt: '2099-01-01T00:00:00.000Z', name: `${i.n} - Car.pdf`, ...x }];
    expect(invoiceKept(r, ia.id, kept(ia))).toBeUndefined();
    expect(invoiceKept(r, ib.id, kept(ib))).toBeUndefined();
    const not = { ...r, payments: [], orders: r.orders.map((o) => ({ ...o, waived: undefined })) };
    expect(invoiceKept(not, ia.id, kept(ia))).toBe('pdf');
    expect(invoiceKept(not, ia.id, kept(ia, { name: 'INV-2027-1 - Car.pdf' }))).toBeUndefined();
    const changed = { ...not, invoices: not.invoices.map((i) => (i.id === ia.id ? { ...i, edits: [{ at: '2099-06-01T00:00:00.000Z', was: {} }] } : i)) } as typeof r;
    expect(invoiceKept(changed, ia.id, kept(ia))).toBeUndefined();
  });

  it('v1.112: an invoice opened is the very paper the customer was given', async () => {
    const { a, b } = await aDay();
    const r = await records();
    const list = Object.values(ownerFeed(r).inv).flat();
    for (const o of [a, b]) {
      const id = list.find((i) => i.j === o.number)!.id;
      const [invoices, payments] = await Promise.all([db.invoices.where('orderId').equals(o.id).toArray(), db.payments.where('orderId').equals(o.id).toArray()]);
      const paper = invoicePaper(r, id)!;
      const page = await invoicePageView(id, invoicePaidAt(invoices.find((i) => i.id === id)!, invoices, payments, (await db.orders.get(o.id))!));
      expect(JSON.parse(JSON.stringify(paper.view))).toEqual(JSON.parse(JSON.stringify(page)));
      expect(paper.name).toMatch(/^INV-2027-\d+ - (Toyota Camry|Nissan Patrol) - Dubai A \d+\.pdf$/);
    }
    expect(invoicePaper(r, list.find((i) => i.j === a.number)!.id)!.view.paidAt).toBeTruthy();
    expect(invoicePaper(r, 'nothing')).toBeUndefined();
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
