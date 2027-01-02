import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { moneyLogSettled } from '../db/moneyLog';
import { forgetLastNow } from '../domain/dates';
import { opKey } from '../domain/finance';
import { cashFixes, countStatusOf, unlinkedFils } from '../domain/financeReport';
import { payCredit } from './debts';
import { removeEntry, restoreEntry, updateEntry } from './entries';
import { addOwnerFunds, changesFor, explainCount, linkFunds, loadFinance, reportOf, saveOwner, setOpType } from './finance';
import { addIncome, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, closeCashDay } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * The Money Tracker (v1.96) made of invented days typed the way the manager types them: the owner's money received and spent
 * over several days, two advances at once, one expense paid from two of them, cash handed back to the owner, customers paying
 * in cash and by card, the owner paying and taking money himself, a purchase on credit repaid in two parts, the cash going
 * below zero, counts short and over, a record changed and deleted, one typed days later, a month turning. Nothing is the
 * garage's.
 */

const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const expense = async (date: string, fils: number, opts: { code?: string; method?: 'cash' | 'card' | 'outside' | 'credit'; vendor?: string; note?: string; receipt?: boolean; owedTo?: string } = {}) =>
  addExpense({
    date,
    categoryId: await cat(opts.code ?? 'parts'),
    amountFils: fils,
    vatFils: 0,
    method: opts.method ?? 'cash',
    vendor: opts.vendor,
    note: opts.note ?? 'test',
    receipt: opts.receipt ? new Blob(['r'], { type: 'image/png' }) : undefined,
    owedTo: opts.owedTo ? { kind: 'new', name: opts.owedTo } : undefined,
    overLimitComment: 'test',
  });
const owner = () => saveOwner({ name: 'Emil', categories: ['emil'] });
const report = async (from: string, to: string, advance?: string) => reportOf(await loadFinance(), { from, to, advance });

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
  setDb(new GarageDB(`finance-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(0, 0);
});

describe('the owner and his money', () => {
  it('an income of the owner’s category is only proposed until the owner is confirmed — then an advance', async () => {
    at('2027-02-10', '09:15');
    const i = await addIncome({ category: 'emil', method: 'cash', amountFils: 200_000, note: 'For parts' });
    let r = await report('2027-02-01', '2027-02-28');
    const op = r.ops.find((o) => o.key === opKey('income', i.id))!;
    expect(op.type).toBe('other_income');
    expect(op.proposal).toEqual({ type: 'owner_cash_advance', why: 'owner_category' });
    expect(r.summary.ownerCashFils).toBe(0);
    expect(r.summary.otherCashFils).toBe(200_000);
    expect(r.summary.facts.find((f) => f.k === 'ownerUnconfirmed')).toEqual({ k: 'ownerUnconfirmed', fils: 200_000, count: 1 });
    expect(r.summary.fullyReconciled).toBe(false);
    expect(r.advances[0].status).toBe('unconfirmed');

    await owner();
    r = await report('2027-02-01', '2027-02-28');
    const adv = r.advances[0];
    expect(adv.confirmed).toBe(true);
    expect(adv.op.by).toBe('rule');
    expect(adv.no).toMatch(/^ADV-270210-[0-9A-F]{4,}$/);
    expect(r.summary.ownerCashFils).toBe(200_000);
    expect(r.summary.otherCashFils).toBe(0);
    expect(r.flow.days[0].lines.owner).toBe(200_000);
  });

  it('the owner’s money paid himself and taken himself is never the cash box’s and never an advance', async () => {
    await owner();
    at('2027-02-11');
    await expense('2027-02-11', 25_000, { method: 'outside', code: 'salaries' });
    await addIncome({ category: 'service', method: 'outside', amountFils: 59_400 });
    const r = await report('2027-02-01', '2027-02-28');
    expect(r.ops.map((o) => o.type).sort()).toEqual(['owner_direct_collection', 'owner_direct_payment']);
    expect(r.ops.every((o) => o.holder === 'owner' && o.method === 'not_recorded' && o.cash === 0)).toBe(true);
    expect(r.summary.ownerDirect).toEqual({ collectedFils: 59_400, paidFils: 25_000 });
    expect(r.summary.ownerCashFils).toBe(0);
    expect(r.advances).toHaveLength(0);
    expect(r.flow.days).toHaveLength(0);
  });

  it('an expense naming the owner is only proposed as cash handed back to him; a person confirms it', async () => {
    await owner();
    at('2027-02-12');
    const e = await expense('2027-02-12', 120_000, { code: 'other', note: 'Emill collected' });
    let r = await report('2027-02-12', '2027-02-12');
    const key = opKey('expense', e.id);
    expect(r.ops[0].type).toBe('operating_expense');
    expect(r.ops[0].proposal?.type).toBe('cash_returned_to_owner');
    expect(r.summary.returnedFils).toBe(0);
    await setOpType(key, 'cash_returned_to_owner');
    r = await report('2027-02-12', '2027-02-12');
    expect(r.ops[0].type).toBe('cash_returned_to_owner');
    expect(r.ops[0].by).toBe('hand');
    expect(r.summary.returnedFils).toBe(120_000);
    expect(r.summary.spentFils).toBe(0);
  });
});

describe('advances', () => {
  it('one advance, many expenses on different days and part handed back: what is left after each day', async () => {
    await owner();
    at('2027-02-14', '10:00');
    const income = await addOwnerFunds({ amountFils: 200_000, method: 'cash', purpose: 'Parts for the week', to: 'Rami' });
    const adv = opKey('income', income.id);
    at('2027-02-15', '09:00');
    const pads = await expense('2027-02-15', 65_000, { vendor: 'Al Noor', note: 'Brake pads', receipt: true });
    await linkFunds(opKey('expense', pads.id), [{ adv, fils: 65_000 }]);
    at('2027-02-16', '12:30');
    const oil = await expense('2027-02-16', 30_000, { code: 'consumables', note: 'Oil' });
    await linkFunds(opKey('expense', oil.id), [{ adv, fils: 30_000 }]);
    at('2027-02-17', '18:00');
    const back = await addCashMovement({ direction: 'out', amountFils: 50_000, reason: 'collection', note: 'Handed to Emil' });
    await linkFunds(opKey('movement', back), [{ adv, fils: 50_000 }]);

    const r = await report('2027-02-14', '2027-02-17');
    const a = r.advances.find((x) => x.key === adv)!;
    expect(a.purpose).toBe('Parts for the week');
    expect(a.to).toBe('Rami');
    expect([a.spentFils, a.returnedFils, a.balanceFils, a.usedBp, a.status]).toEqual([95_000, 50_000, 55_000, 7250, 'open']);
    expect(a.days.map((d) => [d.date, d.inFils, d.spentFils, d.returnedFils, d.afterFils])).toEqual([
      ['2027-02-14', 200_000, 0, 0, 200_000],
      ['2027-02-15', 0, 65_000, 0, 135_000],
      ['2027-02-16', 0, 30_000, 0, 105_000],
      ['2027-02-17', 0, 0, 50_000, 55_000],
    ]);
    // The oil has no receipt: the advance says so.
    expect(a.noReceipt).toBe(1);
    // The cash box: 2,000 in, 650 + 300 spent, 500 back to the owner.
    expect([r.summary.openingFils, r.summary.ownerCashFils, r.summary.spentFils, r.summary.returnedFils, r.summary.closingFils]).toEqual([0, 200_000, 95_000, 50_000, 55_000]);
    // Only the advance's own report: the same numbers.
    const one = await report('2027-01-01', '2027-01-01', adv);
    expect(one.advance?.balanceFils).toBe(55_000);
    expect(one.period).toEqual({ from: '2027-02-14', to: '2027-02-17' });
  });

  it('links that cannot be: an advance received later, more than it has left, a card expense on a cash advance', async () => {
    await owner();
    at('2027-02-10');
    const early = await expense('2027-02-10', 10_000);
    at('2027-02-14');
    const income = await addOwnerFunds({ amountFils: 50_000, method: 'cash' });
    const adv = opKey('income', income.id);
    const big = await expense('2027-02-14', 60_000);
    const card = await expense('2027-02-14', 5_000, { method: 'card' });
    await expect(linkFunds(opKey('expense', early.id), [{ adv, fils: 10_000 }])).rejects.toThrow('err.finAdvanceLater');
    await expect(linkFunds(opKey('expense', big.id), [{ adv, fils: 60_000 }])).rejects.toThrow('err.finOverAdvance');
    await expect(linkFunds(opKey('expense', big.id), [{ adv, fils: 70_000 }])).rejects.toThrow('err.finOverAmount');
    await expect(linkFunds(opKey('expense', card.id), [{ adv, fils: 5_000 }])).rejects.toThrow('err.finNotFundable');
    expect(await db.moneyTags.count()).toBe(0);
  });

  it('two advances at once, one expense paid from both and partly from the box', async () => {
    await owner();
    at('2027-02-14', '09:00');
    const a = opKey('income', (await addOwnerFunds({ amountFils: 100_000, method: 'cash' })).id);
    at('2027-02-14', '11:00');
    const b = opKey('income', (await addOwnerFunds({ amountFils: 50_000, method: 'cash' })).id);
    at('2027-02-15');
    const e = await expense('2027-02-15', 120_000, { note: 'Gearbox parts' });
    await linkFunds(opKey('expense', e.id), [
      { adv: a, fils: 100_000 },
      { adv: b, fils: 15_000 },
    ]);
    const r = await report('2027-02-14', '2027-02-15');
    const [x, y] = [r.advances.find((v) => v.key === a)!, r.advances.find((v) => v.key === b)!];
    expect([x.balanceFils, x.status, y.balanceFils, y.status]).toEqual([0, 'used', 35_000, 'open']);
    expect(x.no).not.toBe(y.no);
    const op = r.ops.find((o) => o.key === opKey('expense', e.id))!;
    expect(unlinkedFils(op)).toBe(5_000);
    expect(r.summary.unlinked.map((o) => o.key)).toEqual([op.key]);
  });

  it('FIFO is only an estimate, after the links: the oldest money goes first', async () => {
    await setOpeningBalances(50_000, 0);
    await owner();
    at('2027-02-14');
    const adv = opKey('income', (await addOwnerFunds({ amountFils: 100_000, method: 'cash' })).id);
    at('2027-02-15');
    const linked = await expense('2027-02-15', 20_000);
    await linkFunds(opKey('expense', linked.id), [{ adv, fils: 20_000 }]);
    at('2027-02-16');
    const free = await expense('2027-02-16', 80_000);
    const r = await report('2027-02-14', '2027-02-16');
    const a = r.advances[0];
    // 800 unlinked: 500 from the opening cash first, then 300 of what the advance had free (1,000 − 200 linked).
    expect(a.estimate).toEqual({ fils: 30_000, items: [{ op: r.ops.find((o) => o.key === opKey('expense', free.id)), fils: 30_000 }] });
    expect(a.balanceFils).toBe(80_000);
  });
});

describe('the cash box day by day', () => {
  it('customers in cash and by card, a purchase on credit repaid in two parts, credit counted once', async () => {
    at('2027-02-03', '08:00');
    const job = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '12345' }, make: 'Toyota', model: 'Camry', name: 'Test Customer', phone: '+971501234567', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addPayment(job.id, { kind: 'prepayment', method: 'cash', amountFils: 30_000 });
    await addPayment(job.id, { kind: 'prepayment', method: 'card', amountFils: 20_000 });
    const bought = await expense('2027-02-03', 100_000, { method: 'credit', owedTo: 'Invented Lender', note: 'Engine parts' });
    at('2027-02-04');
    await payCredit(bought.id, { amountFils: 40_000, method: 'cash' });
    let r = await report('2027-02-03', '2027-02-04');
    expect([r.summary.customers.cashFils, r.summary.customers.bankFils]).toEqual([30_000, 20_000]);
    expect(r.flow.lines.customers).toBe(30_000);
    expect(r.flow.lines.credit_repay).toBe(40_000);
    expect([r.credit.takenFils, r.credit.repaidFils, r.credit.outstandingFils]).toEqual([100_000, 40_000, 60_000]);
    expect(r.credit.creditors.map((c) => [c.name, c.leftFils])).toEqual([['Invented Lender', 60_000]]);
    // What the garage spent on: the parts once, not again when repaid.
    expect(r.spend.reduce((s, c) => s + c.fils, 0)).toBe(100_000);
    at('2027-02-05');
    await payCredit(bought.id, { amountFils: 60_000, method: 'outside' });
    r = await report('2027-02-03', '2027-02-05');
    expect(r.credit.outstandingFils).toBe(0);
    expect(r.summary.ownerDirect.paidFils).toBe(60_000);
    // At the end of the 4th, 600 was still owed — never the total bought.
    expect((await report('2027-02-03', '2027-02-04')).credit.outstandingFils).toBe(60_000);
  });

  it('a day below zero, a few fils «received» to even it, counts short and over, quiet days merged', async () => {
    at('2027-02-07', '10:00');
    const wheels = await expense('2027-02-07', 14_000, { code: 'other', note: 'Wheel balancing' });
    at('2027-02-07', '10:05');
    await addIncome({ category: 'other', method: 'cash', amountFils: 14_035, note: 'Rounding' });
    at('2027-02-07', '19:00');
    await closeCashDay(0, 'Took 0.35 home by mistake');
    at('2027-02-10', '19:00');
    await addIncome({ category: 'service', method: 'cash', amountFils: 10_000 });
    await closeCashDay(10_040, 'Customer left 0.40');
    const r = await report('2027-02-06', '2027-02-10');
    const d7 = r.flow.days.find((d) => d.date === '2027-02-07')!;
    expect(d7.lowFils).toBe(-14_000);
    expect(d7.ops[0].op.key).toBe(opKey('expense', wheels.id));
    expect(d7.counts.map((c) => [c.diffFils, c.status])).toEqual([[-35, 'shortage']]);
    expect(r.flow.rows.map((x) => (x.kind === 'quiet' ? `quiet ${x.from}…${x.to}` : x.day.date))).toEqual(['quiet 2027-02-06…2027-02-06', '2027-02-07', 'quiet 2027-02-08…2027-02-09', '2027-02-10']);
    expect(r.flow.days.find((d) => d.date === '2027-02-10')!.status).toBe('surplus');
    expect(r.summary.countDiffFils).toBe(5);
    // v1.169 (№16): each count and correction by itself — together the sum on the cash card
    expect(cashFixes(r.flow).map((x) => [x.date, x.fils])).toEqual([['2027-02-07', -35], ['2027-02-10', 40]]);
    expect(cashFixes(r.flow).reduce((n, x) => n + x.fils, 0)).toBe(r.summary.adjustFils + r.summary.countDiffFils);
    expect(r.summary.countedAtEnd).toBe(true);
    expect(r.summary.negative).toEqual([{ date: '2027-02-07', lowFils: -14_000 }]);
    // Every day: opening + in − out + corrections = closing, and the next day opens with it.
    for (const d of r.flow.days) {
      expect(d.openingFils + d.receivedFils - d.spentFils + d.adjustFils).toBe(d.expectedFils);
      expect(d.expectedFils + d.diffFils).toBe(d.closingFils);
    }
    // The day's Closing is what the records said; Actual and Difference — its count.
    expect([d7.expectedFils, d7.final?.actualFils, d7.diffFils, d7.closingFils]).toEqual([35, 0, -35, 0]);
    expect(r.flow.closingFils).toBe(10_040);
    expect(r.summary.closingFils).toBe(10_040);
  });

  it('a difference without words is never reconciled; explained, it is a shortage or a surplus', async () => {
    expect(countStatusOf(0)).toBe('reconciled');
    expect(countStatusOf(-50)).toBe('explain');
    expect(countStatusOf(-50, ' ')).toBe('explain');
    expect(countStatusOf(-50, 'Gave wrong change')).toBe('shortage');
    expect(countStatusOf(50, 'Found in the drawer')).toBe('surplus');
    at('2027-02-07', '19:00');
    const c = await closeCashDay(0);
    // An old count with a difference and no words (as some came from before):
    await db.cashClosings.update(c.id, { actualFils: 50, diffFils: 50, comment: undefined });
    let r = await report('2027-02-07', '2027-02-07');
    expect(r.counts[0].status).toBe('explain');
    expect(r.summary.unexplainedFils).toBe(50);
    expect(r.summary.fullyReconciled).toBe(false);
    await explainCount(opKey('closing', c.id), 'Counted twice');
    r = await report('2027-02-07', '2027-02-07');
    expect(r.counts[0].status).toBe('surplus');
    expect(r.summary.fullyReconciled).toBe(true);
    expect(r.summary.facts.at(-1)).toEqual({ k: 'reconciled' });
  });

  it('cash taken to the bank is moved, not spent: its own line, out of «spent», the equation still holds', async () => {
    at('2027-02-08', '09:00');
    await addIncome({ category: 'service', method: 'cash', amountFils: 300_000 });
    at('2027-02-08', '12:00');
    await expense('2027-02-08', 20_000, { note: 'Brake pads' });
    at('2027-02-08', '17:00');
    const deposit = await addCashMovement({ direction: 'out', amountFils: 250_000, reason: 'other', note: 'Deposited to the bank' });
    // As recorded the app cannot know where it went: spending, until a person says it is a transfer.
    let r = await report('2027-02-08', '2027-02-08');
    expect(r.summary.spentFils).toBe(270_000);
    expect(r.summary.toBankFils).toBe(0);
    await setOpType(opKey('movement', deposit), 'internal_transfer');
    r = await report('2027-02-08', '2027-02-08');
    const op = r.ops.find((o) => o.key === opKey('movement', deposit))!;
    expect([op.type, op.by, op.line]).toEqual(['internal_transfer', 'hand', 'transfer_out']);
    expect(r.summary.spentFils).toBe(20_000);
    expect(r.summary.toBankFils).toBe(250_000);
    expect(r.summary.facts).toContainEqual({ k: 'toBank', fils: 250_000 });
    const s = r.summary;
    expect(s.openingFils + s.ownerCashFils + s.customerCashFils + s.otherCashFils - s.spentFils - s.returnedFils - s.toBankFils + s.adjustFils + s.countDiffFils).toBe(s.closingFils);
    expect(s.closingFils).toBe(30_000);
    // A person's word on its type is undone with «As recorded».
    await setOpType(opKey('movement', deposit), null);
    r = await report('2027-02-08', '2027-02-08');
    expect(r.summary.toBankFils).toBe(0);
  });

  it('a day typed later lands on its own day without a time; a month turns with the right opening', async () => {
    at('2027-01-30', '10:00');
    await addIncome({ category: 'service', method: 'cash', amountFils: 50_000 });
    at('2027-02-02', '10:00');
    await expense('2027-02-02', 10_000);
    at('2027-02-20', '15:00');
    const late = await expense('2027-02-18', 7_000, { note: 'typed late' });
    const feb = await report('2027-02-01', '2027-02-28');
    expect(feb.summary.openingFils).toBe(50_000);
    const d18 = feb.flow.days.find((d) => d.date === '2027-02-18')!;
    expect(d18.ops[0].op.key).toBe(opKey('expense', late.id));
    expect(d18.ops[0].op.time).toBeUndefined();
    expect(d18.untimed).toBe(1);
    expect(feb.flow.days.find((d) => d.date === '2027-02-02')!.ops[0].op.time).toBe('10:00');
    expect(feb.summary.closingFils).toBe(33_000);
    const custom = await report('2027-01-31', '2027-02-02');
    expect([custom.summary.openingFils, custom.summary.closingFils]).toEqual([50_000, 40_000]);
    const jan = await report('2027-01-01', '2027-01-31');
    expect(jan.summary.closingFils).toBe(feb.summary.openingFils);
  });
});

describe('records changed and deleted', () => {
  it('the change log keeps what was added, changed and deleted; the report follows', async () => {
    at('2027-02-09', '10:00');
    const e = await expense('2027-02-09', 20_000, { note: 'Filters' });
    at('2027-02-09', '11:00');
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 18_000 });
    at('2027-02-09', '12:00');
    const removed = await removeEntry({ source: 'expense', id: e.id });
    await moneyLogSettled();
    let data = await loadFinance();
    const mine = data.log.filter((r) => r.table === 'expenses' && r.recId === e.id);
    expect(mine.map((r) => r.act)).toEqual(['add', 'edit', 'delete']);
    expect(mine[1].was).toEqual({ amountFils: 20_000 });
    expect(mine[1].now).toEqual({ amountFils: 18_000 });
    expect(mine[2].was).toMatchObject({ amountFils: 18_000, note: 'Filters' });
    // The owner sees the change and the deletion — not the ordinary adding of the record.
    const seen = changesFor(data.log, { from: '2027-02-09', to: '2027-02-09' }, new Set()).filter((r) => r.recId === e.id);
    expect(seen.map((r) => r.act)).toEqual(['edit', 'delete']);
    // A record entered later than its own date is shown as such, with the period of its date — whenever it was typed.
    at('2027-02-12', '09:00');
    const typedLate = await expense('2027-02-10', 3_000, { note: 'Typed late' });
    await moneyLogSettled();
    const later = changesFor((await loadFinance()).log, { from: '2027-02-10', to: '2027-02-10' }, new Set());
    expect(later.map((r) => [r.recId, r.act])).toEqual([[typedLate.id, 'add']]);
    expect(changesFor((await loadFinance()).log, { from: '2027-02-12', to: '2027-02-12' }, new Set())).toHaveLength(0);
    at('2027-02-09', '12:00');
    expect(reportOf(data, { from: '2027-02-09', to: '2027-02-09' }).ops).toHaveLength(0);
    at('2027-02-09', '12:01');
    await restoreEntry(removed);
    await moneyLogSettled();
    data = await loadFinance();
    expect(data.log.filter((r) => r.table === 'expenses' && r.recId === e.id).map((r) => r.act)).toEqual(['add', 'edit', 'delete', 'add']);
    expect(reportOf(data, { from: '2027-02-09', to: '2027-02-09' }).summary.spentFils).toBe(18_000);
  });

  it('a receipt missing is said; a receipt attached is not', async () => {
    at('2027-02-09');
    await expense('2027-02-09', 5_000, { note: 'No paper' });
    await expense('2027-02-09', 6_000, { note: 'With paper', receipt: true });
    const r = await report('2027-02-09', '2027-02-09');
    expect(r.summary.noReceipt.map((o) => o.amountFils)).toEqual([5_000]);
  });
});
