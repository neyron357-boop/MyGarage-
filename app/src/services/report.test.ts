import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { moneyLogSettled } from '../db/moneyLog';
import { dubaiDate, forgetLastNow, formatMoment } from '../domain/dates';
import { removeEntry, restoreEntry, updateEntry, writtenAtOfEntry } from './entries';
import { loadFinance, reportOf, saveOwner, setOpType } from './finance';
import { addIncome, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { loadReportRecords, reportFor } from './report';
import { addItem } from './estimate';
import { ensureSeed } from './seed';
import { addOwnerCategory } from '../testGarage';

/*
 * v1.115, the owner's notes №134 and №136 on invented days: the net profit — every job and every expense, without the owner's own money —
 * and the moment an operation was written down, which nothing moves.
 */
const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const expense = async (date: string, fils: number, code = 'rent', note = 'test') => addExpense({ date, categoryId: await cat(code), amountFils: fils, vatFils: 0, method: 'cash', note, overLimitComment: 'test' });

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
  setDb(new GarageDB(`report-${uid()}`));
  await ensureSeed();
  await addOwnerCategory();
  await setOpeningBalances(0, 0);
});

const net = async (from = '2027-02-01', to = '2027-02-28') => reportFor(await loadReportRecords(), from, to);

describe('the net profit (№134)', () => {
  it('a job’s money less its costs — once it is paid; the owner’s money is not earned — by his rule, by hand, not by a guess', async () => {
    at('2027-02-10');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 100000 });
    await quickInvoice(o.id);
    // v1.117: not paid — not in the profit, whatever the invoice says.
    expect([(await net()).received, (await net()).net]).toEqual([0, 0]);
    await addPayment(o.id, { kind: 'payment', amountFils: 105000, method: 'cash' });
    await expense('2027-02-11', 30000);
    await addIncome({ date: '2027-02-12', category: 'c_oscar', amountFils: 500000, method: 'cash' });
    const back = await expense('2027-02-13', 200000, 'other', 'to Oscar');
    // Nobody said who the owner is: his money is not known yet — it stands in «other income», as before.
    expect((await net()).otherIncome).toBe(500000);
    await saveOwner({ name: 'Oscar', categories: ['c_oscar'] });
    let r = await net();
    expect([r.received, r.otherIncome, r.expensesGross]).toEqual([105000, 0, 230000]);
    // «to Oscar» only looks like money handed back to him: until a person says so, it is an expense.
    await setOpType(`expense:${back.id}`, 'cash_returned_to_owner');
    r = await net();
    expect([r.expensesGross, r.net, r.result]).toEqual([30000, 105000, 105000 - 30000]);
    const rentDay = await net('2027-02-11', '2027-02-11');
    expect([rentDay.net, rentDay.result]).toEqual([0, -30000]);
  });
});

describe('when it was written down (№136)', () => {
  it('an expense of an earlier day keeps the moment it was typed, whatever is changed — and says so in the tracker', async () => {
    at('2027-02-20', '19:45');
    const e = await expense('2027-02-05', 30000);
    const written = e.createdAt;
    expect(formatMoment(written)).toMatch(/^20\/02\/2027 · 19:45:\d\d$/);
    at('2027-02-22', '09:00');
    await updateEntry({ source: 'expense', id: e.id }, { date: '2027-02-07', amountFils: 40000 });
    expect(await writtenAtOfEntry({ source: 'expense', id: e.id })).toBe(written);
    // Not even a direct change of the record moves it.
    await db.expenses.update(e.id, { createdAt: '2027-02-07T05:00:00.000Z', note: 'changed' });
    expect(await db.expenses.get(e.id)).toMatchObject({ createdAt: written, note: 'changed' });
    const back = await removeEntry({ source: 'expense', id: e.id });
    await restoreEntry(back);
    expect(await writtenAtOfEntry({ source: 'expense', id: e.id })).toBe(written);
    const op = reportOf(await loadFinance(), { from: '2027-02-01', to: '2027-02-28' }).ops.find((o) => o.key === `expense:${e.id}`)!;
    expect([op.date, op.time, op.writtenAt]).toEqual(['2027-02-07', undefined, written]);
  });

  it('a job’s payment and a cash movement moved to another day and back — the first moment', async () => {
    at('2027-02-10', '11:00');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '22222' }, make: 'Toyota', model: 'Camry', name: 'Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    const p = await addPayment(o.id, { kind: 'prepayment', amountFils: 20000, method: 'cash' });
    const m = await addCashMovement({ direction: 'in', amountFils: 5000, reason: 'other', note: 'test' });
    const first = { p: (await writtenAtOfEntry({ source: 'payment', id: p.id }))!, m: (await writtenAtOfEntry({ source: 'movement', id: m }))! };
    expect(dubaiDate(first.p)).toBe('2027-02-10');
    for (const [day, to] of [['2027-02-11', '2027-02-03'], ['2027-02-12', '2027-02-12'], ['2027-02-14', '2027-02-09']]) {
      at(day, '15:00');
      await updateEntry({ source: 'payment', id: p.id }, { date: to });
      await updateEntry({ source: 'movement', id: m }, { date: to });
      expect(await writtenAtOfEntry({ source: 'payment', id: p.id }), day).toBe(first.p);
      expect(await writtenAtOfEntry({ source: 'movement', id: m }), day).toBe(first.m);
    }
    expect((await loadFinance()).ops.find((x) => x.key === `movement:${m}`)).toMatchObject({ date: '2027-02-09', writtenAt: first.m });
  });

  it('a cash movement moved to an earlier day before v1.115 — the moment of the change log, not the day it was given', async () => {
    at('2027-02-20', '19:45');
    const id = await addCashMovement({ direction: 'out', amountFils: 5_000, reason: 'other', note: 'Tea' });
    await moneyLogSettled();
    const typed = (await db.cashMovements.get(id))!.at;
    at('2027-02-20', '19:50');
    // As v1.114 moved it: only `at`.
    await db.cashMovements.update(id, { at: '2027-02-05T15:45:00.000Z' });
    await moneyLogSettled();
    const ref = { source: 'movement' as const, id };
    expect(dubaiDate((await writtenAtOfEntry(ref))!)).toBe('2027-02-20');
    // …and one older than the log: the first change of its time says what it was.
    await db.moneyLog.where('rec').equals(`cashMovements:${id}`).filter((r) => r.act === 'add').delete();
    expect(await writtenAtOfEntry(ref)).toBe(typed);
    at('2027-02-20', '19:55');
    await updateEntry(ref, { date: '2027-02-03' });
    expect(await writtenAtOfEntry(ref)).toBe(typed);
  });

  it('a payment that lost its moment before v1.115 — taken from the change log', async () => {
    at('2027-02-10', '11:00');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '33333' }, make: 'Toyota', model: 'Camry', name: 'Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    const p = await addPayment(o.id, { kind: 'prepayment', amountFils: 20000, method: 'cash' });
    await moneyLogSettled();
    const logged = (await db.moneyLog.where('rec').equals(`payments:${p.id}`).first())!.at;
    // As the old code left it: the moment of the move in place of the moment it was typed.
    await db.payments.update(p.id, { typedAt: '2027-02-15T08:00:00.000Z' });
    expect((await db.payments.get(p.id))!.writtenAt).toBeUndefined();
    expect(await writtenAtOfEntry({ source: 'payment', id: p.id })).toBe(logged);
  });
});
