import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { knowsPaper, paperMarks } from '../domain/receipt';
import { setExpenseSeller, undoExpenseSeller } from './expenseSeller';
import { setOwedTo } from './lenders';
import { setOpeningBalances } from './ledger';
import { addExpense } from './money';
import { ensureSeed } from './seed';

// Made-up sellers and numbers: no real supplier, TRN or paper here.
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const supplier = async (name: string, notes?: string, createdAt = new Date().toISOString()) => {
  const id = uid();
  await db.suppliers.add({ id, name, notes, createdAt });
  return id;
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('a paper’s marks in a supplier’s notes', () => {
  it('the TRN and the e-mail come apart from the rest, each line kept a line', () => {
    expect(paperMarks('TRN 100111222333003 · sales@example-parts.ae')).toEqual({ marks: ['TRN 100111222333003', 'sales@example-parts.ae'], rest: '' });
    expect(paperMarks('Ask for Ravi\nTRN 1001 1122 2333 003 · open till 9')).toEqual({ marks: ['TRN 1001 1122 2333 003'], rest: 'Ask for Ravi\nopen till 9' });
    expect(paperMarks(undefined)).toEqual({ marks: [], rest: '' });
    expect(knowsPaper('TRN: 100 111 222 333 003')).toBe(true);
    expect(knowsPaper('Ask for Ravi')).toBe(false);
  });
});

describe('the seller of an expense put right by hand (v1.26.1, ZIP 02/12 #32)', () => {
  it('a receipt’s misread seller: the right one is the seller, gets the paper’s marks, the wrong one goes off the lists; «Отменить» puts it all back', async () => {
    const right = await supplier('Example Spare Parts LLC', undefined, '2026-01-01T00:00:00.000Z');
    // The scan added the misread one with the paper's TRN, and the expense under it, in the same moment.
    const wrong = await supplier('EXAMPLE SPAIR PARTZ', 'TRN 100111222333003');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 50_000, vatFils: 0, vendor: 'EXAMPLE SPAIR PARTZ', supplierId: wrong, method: 'card' });
    const back = (await setExpenseSeller(e.id, right))!;
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor]).toEqual([right, 'Example Spare Parts LLC']);
    expect((await db.suppliers.get(right))!.notes).toBe('TRN 100111222333003');
    expect((await db.suppliers.get(wrong))!.notes).toBeUndefined();
    expect((await db.suppliers.get(wrong))!.archivedAt).toBeTruthy();
    // The same one again — nothing.
    expect(await setExpenseSeller(e.id, right)).toBeUndefined();
    await undoExpenseSeller(back);
    const was = (await db.expenses.get(e.id))!;
    expect([was.supplierId, was.vendor]).toEqual([wrong, 'EXAMPLE SPAIR PARTZ']);
    expect((await db.suppliers.get(right))!.notes).toBeUndefined();
    expect((await db.suppliers.get(wrong))!.notes).toBe('TRN 100111222333003');
    expect((await db.suppliers.get(wrong))!.archivedAt).toBeUndefined();
  });

  it('a supplier of the base from before: only the expense changes — his notes stay, he stays on the lists', async () => {
    const old = await supplier('Old Parts Trading', 'TRN 100999888777003', '2026-01-01T00:00:00.000Z');
    const other = await supplier('Other Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 20_000, vatFils: 0, vendor: 'Old Parts Trading', supplierId: old, method: 'cash' });
    await setExpenseSeller(e.id, other);
    expect([(await db.suppliers.get(old))!.notes, (await db.suppliers.get(old))!.archivedAt]).toEqual(['TRN 100999888777003', undefined]);
    expect((await db.suppliers.get(other))!.notes).toBeUndefined();
  });

  it('the misread one with something else of the garage’s stays on the lists; the right one with a TRN of his own keeps only his', async () => {
    const right = await supplier('Right Parts', 'TRN 100555444333003', '2026-01-01T00:00:00.000Z');
    const wrong = await supplier('Rite Partz', 'TRN 100111222333003');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Rite Partz', supplierId: wrong, method: 'card' });
    await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 5_000, vatFils: 0, vendor: 'Rite Partz', supplierId: wrong, method: 'card' });
    await setExpenseSeller(e.id, right);
    expect((await db.suppliers.get(right))!.notes).toBe('TRN 100555444333003');
    expect([(await db.suppliers.get(wrong))!.notes, (await db.suppliers.get(wrong))!.archivedAt]).toEqual(['TRN 100111222333003', undefined]);
  });

  it('no supplier: the seller is taken off the expense', async () => {
    const s = await supplier('Some Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Some Parts', supplierId: s, method: 'cash' });
    const back = (await setExpenseSeller(e.id, undefined))!;
    expect(back.now).toBeUndefined();
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor]).toEqual([undefined, undefined]);
  });

  it('on credit, a supplier picked as the one owed is the seller — his name, not the misread one', async () => {
    const wrong = await supplier('Misread Name', undefined, '2026-01-01T00:00:00.000Z');
    const right = await supplier('Real Name Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Misread Name', supplierId: wrong, method: 'credit' });
    await setOwedTo(e.id, { kind: 'supplier', id: right, name: 'Real Name Parts' });
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor]).toEqual([right, 'Real Name Parts']);
  });
});
