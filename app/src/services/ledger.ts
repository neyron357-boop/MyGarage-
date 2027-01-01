import { db, uid } from '../db/db';
import { asksArrival } from '../domain/arrival';
import { dubaiDate, nowIso } from '../domain/dates';
import { owedIndex, owedSupplierIds } from '../domain/debts';
import { buildLedger, openingCash, type LedgerEntry, type LedgerResult } from '../domain/ledger';
import type { CashClosing, CashMovement, CreditPayment, Expense, Income, Order, PayMethod, Payment, SalaryPayment } from '../domain/types';
import { aiTrust } from './aiTrust';
import { placeInDay } from './cashDays';
import { addDebtPayment } from './debts';
import { AppError } from './errors';
import { getSettings, saveSettings } from './settings';

/** The whole money book (both purses, running balances) from what the app has recorded. */
export async function loadLedger(): Promise<LedgerResult & { cashStartFils: number; cardStartFils: number; cashStartLocked: boolean }> {
  const { raw: _raw, ...book } = await loadLedgerWith();
  return book;
}

/** The records the book was made of (v1.96, the Money Tracker: when each was recorded, the orders paid to the owner). */
export interface LedgerRecords {
  payments: Payment[];
  incomes: Income[];
  expenses: Expense[];
  movements: CashMovement[];
  closings: CashClosing[];
  orders: Order[];
  creditPayments: CreditPayment[];
  salaries: SalaryPayment[];
}

/** The money book and the records it was made of. */
export async function loadLedgerWith(): Promise<LedgerResult & { cashStartFils: number; cardStartFils: number; cashStartLocked: boolean; raw: LedgerRecords }> {
  const [settings, payments, incomes, expenses, movements, closings, orders, creditPayments, salaries] = await Promise.all([
    getSettings(),
    db.payments.toArray(),
    db.incomes.toArray(),
    db.expenses.toArray(),
    db.cashMovements.toArray(),
    db.cashClosings.toArray(),
    db.orders.toArray(),
    db.creditPayments.toArray(),
    db.salaryPayments.toArray(),
  ]);
  const { fils: cashStartFils, locked: cashStartLocked } = openingCash(closings, settings.cashStartFils);
  const cardStartFils = settings.cardStartFils ?? 0;
  const owed = await owedOfBook(expenses, creditPayments);
  return {
    ...buildLedger({ cashStartFils, cardStartFils, payments, incomes, expenses, movements, closings, creditPayments, orders, owed, salaries }),
    cashStartFils,
    cardStartFils,
    cashStartLocked,
    raw: { payments, incomes, expenses, movements, closings, orders, creditPayments, salaries },
  };
}

/**
 * Whom the credits are owed to (v0.61): the people, and the suppliers the credits were bought from — only those (the base has a thousand and
 * more); a seller written by its name is named as written.
 */
async function owedOfBook(expenses: Expense[], creditPayments: CreditPayment[]) {
  const credits = expenses.filter((e) => e.method === 'credit');
  const vouchers = creditPayments.flatMap((p) => p.voucher ?? []);
  // (A debt given back to a person — v1.61 — names him too: the people are read when one is paid to.)
  const people = credits.length || vouchers.length || expenses.some((e) => e.lenderId);
  const [lenders, suppliers] = await Promise.all([people ? db.lenders.toArray() : [], db.suppliers.bulkGet(owedSupplierIds([...credits, ...vouchers]))]);
  return owedIndex(suppliers.filter((s) => !!s), lenders);
}

/**
 * One operation as the book says it, read by itself (v1.164.1: a sheet opened from anywhere follows its record — ui `useOpenedEntry`).
 * Its balances are not the book's: nothing in a sheet reads them. Deleted or cancelled — undefined.
 */
export async function loadEntry({ source, id }: Pick<LedgerEntry, 'source' | 'id'>): Promise<LedgerEntry | undefined> {
  const only = async <T>(of: LedgerEntry['source'], read: () => Promise<T | undefined>): Promise<T[]> => (source === of ? [await read()].filter((x): x is Awaited<T> & T => !!x) : []);
  const [payments, incomes, bought, credit, movements, closings] = await Promise.all([
    only('payment', () => db.payments.get(id)),
    only('income', () => db.incomes.get(id)),
    only('expense', () => db.expenses.get(id)),
    only('credit', () => db.creditPayments.get(id)),
    only('movement', () => db.cashMovements.get(id)),
    only('closing', () => db.cashClosings.get(id)),
  ]);
  // (A payment of a credit says what it paid for; an expense — what was paid of it and whose salary it is.)
  const owing = credit[0]?.expenseId ? await db.expenses.get(credit[0].expenseId) : undefined;
  const expenses = owing ? [owing] : bought;
  const creditPayments = bought.length ? await db.creditPayments.where('expenseId').equals(id).toArray() : credit;
  const salaries = bought.length ? await db.salaryPayments.filter((s) => s.expenseId === id).toArray() : [];
  const jobs = [...payments, ...incomes, ...expenses, ...movements].flatMap((x) => x.orderId ?? []);
  const orders = (await db.orders.bulkGet([...new Set(jobs)])).filter((o): o is Order => !!o);
  const { entries } = buildLedger({ cashStartFils: 0, cardStartFils: 0, payments, incomes, expenses, movements, closings, creditPayments, orders, salaries, owed: await owedOfBook(expenses, creditPayments) });
  return entries.find((e) => e.source === source && e.id === id);
}

/** "Cash Start" and "Card Start": what was in the cash box and on the card when the book began. */
export async function setOpeningBalances(cashStartFils: number, cardStartFils: number): Promise<void> {
  if (cashStartFils < 0 || cardStartFils < 0) throw new AppError('err.amountRequired');
  await saveSettings({ cashStartFils, cardStartFils });
}

export interface Links {
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
}

/** A job fills in its car and customer; a car without a customer fills in its owner. */
async function resolveLinks(l: Links): Promise<Links> {
  const out: Links = { ...l };
  if (l.orderId) {
    const o = await db.orders.get(l.orderId);
    if (!o) throw new AppError('err.notFound');
    out.vehicleId ??= o.vehicleId;
    out.customerId ??= o.customerId;
  }
  if (out.vehicleId && !out.customerId) out.customerId = (await db.vehicles.get(out.vehicleId))?.customerId;
  return { orderId: out.orderId || undefined, vehicleId: out.vehicleId || undefined, customerId: out.customerId || undefined };
}

export interface IncomeInput extends Links {
  date?: string;
  /** The code of an income category (`IncomeCategory.code`), or 'debt'. */
  category: string;
  amountFils: number;
  method: PayMethod;
  note?: string;
  /** A «debt payment» (v0.62): the customer's months to pay off first (YYYY-MM). */
  months?: string[];
  /** A «debt payment» (v0.63): the invoices to pay off first — a job's id, `h:` one from before the app. */
  keys?: string[];
  /** v1.163: the book's past brought in — a transfer of it is not asked whether it came. */
  past?: boolean;
}

/**
 * Money received without a job invoice: an item sold, a small job on the spot, other. A customer's debt paid
 * ("debt") is spread over their jobs — `addDebtPayment`.
 */
export async function addIncome(input: IncomeInput): Promise<Income> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  if (input.category === 'debt') return (await addDebtPayment({ amountFils: input.amountFils, method: input.method, customerId: input.customerId, orderId: input.orderId, months: input.months, keys: input.keys, date: input.date, note: input.note, past: input.past })).income;
  const links = await resolveLinks(input);
  const now = nowIso();
  const income: Income = {
    id: uid(),
    date: input.date ?? dubaiDate(),
    category: input.category,
    amountFils: input.amountFils,
    method: input.method,
    ...links,
    note: input.note?.trim() || undefined,
    createdAt: now,
  };
  if (!input.past && asksArrival({ method: income.method, kind: 'in', date: income.date })) income.arrived = false;
  const movementId = uid();
  await db.transaction('rw', db.incomes, db.cashMovements, async () => {
    await db.incomes.add(income);
    if (income.method === 'cash') {
      await db.cashMovements.add({ id: movementId, at: now, direction: 'in', amountFils: income.amountFils, reason: 'income', incomeId: income.id, orderId: income.orderId, note: income.note });
    }
  });
  // Taken on a day already counted: into that day's closing (the count had this money already).
  if (income.method === 'cash' && income.date !== dubaiDate(now)) await placeInDay(`income:${income.id}`, income.date, now, movementId);
  return income;
}

/**
 * Change what an entry was for (job, car, customer, note, category); the money itself stays. A debt payment
 * keeps its customer and stays a debt payment (its jobs' payments were made from it): only its note changes.
 */
export async function updateIncome(id: string, patch: Partial<Pick<Income, 'category' | 'note'>> & Links): Promise<void> {
  const income = await db.incomes.get(id);
  if (!income) throw new AppError('err.notFound');
  if (income.category === 'debt' || patch.category === 'debt') {
    if ('note' in patch) await db.incomes.update(id, { note: patch.note?.trim() || undefined });
    return;
  }
  const links = 'orderId' in patch || 'vehicleId' in patch || 'customerId' in patch ? await resolveLinks(patch) : {};
  const clean: Partial<Income> = { ...patch, ...links };
  if ('note' in patch) clean.note = patch.note?.trim() || undefined;
  await db.incomes.update(id, clean);
}

export async function updateExpense(id: string, patch: Partial<Pick<Expense, 'categoryId' | 'note' | 'vendor'>> & Links): Promise<void> {
  const links = 'orderId' in patch || 'vehicleId' in patch || 'customerId' in patch ? await resolveLinks(patch) : {};
  const clean: Partial<Expense> = { ...patch, ...links };
  if ('note' in patch) clean.note = patch.note?.trim() || undefined;
  if ('vendor' in patch) clean.vendor = patch.vendor?.trim() || undefined;
  if (patch.categoryId) {
    // v1.107: a category picked by hand is the manager's word — the AI's own put right is counted (services/aiTrust.ts).
    const was = await db.expenses.get(id);
    if (was && was.categoryId !== patch.categoryId) {
      if (typeof was.catAi === 'object') aiTrust('expenseCats', 'edited');
      if (was.catAi) clean.catAi = 'off';
    }
  }
  await db.expenses.update(id, clean);
}

/** A purchase paid in parts put on a job (or off it) whole: every part that is where this one is (v1.138: only the part in sight went). */
export async function linkSplit(id: string, to: Links): Promise<void> {
  const links: Partial<Expense> = { ...(await resolveLinks(to)) };
  await db.transaction('rw', db.expenses, async () => {
    const e = await db.expenses.get(id);
    if (!e) return;
    const same = (x: Expense) => x.id === id || (!!e.splitId && x.splitId === e.splitId && !x.voidedAt && x.orderId === e.orderId && x.vehicleId === e.vehicleId && x.customerId === e.customerId);
    for (const x of await db.expenses.filter(same).toArray()) await db.expenses.update(x.id, links);
  });
}

/** Income and expenses of one job, car or customer (cancelled ones left out). */
export async function moneyOf(link: { orderId?: string; vehicleId?: string; customerId?: string }): Promise<{ incomes: Income[]; expenses: Expense[] }> {
  const key = link.orderId ? 'orderId' : link.vehicleId ? 'vehicleId' : 'customerId';
  const value = link.orderId ?? link.vehicleId ?? link.customerId;
  if (!value) return { incomes: [], expenses: [] };
  const [incomes, expenses] = await Promise.all([db.incomes.where(key).equals(value).toArray(), db.expenses.where(key).equals(value).toArray()]);
  return { incomes: incomes.filter((i) => !i.voidedAt), expenses: expenses.filter((e) => !e.voidedAt) };
}
