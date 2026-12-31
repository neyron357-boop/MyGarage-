import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { GarageDB, setDb, uid } from '../db/db';
import { dubaiDate, shiftDay } from '../domain/dates';
import { setOpeningBalances } from './ledger';
import { addExpense, cashBoxFor, closeCashDay } from './money';
import { ensureSeed } from './seed';
import { loadCatStats } from './expenseCats';
import { catBySum } from '../domain/expenseCats';
import { db } from '../db/db';

/* v1.147 — «в кассе останется …» in the expense's sheet, and the sums it learns from. */
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const today = dubaiDate();
const spend = async (aed: number, ago: number, code = 'tools') => addExpense({ date: shiftDay(today, -ago), categoryId: await cat(code), amountFils: aed * 100, vatFils: 0, method: 'cash', note: '' });

describe('the cash an entry is taken from', () => {
  beforeEach(async () => {
    setDb(new GarageDB(`cashbox-${uid()}`));
    await ensureSeed();
  });
  it('the box as it is; nobody gave it a start and it is below zero — not known', async () => {
    await spend(50, 0);
    expect(await cashBoxFor(today)).toBeUndefined();
    await setOpeningBalances(100000, 0);
    expect(await cashBoxFor(today)).toBe(95000);
    await spend(2000, 0, 'rent');
    expect(await cashBoxFor(today)).toBe(-105000);
  });
  it('a day counted already does not take from the box of now', async () => {
    await setOpeningBalances(100000, 0);
    await closeCashDay(100000);
    expect(await cashBoxFor(shiftDay(today, -1))).toBeUndefined();
    expect(await cashBoxFor(today)).toBe(100000);
  });
  it('the sums told by the base', async () => {
    for (const ago of [1, 3, 8]) await spend(60, ago);
    expect(catBySum((await loadCatStats()).sums, 6000)).toBe(await cat('tools'));
    await spend(60, 9, 'consumables');
    expect(catBySum((await loadCatStats()).sums, 6000)).toBeUndefined();
  });
});
