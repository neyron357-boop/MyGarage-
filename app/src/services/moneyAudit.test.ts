import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { sameReceipt } from '../domain/receipt';
import { removeEntry, removeSplit } from './entries';
import { setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, cashState, closeCashDay } from './money';
import { ensureSeed } from './seed';

/*
 * v1.18.3 — the stress audit of 30/11, block Д (money): an expense paid in parts taken back whole (Д10), a cash movement
 * and a day's close taken back (Д12, Д15), the same receipt twice (Д8). Made-up sums and sellers.
 */

const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('Д10: an expense in parts — «Отменить» takes every part', () => {
  it('cash and credit parts go, the cash box is as before', async () => {
    const before = (await cashState()).expected;
    const ex = await addExpense({
      date: new Date().toISOString().slice(0, 10),
      categoryId: await cat('parts'),
      amountFils: 30_000,
      vatFils: 0,
      method: 'cash',
      parts: [
        { method: 'cash', amountFils: 10_000 },
        { method: 'credit', amountFils: 20_000 },
      ],
      owedTo: { kind: 'seller', name: 'Made Up Spares' },
      vendor: 'Made Up Spares',
    });
    expect(await db.expenses.count()).toBe(2);
    expect((await cashState()).expected).toBe(before - 10_000);
    await removeSplit(ex.splitId!);
    expect(await db.expenses.count()).toBe(0);
    expect((await cashState()).expected).toBe(before);
  });
});

describe('Д12, Д15: the cash box', () => {
  it('a movement put in is taken back by its id', async () => {
    const before = (await cashState()).expected;
    const id = await addCashMovement({ direction: 'in', amountFils: 5_000, reason: 'adjustment', note: 'test' });
    expect((await cashState()).expected).toBe(before + 5_000);
    await removeEntry({ source: 'movement', id });
    expect((await cashState()).expected).toBe(before);
  });
  it('a day closed is open again', async () => {
    const st = await cashState();
    const c = await closeCashDay(st.expected);
    expect(await db.cashClosings.count()).toBe(1);
    await removeEntry({ source: 'closing', id: c.id });
    expect(await db.cashClosings.count()).toBe(0);
  });
});

describe('Д8: the same paper twice', () => {
  const a = { date: '2026-11-30', amountFils: 52_500, vendor: 'Al Noor Auto Spare Parts', note: '#1234' };
  it('the same number, day and sum', () => expect(sameReceipt(a, { ...a, vendor: 'AL NOOR AUTO SPARE PARTS LLC' })).toBe(true));
  it('another number — another paper', () => expect(sameReceipt(a, { ...a, note: '#1235' })).toBe(false));
  it('another sum or day — another paper', () => {
    expect(sameReceipt(a, { ...a, amountFils: 52_400 })).toBe(false);
    expect(sameReceipt({ ...a, note: '' }, { ...a, note: '', date: '2026-11-29' })).toBe(false);
  });
  it('v1.136: the number, the sum and the shop the same — the same paper, its day read differently', () => {
    expect(sameReceipt(a, { ...a, date: '2026-11-29' })).toBe(true);
    expect(sameReceipt(a, { ...a, date: '2026-12-20', vendor: 'AL NOOR AUTO SPARE PARTS LLC' })).toBe(true);
    // another day needs all three: another shop, a shop not read, a short number, half a year — not enough
    expect(sameReceipt(a, { ...a, date: '2026-11-29', vendor: 'Gulf Tyres' })).toBe(false);
    expect(sameReceipt(a, { ...a, date: '2026-11-29', vendor: undefined })).toBe(false);
    expect(sameReceipt({ ...a, note: '#12' }, { ...a, note: '#12', date: '2026-11-29' })).toBe(false);
    expect(sameReceipt(a, { ...a, date: '2026-05-01' })).toBe(false);
    expect(sameReceipt(a, { ...a, note: '#1235', date: '2026-11-29' })).toBe(false);
  });
  it('no numbers: the seller decides', () => {
    expect(sameReceipt({ ...a, note: '' }, { ...a, note: '' })).toBe(true);
    expect(sameReceipt({ ...a, note: '' }, { ...a, note: '', vendor: 'Gulf Tyres' })).toBe(false);
  });
});
