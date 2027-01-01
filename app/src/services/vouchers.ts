import { db, uid } from '../db/db';
import { dubaiDate, nowIso } from '../domain/dates';
import { creditorOfPick, debtSplit } from '../domain/debtPay';
import { creditSince, groupCredits, owedIndex, owedToOf } from '../domain/debts';
import type { OwedPick } from '../domain/lenders';
import type { CreditPayment, Expense } from '../domain/types';
import { takeVouchers, voucherHolders, type VoucherHolder } from '../domain/voucher';
import { placeInDay } from './cashDays';
import { companyDebtOf, loadCredits, payCreditsNow, type CompanyDebt, type CreditPayInput } from './debts';
import { removeEntry, removeSplit, restoreEntry, updateEntry } from './entries';
import { AppError } from './errors';
import { paidFields } from './lenders';
import { addExpense, type ExpenseInput } from './money';
import { signPaid } from './paidSign';
import { oneAtATime } from './serial';

/*
 * Vouchers (v1.127, domain/voucher.ts): the garage's money kept at a shop — written when more was paid than is owed, or by hand — and
 * the purchases paid from it. Every write is one step with an «Отменить» of its own.
 */

async function index() {
  const [suppliers, lenders] = await Promise.all([db.suppliers.toArray(), db.lenders.toArray()]);
  return { suppliers, lenders, idx: owedIndex(suppliers, lenders) };
}

/** The vouchers and what was taken from them (a handful: the garage's debts paid, whole). */
const voucherRecords = () => db.creditPayments.filter((p) => !!p.voucher || !!p.voucherId).toArray();

/** Who keeps the garage's money now. */
export async function loadVouchers(): Promise<VoucherHolder[]> {
  const list = await voucherRecords();
  return list.length ? voucherHolders(list, (await index()).idx) : [];
}

/** The key «Мы должны» and the vouchers know a shop by. */
export async function holderKeyOf(shop: Pick<Expense, 'supplierId' | 'vendor'>): Promise<string | undefined> {
  return owedToOf(shop, (await index()).idx)?.key;
}

export type VoucherInput = CreditPayInput & { to: OwedPick };

/** Our money given to a shop with no purchase yet: it goes now, by the way it is paid; not an expense. */
async function voucherNow(input: VoucherInput): Promise<CreditPayment> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  const date = input.date ?? dubaiDate();
  if (date > dubaiDate()) throw new AppError('err.futureDate');
  const now = nowIso();
  const movementId = uid();
  const p = await db.transaction('rw', db.creditPayments, db.cashMovements, db.lenders, async () => {
    const f = await paidFields(input.to);
    const voucher = { ...(f.lenderId ? { lenderId: f.lenderId } : {}), ...(f.supplierId ? { supplierId: f.supplierId } : {}), vendor: input.to.name.trim() };
    const rec: CreditPayment = { id: uid(), expenseId: '', voucher, method: input.method, amountFils: input.amountFils, date, paidAt: now, note: input.note?.trim() || undefined };
    await db.creditPayments.add(rec);
    if (rec.method === 'cash') await db.cashMovements.add({ id: movementId, at: now, direction: 'out', amountFils: rec.amountFils, reason: 'credit_payment', creditPaymentId: rec.id, note: [voucher.vendor, rec.note].filter(Boolean).join(' · ') });
    return rec;
  });
  if (p.method === 'cash' && p.date !== dubaiDate(now)) await placeInDay(`credit:${p.id}`, p.date, now, movementId);
  if (input.signature) await signPaid('credit', [p.id], input.signature);
  return p;
}

export const addVoucher = (input: VoucherInput): Promise<CreditPayment> => oneAtATime('credit', () => voucherNow(input));

/** Payments of credits, vouchers and what was taken from them — off, as operations of the book go; the last one first: each leaves all as it was before it. */
export async function undoPayments(list: readonly Pick<CreditPayment, 'id'>[]): Promise<void> {
  for (const p of [...list].reverse()) await removeEntry({ source: 'credit', id: p.id }).catch(() => undefined);
}

/**
 * One sum given to whom the garage owes: his debts first (`first` of them before the others), what is over them stays with him as a
 * voucher («должны были 1200, заплатили 1700 — 500 наших у магазина»). For a service already inside `oneAtATime('credit')`.
 */
export async function payOverNow(to: OwedPick, input: CreditPayInput & { first?: string[] }): Promise<CreditPayment[]> {
  const { suppliers, lenders, idx } = await index();
  const c = creditorOfPick(to, groupCredits(await loadCredits(), suppliers, lenders).creditors, lenders, idx);
  const { toCreditsFils, restFils } = debtSplit(input.amountFils, c?.leftFils ?? 0);
  const done = toCreditsFils > 0 ? await payCreditsNow(c!.credits.map((d) => d.expense.id), { ...input, amountFils: toCreditsFils }) : [];
  if (!restFils) return done;
  try {
    return [...done, await voucherNow({ ...input, to, amountFils: restFils })];
  } catch (e) {
    await undoPayments(done);
    throw e;
  }
}

export const payOver = (to: OwedPick, input: CreditPayInput & { first?: string[] }): Promise<CreditPayment[]> => oneAtATime('credit', () => payOverNow(to, input));

/** Debts paid from the vouchers of the one they are owed to — the oldest debt first; as much as there is of both. No money moves. */
async function takeNow(expenseIds: readonly string[], opts: { mostFils?: number; onDay?: boolean } = {}): Promise<CreditPayment[]> {
  const { idx } = await index();
  return db.transaction('rw', db.expenses, db.creditPayments, async () => {
    const debts = (await Promise.all(expenseIds.map((id) => companyDebtOf(id)))).filter((d): d is CompanyDebt => !!d && d.leftFils > 0);
    debts.sort((a, b) => creditSince(a.expense).localeCompare(creditSince(b.expense)));
    const holders = voucherHolders(await voucherRecords(), idx);
    const now = nowIso();
    const today = dubaiDate(now);
    const out: CreditPayment[] = [];
    const keys = new Set(debts.map((d) => owedToOf(d.expense, idx)?.key));
    let most = opts.mostFils ?? Infinity;
    for (const key of keys) {
      const h = holders.find((x) => x.key === key);
      if (!h) continue;
      for (const x of takeVouchers(debts.filter((d) => owedToOf(d.expense, idx)?.key === key).map((d) => ({ expenseId: d.expense.id, leftFils: d.leftFils })), h.vouchers, most)) {
        const from = h.vouchers.find((v) => v.payment.id === x.voucherId)!.payment;
        const day = debts.find((d) => d.expense.id === x.expenseId)!.expense.date;
        // A purchase paid from it at once — on the purchase's day (never before the voucher was there); a debt set off later — today.
        const date = !opts.onDay ? today : day > from.date ? day : from.date;
        out.push({ id: uid(), expenseId: x.expenseId, voucherId: x.voucherId, method: from.method, amountFils: x.amountFils, date, paidAt: now });
        most -= x.amountFils;
      }
    }
    if (!out.length) throw new AppError('err.voucherNone');
    await db.creditPayments.bulkAdd(out);
    return out;
  });
}

export const takeFromVoucher = (expenseIds: readonly string[]): Promise<CreditPayment[]> => oneAtATime('credit', () => takeNow(expenseIds));

/**
 * A purchase paid from the shop's voucher — `voucherFils` of it (all, or as much as the shop keeps); the rest — by `parts` (one way or
 * several). The part from the voucher is an expense on credit paid at once: one expense, counted once, no money moved again.
 */
export function buyFromVoucher(input: Omit<ExpenseInput, 'method' | 'parts'>, voucherFils: number, rest: NonNullable<ExpenseInput['parts']>): Promise<Expense> {
  return oneAtATime('credit', async () => {
    const onCredit = rest.filter((p) => p.method === 'credit').reduce((s, p) => s + p.amountFils, 0);
    const parts = [{ method: 'credit' as const, amountFils: voucherFils + onCredit }, ...rest.filter((p) => p.method !== 'credit')];
    const e = await addExpense({ ...input, wayAsk: input.wayAsk && rest.some((p) => p.method === 'cash'), method: 'credit', parts: parts.length > 1 ? parts : undefined });
    try {
      const credit = e.splitId ? (await db.expenses.filter((x) => x.splitId === e.splitId && x.method === 'credit').first())! : e;
      const took = await takeNow([credit.id], { mostFils: voucherFils, onDay: true });
      // Taken on another device meanwhile: less is there than was shown — nothing is written.
      if (took.reduce((s, p) => s + p.amountFils, 0) !== voucherFils) throw new AppError('err.voucherNone');
      return e;
    } catch (err) {
      if (e.splitId) await removeSplit(e.splitId);
      else await removeEntry({ source: 'expense', id: e.id });
      throw err;
    }
  });
}

/** What the voucher of its shop can pay of this expense now: a credit — what is left of it; paid another way — the whole of it only. */
export async function voucherFor(expenseId: string): Promise<{ name: string; leftFils: number; canFils: number } | undefined> {
  const e = await db.expenses.get(expenseId);
  if (!e || e.voidedAt) return undefined;
  const holders = await loadVouchers();
  if (!holders.length) return undefined;
  const key = owedToOf(e, (await index()).idx)?.key;
  const h = holders.find((x) => x.key === key);
  if (!h) return undefined;
  const due = e.method === 'credit' ? ((await companyDebtOf(e.id))?.leftFils ?? 0) : h.leftFils >= e.amountFils && !e.splitId ? e.amountFils : 0;
  const canFils = Math.min(due, h.leftFils);
  return canFils > 0 ? { name: h.name, leftFils: h.leftFils, canFils } : undefined;
}

/**
 * An expense written already (a scanned receipt) paid from the shop's voucher: its money goes back where it was counted out of, the
 * voucher pays it. Returns «Отменить».
 */
export function payFromVoucher(expenseId: string): Promise<() => Promise<void>> {
  return oneAtATime('credit', async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) throw new AppError('err.notFound');
    const was = e.method === 'credit' ? undefined : await updateEntry({ source: 'expense', id: e.id }, { method: 'credit' });
    const back = async () => (was ? restoreEntry(was) : undefined);
    try {
      const took = await takeNow([e.id]);
      return async () => {
        await undoPayments(took);
        await back();
      };
    } catch (err) {
      await back();
      throw err;
    }
  });
}

/** What one voucher was spent on, the latest first, and what is left of it. */
export async function voucherStory(id: string): Promise<{ leftFils: number; uses: { payment: CreditPayment; expense?: Expense }[] } | undefined> {
  const v = await db.creditPayments.get(id);
  if (!v?.voucher) return undefined;
  const uses = (await voucherRecords()).filter((p) => p.voucherId === id && !p.voidedAt).sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const expenses = await db.expenses.bulkGet(uses.map((u) => u.expenseId));
  return { leftFils: v.amountFils - uses.reduce((s, u) => s + u.amountFils, 0), uses: uses.map((payment, i) => ({ payment, expense: expenses[i] })) };
}
