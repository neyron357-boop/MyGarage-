import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { creditorOfPick, debtSplit, DEBTS_CATEGORY_ID, DEBTS_CODE } from '../domain/debtPay';
import { groupCredits, owedIndex } from '../domain/debts';
import type { OwedPick } from '../domain/lenders';
import type { CreditPayment, Expense, ExpenseCategory, PayMethod } from '../domain/types';
import { loadCredits, payCreditsNow } from './debts';
import { removeEntry } from './entries';
import { AppError } from './errors';
import { addExpense } from './money';
import { signPaid } from './paidSign';
import { addProofs } from './proofs';
import { oneAtATime } from './serial';
import { payOverNow, undoPayments } from './vouchers';

/*
 * A debt given back from «Расход» (v1.61, domain/debtPay.ts): the category «Долги», whom it is paid to, and — when the manager
 * wants it — his signature. What «Мы должны» keeps owed to him is paid first (his credits, the oldest first: the debt closes,
 * nothing is counted twice); what is over it is an expense of «Долги» paid to him (a debt nobody wrote down). One tap — all of
 * it or nothing; «Отменить» takes it all (`undoDebtPaid`).
 */

/** The app's category of debts given back. */
export async function debtsCategory(): Promise<ExpenseCategory | undefined> {
  return (await db.expenseCategories.get(DEBTS_CATEGORY_ID)) ?? (await db.expenseCategories.where('code').equals(DEBTS_CODE).first());
}

/** What the app keeps owed to the one picked («Мы должны»): his card's name, the sum, his credits. None — nothing known. */
export interface OwedNow {
  key: string;
  name: string;
  leftFils: number;
  expenseIds: string[];
}

export async function owedToPick(pick: OwedPick): Promise<OwedNow | undefined> {
  const [credits, suppliers, lenders] = await Promise.all([loadCredits(), db.suppliers.toArray(), db.lenders.toArray()]);
  const { creditors } = groupCredits(credits, suppliers, lenders);
  const c = creditorOfPick(pick, creditors, lenders, owedIndex(suppliers, lenders));
  return c && c.leftFils > 0 ? { key: c.key, name: c.name, leftFils: c.leftFils, expenseIds: c.credits.map((d) => d.expense.id) } : undefined;
}

/** Whom the garage owes now (the chips of «Кому отдаём» — they first), the one owed most first, with the sum. */
export async function openCreditors(limit = 8): Promise<{ pick: OwedPick; leftFils: number }[]> {
  const [credits, suppliers, lenders] = await Promise.all([loadCredits(), db.suppliers.toArray(), db.lenders.toArray()]);
  return groupCredits(credits, suppliers, lenders)
    .creditors.filter((c) => c.leftFils > 0)
    .sort((a, b) => b.leftFils - a.leftFils)
    .slice(0, limit)
    .map((c) => ({
      leftFils: c.leftFils,
      pick: c.lender
        ? { kind: 'lender', id: c.lender.id, name: c.lender.name, phone: c.lender.phone || undefined }
        : c.supplier
          ? { kind: 'supplier', id: c.supplier.id, name: c.supplier.name, phone: c.supplier.phone || undefined }
          : { kind: 'seller', name: c.name },
    }));
}

export interface DebtPayInput {
  to: OwedPick;
  amountFils: number;
  method: PayMethod;
  date?: string;
  note?: string;
  /** The receiver's signature (not required). */
  signature?: Blob;
  /** A photo taken with it (a receipt, a screenshot of the transfer): the expense's receipt, a proof of each payment. */
  receipt?: Blob;
  /** What it was for (a job, a car, a customer) — the expense of what is over the debt kept. */
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  /** What is over the debt kept (v1.127): our money left with him — a voucher — not an expense of «Долги». */
  asVoucher?: boolean;
}

/** What one debt given back wrote: payments of the credits kept, and the expense of what was over them. */
export interface DebtPaid {
  payments: CreditPayment[];
  expense?: Expense;
}

export function payDebtTo(input: DebtPayInput): Promise<DebtPaid> {
  return oneAtATime('credit', async () => {
    if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
    const date = input.date ?? dubaiDate();
    if (date > dubaiDate()) throw new AppError('err.futureDate');
    const cat = await debtsCategory();
    if (!cat) throw new AppError('err.categoryRequired');
    if (input.asVoucher) {
      const payments = await payOverNow(input.to, { amountFils: input.amountFils, method: input.method, date, note: input.note, signature: input.signature });
      try {
        if (input.receipt) for (const p of payments) await addProofs({ source: 'credit', id: p.id }, [input.receipt]);
      } catch (e) {
        await undoPayments(payments);
        throw e;
      }
      return { payments };
    }
    const owed = await owedToPick(input.to);
    const { toCreditsFils, restFils } = debtSplit(input.amountFils, owed?.leftFils ?? 0);
    const payments = toCreditsFils > 0 ? await payCreditsNow(owed!.expenseIds, { amountFils: toCreditsFils, method: input.method, date, note: input.note, signature: input.signature }) : [];
    let expense: Expense | undefined;
    try {
      if (input.receipt) for (const p of payments) await addProofs({ source: 'credit', id: p.id }, [input.receipt]);
      if (restFils > 0) {
        expense = await addExpense({
          date,
          categoryId: cat.id,
          amountFils: restFils,
          vatFils: 0,
          method: input.method,
          note: input.note,
          receipt: input.receipt,
          paidTo: input.to,
          orderId: input.orderId,
          vehicleId: input.vehicleId,
          customerId: input.customerId,
        });
        if (input.signature) await signPaid('expense', [expense.id], input.signature);
      }
    } catch (e) {
      // All or nothing: the debt's payments go back with what failed after them.
      await undoDebtPaid({ payments, expense });
      throw e;
    }
    return { payments, expense };
  });
}

/** «Отменить»: every payment and the expense it wrote, as operations of the book go (their cash, photos, signature). */
export async function undoDebtPaid(paid: DebtPaid): Promise<void> {
  for (const p of paid.payments) await removeEntry({ source: 'credit', id: p.id }).catch(() => undefined);
  if (paid.expense) await removeEntry({ source: 'expense', id: paid.expense.id }).catch(() => undefined);
}
