import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { DEBTS_CATEGORY_ID, DEBTS_CODE } from '../domain/debtPay';
import { openCreditors, owedToPick, payDebtTo, undoDebtPaid } from './debtPay';
import { companyDebtOf, loadCreditors, payCredit, paySupplier } from './debts';
import { removeEntry, restoreEntry } from './entries';
import { loadLedger, setOpeningBalances } from './ledger';
import { addExpense, cashState } from './money';
import { paidSignatureOf, signPaidLater } from './paidSign';
import { ensureSeed } from './seed';

/*
 * A debt given back (v1.61): «Долги» in «Расход» — whom, his debt kept by the app paid first, what is over it an expense of
 * «Долги»; the receiver's signature under each record, never required.
 */

const sig = () => new Blob(['signature'], { type: 'image/png' });
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const cashNow = async () => (await cashState()).expected;
const today = dubaiDate();

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(500_000, 0);
});

/** 1 000 AED owed to Ahmed (he paid for parts) and 400 to the shop Al Noor. */
async function owed() {
  const parts = await cat('parts');
  const a = await addExpense({ date: '2026-11-10', categoryId: parts, amountFils: 100_000, vatFils: 0, vendor: 'Tyre Shop', method: 'credit', owedTo: { kind: 'new', name: 'Ahmed', phone: '050 111 2233' } });
  const s = await addExpense({ date: '2026-11-11', categoryId: parts, amountFils: 40_000, vatFils: 0, vendor: 'Al Noor Auto', method: 'credit', owedTo: { kind: 'seller', name: 'Al Noor Auto' } });
  const ahmed = (await db.lenders.toArray())[0];
  return { a, s, ahmed };
}

describe('the category «Долги»', () => {
  it('is seeded once, with the same id on every device', async () => {
    const all = await db.expenseCategories.where('code').equals(DEBTS_CODE).toArray();
    expect(all).toMatchObject([{ id: DEBTS_CATEGORY_ID, nameRu: 'Долги', nameEn: 'Debts', active: true }]);
    await ensureSeed();
    expect(await db.expenseCategories.where('code').equals(DEBTS_CODE).count()).toBe(1);
  });

  it('comes to an install from before it — and one synced in from another device is not added twice', async () => {
    await db.expenseCategories.delete(DEBTS_CATEGORY_ID);
    await ensureSeed();
    expect(await db.expenseCategories.get(DEBTS_CATEGORY_ID)).toBeTruthy();
    expect(await db.expenseCategories.where('code').equals(DEBTS_CODE).count()).toBe(1);
  });
});

describe('a debt nobody wrote down', () => {
  it('to a new person: an expense of «Долги» paid to him, the cash out, his signature under it', async () => {
    const before = await cashNow();
    const paid = await payDebtTo({ to: { kind: 'new', name: 'Rashid', phone: '050 222 3344' }, amountFils: 50_000, method: 'cash', note: 'loan', signature: sig() });
    expect(paid.payments).toEqual([]);
    expect(paid.expense).toMatchObject({ categoryId: DEBTS_CATEGORY_ID, amountFils: 50_000, method: 'cash', note: 'loan', date: today });
    const rashid = (await db.lenders.toArray()).find((l) => l.name === 'Rashid')!;
    expect(rashid.phone).toBe('+971502223344');
    expect(paid.expense!.lenderId).toBe(rashid.id);
    expect(await cashNow()).toBe(before - 50_000);
    expect(await paidSignatureOf(paid.expense!.id)).toMatchObject({ ownerType: 'expense', slot: 'signature', kind: 'signature' });
    // The book's line names him; «Мы должны» has nothing of it (paid at once).
    const line = (await loadLedger()).entries.find((e) => e.id === paid.expense!.id)!;
    expect(line).toMatchObject({ owedTo: 'Rashid', purse: 'cash', kind: 'out' });
    expect((await loadCreditors()).creditors).toEqual([]);
  });

  it('without a signature — nothing asked, nothing under it', async () => {
    const paid = await payDebtTo({ to: { kind: 'seller', name: 'Rashid Auto' }, amountFils: 10_000, method: 'transfer' });
    expect(paid.expense).toMatchObject({ vendor: 'Rashid Auto', method: 'transfer' });
    expect(paid.expense!.lenderId).toBeUndefined();
    expect(await paidSignatureOf(paid.expense!.id)).toBeUndefined();
  });

  it('a day after today is refused; no sum — refused', async () => {
    await expect(payDebtTo({ to: { kind: 'new', name: 'Rashid' }, amountFils: 10_000, method: 'cash', date: '2999-01-01' })).rejects.toThrow();
    await expect(payDebtTo({ to: { kind: 'new', name: 'Rashid' }, amountFils: 0, method: 'cash' })).rejects.toThrow();
    expect(await db.expenses.where('categoryId').equals(DEBTS_CATEGORY_ID).count()).toBe(0);
  });
});

describe('a debt the app keeps («Мы должны»)', () => {
  it('is found by the person picked — and by his name typed anew, never a second man', async () => {
    const { ahmed } = await owed();
    expect(await owedToPick({ kind: 'lender', id: ahmed.id, name: 'Ahmed' })).toMatchObject({ name: 'Ahmed', leftFils: 100_000 });
    expect(await owedToPick({ kind: 'new', name: ' ahmed ' })).toMatchObject({ leftFils: 100_000 });
    expect(await owedToPick({ kind: 'new', name: 'Omar' })).toBeUndefined();
    expect(await owedToPick({ kind: 'seller', name: 'AL NOOR AUTO' })).toMatchObject({ leftFils: 40_000 });
    expect((await openCreditors()).map((o) => [o.pick.name, o.leftFils])).toEqual([
      ['Ahmed', 100_000],
      ['Al Noor Auto', 40_000],
    ]);
  });

  it('a part of it: his credit is paid (not a second expense), the rest stays owed', async () => {
    const { a, ahmed } = await owed();
    const before = await cashNow();
    const paid = await payDebtTo({ to: { kind: 'lender', id: ahmed.id, name: 'Ahmed' }, amountFils: 30_000, method: 'cash', signature: sig() });
    expect(paid.expense).toBeUndefined();
    expect(paid.payments.map((p) => [p.expenseId, p.amountFils])).toEqual([[a.id, 30_000]]);
    expect((await companyDebtOf(a.id))!.leftFils).toBe(70_000);
    expect(await cashNow()).toBe(before - 30_000);
    expect(await paidSignatureOf(paid.payments[0].id)).toMatchObject({ ownerType: 'credit', slot: 'signature' });
    expect(await db.expenses.where('categoryId').equals(DEBTS_CATEGORY_ID).count()).toBe(0);
  });

  it('more than it: the debt closes, what is over is an expense of «Долги» to him — each signed', async () => {
    const { a, ahmed } = await owed();
    const before = await cashNow();
    const paid = await payDebtTo({ to: { kind: 'new', name: 'Ahmed' }, amountFils: 120_000, method: 'cash', signature: sig() });
    expect(paid.payments.map((p) => p.amountFils)).toEqual([100_000]);
    expect((await companyDebtOf(a.id))!.leftFils).toBe(0);
    expect(paid.expense).toMatchObject({ categoryId: DEBTS_CATEGORY_ID, amountFils: 20_000, lenderId: ahmed.id });
    expect(await cashNow()).toBe(before - 120_000);
    expect(await paidSignatureOf(paid.payments[0].id)).toBeTruthy();
    expect(await paidSignatureOf(paid.expense!.id)).toBeTruthy();
    expect(await db.lenders.count()).toBe(1);
    // «Отменить» — all of it: the debt owed again, the cash back, the signatures gone with their records.
    await undoDebtPaid(paid);
    expect((await companyDebtOf(a.id))!.leftFils).toBe(100_000);
    expect(await cashNow()).toBe(before);
    expect(await db.expenses.where('categoryId').equals(DEBTS_CATEGORY_ID).count()).toBe(0);
    expect(await db.media.filter((m) => m.slot === 'signature').count()).toBe(0);
  });
});

describe('the receiver signs a payment of «Мы должны»', () => {
  it('one sum over two credits: a copy under each payment; a payment deleted takes its own, «Отменить» brings it back', async () => {
    const parts = await cat('parts');
    const x = await addExpense({ date: '2026-11-01', categoryId: parts, amountFils: 20_000, vatFils: 0, method: 'credit', owedTo: { kind: 'new', name: 'Salem' } });
    const y = await addExpense({ date: '2026-11-02', categoryId: parts, amountFils: 30_000, vatFils: 0, method: 'credit', owedTo: { kind: 'new', name: 'Salem' } });
    const paid = await paySupplier([x.id, y.id], { amountFils: 40_000, method: 'cash', signature: sig() });
    expect(paid.map((p) => p.amountFils)).toEqual([20_000, 20_000]);
    for (const p of paid) expect(await paidSignatureOf(p.id)).toMatchObject({ ownerType: 'credit', ownerId: p.id });
    const removed = await removeEntry({ source: 'credit', id: paid[0].id });
    expect(await paidSignatureOf(paid[0].id)).toBeUndefined();
    expect(await paidSignatureOf(paid[1].id)).toBeTruthy();
    await restoreEntry(removed);
    expect(await paidSignatureOf(paid[0].id)).toBeTruthy();
  });

  it('a payment without one is signed later — once', async () => {
    const parts = await cat('parts');
    const x = await addExpense({ date: '2026-11-01', categoryId: parts, amountFils: 20_000, vatFils: 0, method: 'credit', owedTo: { kind: 'new', name: 'Salem' } });
    const p = await payCredit(x.id, { amountFils: 5_000, method: 'cash' });
    expect(await paidSignatureOf(p.id)).toBeUndefined();
    await signPaidLater('credit', p.id, sig());
    const first = await paidSignatureOf(p.id);
    expect(first).toBeTruthy();
    await signPaidLater('credit', p.id, sig());
    expect(await db.media.where('ownerId').equals(p.id).filter((m) => m.slot === 'signature').count()).toBe(1);
    await expect(signPaidLater('expense', 'nothing', sig())).rejects.toThrow();
  });
});
