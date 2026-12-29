import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { expenseTotal, type FinanceReport } from '../domain/financeReport';
import { loadDebtPayments } from './account';
import { payDebtTo, undoDebtPaid } from './debtPay';
import { companyDebtOf, loadCreditors, loadOwing } from './debts';
import { removeEntry, removeSplit, restoreEntry, updateEntry } from './entries';
import { loadFinance, reportOf } from './finance';
import { loadLedger, setOpeningBalances } from './ledger';
import { setOwedTo } from './lenders';
import { addExpense, cashState } from './money';
import { ensureSeed } from './seed';
import { addVoucher, buyFromVoucher, loadVouchers, payFromVoucher, payOver, takeFromVoucher, undoPayments, voucherFor, voucherStory } from './vouchers';

/*
 * Vouchers (v1.127): the owner's case — 1 200 owed to a shop, 1 700 paid by card, 500 of ours stay there, and the next purchase is paid
 * from them. The money goes once, every purchase is an expense once.
 */

const cat = async () => (await db.expenseCategories.where('code').equals('parts').first())!.id;
const today = dubaiDate();
const SHOP = { kind: 'supplier', id: 'shop', name: 'Al Noor Auto' } as const;
const cash = async () => (await cashState()).expected;
const left = async () => (await loadVouchers()).map((h) => [h.name, h.leftFils]);
const cardOut = async () => (await loadLedger()).entries.filter((e) => e.purse === 'card' && e.kind === 'out').reduce((s, e) => s + e.amountFils, 0);
const buy = async (amountFils: number) => ({ date: today, categoryId: await cat(), amountFils, vatFils: 0, vendor: 'Al Noor Auto', supplierId: 'shop', overLimitComment: 'test' });
const spent = async () => (await db.expenses.toArray()).reduce((s, e) => s + e.amountFils, 0);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(500_000, 0);
  await db.suppliers.add({ id: 'shop', name: 'Al Noor Auto', createdAt: new Date().toISOString() } as never);
});

/** 1 200 owed, 1 700 paid by card. */
async function overpaid() {
  const debt = await addExpense({ ...(await buy(120_000)), method: 'credit' });
  const paid = await payOver(SHOP, { amountFils: 170_000, method: 'card' });
  return { debt, paid };
}

describe('more paid than owed', () => {
  it('the debt closes, 500 stay at the shop; the card gave 1 700, the expense is 1 200', async () => {
    const { debt, paid } = await overpaid();
    expect(paid.map((p) => p.amountFils)).toEqual([120_000, 50_000]);
    expect((await companyDebtOf(debt.id))!.leftFils).toBe(0);
    expect(await left()).toEqual([['Al Noor Auto', 50_000]]);
    expect(await cardOut()).toBe(170_000);
    expect(await spent()).toBe(120_000);
    await undoPayments(paid);
    expect([await left(), await cardOut(), (await loadOwing()).owe]).toEqual([[], 0, 120_000]);
  });

  it('in cash — out of the cash box once; «Долги» in «Расход» does the same', async () => {
    await addExpense({ ...(await buy(120_000)), method: 'credit' });
    const paid = await payDebtTo({ to: SHOP, amountFils: 170_000, method: 'cash', asVoucher: true });
    expect([await cash(), await left()]).toEqual([330_000, [['Al Noor Auto', 50_000]]]);
    expect(await spent()).toBe(120_000);
    await undoDebtPaid(paid);
    expect([await cash(), await left()]).toEqual([500_000, []]);
  });
});

describe('the next purchase', () => {
  it('less than the voucher: nothing is paid, the rest stays', async () => {
    await overpaid();
    const e = await buyFromVoucher(await buy(30_000), 30_000, []);
    expect((await companyDebtOf(e.id))!.leftFils).toBe(0);
    expect(await left()).toEqual([['Al Noor Auto', 20_000]]);
    expect([await cardOut(), await spent(), (await loadOwing()).owe]).toEqual([170_000, 150_000, 0]);
    expect((await loadLedger()).entries.find((x) => x.id === e.id)).toMatchObject({ purse: 'credit', leftFils: 0, vouchers: [{ date: today, fils: 30_000 }] });
    await removeEntry({ source: 'expense', id: e.id });
    expect(await left()).toEqual([['Al Noor Auto', 50_000]]);
  });

  it('more than the voucher: 500 from it, 300 in cash — or left on credit', async () => {
    await overpaid();
    const e = await buyFromVoucher(await buy(80_000), 50_000, [{ method: 'cash', amountFils: 30_000 }]);
    expect([await left(), await cash(), (await loadOwing()).owe, await spent()]).toEqual([[], 470_000, 0, 200_000]);
    await removeSplit(e.splitId!);
    expect([await left(), await cash()]).toEqual([[['Al Noor Auto', 50_000]], 500_000]);
    const c = await buyFromVoucher(await buy(80_000), 50_000, [{ method: 'credit', amountFils: 30_000 }]);
    expect([(await companyDebtOf(c.id))!.leftFils, await left(), await db.expenses.count()]).toEqual([30_000, [], 2]);
  });

  it('more than the shop keeps — refused, nothing is written', async () => {
    await overpaid();
    await expect(buyFromVoucher(await buy(80_000), 80_000, [])).rejects.toMatchObject({ code: 'err.voucherNone' });
    expect([await db.expenses.count(), await left()]).toEqual([1, [['Al Noor Auto', 50_000]]]);
  });

  it('a debt set off by the voucher; another shop’s voucher does not pay it', async () => {
    await addVoucher({ to: SHOP, amountFils: 50_000, method: 'card' });
    const e = await addExpense({ ...(await buy(80_000)), method: 'credit' });
    const other = await addExpense({ ...(await buy(10_000)), vendor: 'Star Spares', supplierId: undefined, method: 'credit' });
    await expect(takeFromVoucher([other.id])).rejects.toMatchObject({ code: 'err.voucherNone' });
    const took = await takeFromVoucher([e.id]);
    expect([(await companyDebtOf(e.id))!.leftFils, await left()]).toEqual([30_000, []]);
    expect((await loadCreditors()).creditors.map((c) => [c.name, c.leftFils])).toEqual([['Al Noor Auto', 30_000], ['Star Spares', 10_000]]);
    await undoPayments(took);
    expect([(await companyDebtOf(e.id))!.leftFils, await left()]).toEqual([80_000, [['Al Noor Auto', 50_000]]]);
  });

  it('a scanned receipt written as cash: paid from the voucher, the cash is back; «Отменить» — as it was', async () => {
    await overpaid();
    const e = await addExpense({ ...(await buy(40_000)), method: 'cash' });
    expect(await cash()).toBe(460_000);
    expect(await voucherFor(e.id)).toMatchObject({ canFils: 40_000, leftFils: 50_000 });
    const undo = await payFromVoucher(e.id);
    expect([await cash(), await left()]).toEqual([500_000, [['Al Noor Auto', 10_000]]]);
    await undo();
    expect([await cash(), await left(), (await db.expenses.get(e.id))!.method]).toEqual([460_000, [['Al Noor Auto', 50_000]], 'cash']);
  });
});

describe('put right later', () => {
  it('the voucher deleted: what was paid from it is owed again; «Отменить» brings both back', async () => {
    const { paid } = await overpaid();
    const e = await buyFromVoucher(await buy(30_000), 30_000, []);
    const v = paid[1].id;
    expect(await voucherStory(v)).toMatchObject({ leftFils: 20_000, uses: [{ expense: { id: e.id } }] });
    const gone = await removeEntry({ source: 'credit', id: v });
    expect([(await companyDebtOf(e.id))!.leftFils, await left(), await cardOut()]).toEqual([30_000, [], 120_000]);
    await restoreEntry(gone);
    expect([(await companyDebtOf(e.id))!.leftFils, await left(), await cardOut()]).toEqual([0, [['Al Noor Auto', 20_000]], 170_000]);
  });

  it('its sum — not under what was spent; its way moves the money; what was paid from it is not edited', async () => {
    const { paid } = await overpaid();
    const e = await buyFromVoucher(await buy(30_000), 30_000, []);
    const v = { source: 'credit', id: paid[1].id } as const;
    await expect(updateEntry(v, { amountFils: 20_000 })).rejects.toMatchObject({ code: 'err.voucherSpent' });
    await updateEntry(v, { amountFils: 60_000, method: 'cash' });
    expect([await left(), await cash()]).toEqual([[['Al Noor Auto', 30_000]], 440_000]);
    const use = (await db.creditPayments.where('expenseId').equals(e.id).first())!;
    await expect(updateEntry({ source: 'credit', id: use.id }, { method: 'cash' })).rejects.toMatchObject({ code: 'err.notFound' });
    await expect(setOwedTo(e.id, { kind: 'new', name: 'Rashid' })).rejects.toMatchObject({ code: 'err.voucherShop' });
  });

  it('a purchase deleted and brought back after its voucher was spent elsewhere — owed, the voucher not spent twice', async () => {
    await overpaid();
    const a = await buyFromVoucher(await buy(50_000), 50_000, []);
    const gone = await removeEntry({ source: 'expense', id: a.id });
    await buyFromVoucher(await buy(40_000), 40_000, []);
    await restoreEntry(gone);
    expect([(await companyDebtOf(a.id))!.leftFils, await left()]).toEqual([50_000, [['Al Noor Auto', 10_000]]]);
  });
});

describe('the reports', () => {
  it('every purchase counted once, nothing owed that the voucher paid', async () => {
    await overpaid();
    await buyFromVoucher(await buy(80_000), 50_000, [{ method: 'credit', amountFils: 30_000 }]);
    const r: FinanceReport = reportOf(await loadFinance(), { from: today, to: today });
    expect(r.credit).toMatchObject({ takenFils: 200_000, repaidFils: 170_000, outstandingFils: 30_000, unheldFils: 0 });
    expect(r.credit.creditors.map((c) => [c.name, c.leftFils])).toEqual([['Al Noor Auto', 30_000]]);
    expect(expenseTotal(r.ops.filter((o) => o.kind === 'out')).fils).toBe(200_000);
    expect(r.spend.reduce((s, c) => s + c.fils, 0)).toBe(200_000);
    const pays = await loadDebtPayments('owe', today, today);
    expect(pays.rows.map((x) => [x.amountFils, !!x.voucher]).sort()).toEqual([[120_000, false], [50_000, true]]);
  });
});
