import { db, nextNumber, recordsOf, uid } from '../db/db';
import { asksArrival } from '../domain/arrival';
import { dubaiDate, nowIso } from '../domain/dates';
import { creditLeft, creditSince, debtMonths, debtQueue, groupCredits, groupDebts, historyDues, historyKeyOf, historyLeft, isCustomerDebt, jobsOwing, mayOwe, monthKeys, monthTotals, orderDue, spread, withPeople, type DebtJob, type Creditor, type DebtShare, type Debtor, type HistoryDue, type MonthTotal } from '../domain/debts';
import { expenseNoteLine } from '../domain/paperLines';
import { activeInvoice, amountDue, formatDocNumber } from '../domain/invoice';
import type { CreditPayment, Customer, Expense, Income, Invoice, Order, OrderItem, PayMethod, Payment, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { placeInDay } from './cashDays';
import { settleIfPaid } from './money';
import { logEvent } from './orders';
import { signPaid } from './paidSign';
import { oneAtATime } from './serial';
import { wholeTable } from './tableCache';

/*
 * Who owes whom (v0.20).
 *
 * Customers: every job whose car has left with money still due — one list behind the board's "Debts" and
 * "Money → Debts", counted as the job itself counts it (domain/debts.ts). A debt is paid on the job (its payment
 * sheet) or at once for the customer: "Debt payment" — one income, so one movement of money, spread over the
 * customer's jobs as their payments.
 *
 * v0.47: a customer's invoices from before the app are its debt as well (a company's monthly statements): each owes its
 * total until «debt payments» cover it — the oldest first, so they go before every job of this app; the part a payment
 * sets against them is kept in the income itself (`historyParts`) and goes with it when it is deleted or brought back.
 *
 * The garage: an expense taken on credit — counted once, as an expense; what is paid towards it moves money when
 * it is paid, by the way it is paid.
 */

function groupBy<T extends { orderId: string }>(list: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const had = m.get(x.orderId);
    if (had) had.push(x);
    else m.set(x.orderId, [x]);
  }
  return m;
}

/** One customer's jobs gone (handed over or closed), with their invoices and payments. */
async function customerGone(customerId: string): Promise<{ gone: Order[]; invoices: Map<string, Invoice[]>; payments: Map<string, Payment[]> }> {
  const gone = (await db.orders.where('customerId').equals(customerId).toArray()).filter((o) => o.stage === 'delivered' || o.stage === 'closed');
  const ids = gone.map((o) => o.id);
  const [invoices, payments] = await Promise.all([db.invoices.where('orderId').anyOf(ids).toArray().then(groupBy), db.payments.where('orderId').anyOf(ids).toArray().then(groupBy)]);
  return { gone, invoices, payments };
}

/**
 * Every job gone that may owe (v0.37): the invoices and payments read in one go each (not job by job), and of the jobs
 * gone only those read whole whose invoice their payments do not cover — or that have no invoice to tell by. A year of
 * closed, paid jobs is not read at all; a job its invoice says owes nothing owes nothing (`orderDue` only lowers it).
 */
async function allGone(): Promise<{ gone: Order[]; invoices: Map<string, Invoice[]>; payments: Map<string, Payment[]> }> {
  const [ids, invoices, payments] = await Promise.all([
    db.orders.where('stage').anyOf('delivered', 'closed').primaryKeys() as Promise<string[]>,
    // (v1.136: the day asks for them after every change of a job — the two tables are read again only when they changed)
    wholeTable(db.invoices).then(groupBy),
    wholeTable(db.payments).then(groupBy),
  ]);
  const maybe = ids.filter((id) => {
    const inv = invoices.get(id) ?? [];
    return !activeInvoice(inv) || amountDue(0, inv, payments.get(id) ?? []) > 0;
  });
  const gone = (await recordsOf(db.orders, maybe)).filter((o): o is Order => !!o && (o.stage === 'delivered' || o.stage === 'closed'));
  return { gone, invoices, payments };
}

/** The jobs gone with money due (of one customer, when asked). */
export async function loadDebtJobs(customerId?: string): Promise<DebtJob[]> {
  const { gone, invoices, payments } = customerId ? await customerGone(customerId) : await allGone();
  // Nothing is owed on history carried over or on a job closed without payment: not looked into.
  const orders = gone.filter(mayOwe);
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const debts = groupBy(await db.debts.where('orderId').anyOf(ids).toArray());
  // The lines are needed only where no invoice counts (the agreed lines are what is owed then).
  const bare = ids.filter((id) => !activeInvoice(invoices.get(id) ?? []));
  const items = bare.length ? groupBy<OrderItem>(await db.items.where('orderId').anyOf(bare).toArray()) : new Map<string, OrderItem[]>();
  const found = jobsOwing({ orders, invoices, payments, items, debts });
  if (!found.length) return [];
  const [customers, vehicles] = await Promise.all([
    recordsOf(db.customers, [...new Set(found.map((f) => f.order.customerId))]),
    recordsOf(db.vehicles, [...new Set(found.map((f) => f.order.vehicleId))]),
  ]);
  return withPeople(
    found,
    new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c])),
    new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v])),
  );
}

/** The invoices from before the app still owing (v0.47), of one customer or of every one that has them. */
export async function loadHistoryDebts(customerId?: string): Promise<{ customer: Customer; dues: HistoryDue[] }[]> {
  const invoices = customerId ? await db.historyInvoices.where('customerId').equals(customerId).toArray() : await db.historyInvoices.toArray();
  if (!invoices.length) return [];
  const ids = [...new Set(invoices.map((i) => i.customerId))];
  const [customers, incomes] = await Promise.all([db.customers.bulkGet(ids), db.incomes.where('customerId').anyOf(ids).toArray()]);
  return customers.flatMap((c) => {
    if (!c) return [];
    const dues = historyDues(
      invoices.filter((i) => i.customerId === c.id),
      incomes.filter((i) => i.customerId === c.id),
    );
    return dues.length ? [{ customer: c, dues }] : [];
  });
}

/** The tables the customers' debts are read from. */
export const DEBTOR_TABLES = ['orders', 'items', 'invoices', 'payments', 'customers', 'vehicles', 'debts', 'historyInvoices', 'incomes'];

/** The debts as one card per customer, whoever owes most first (with the invoices from before the app, v0.47). */
export async function loadDebtors(): Promise<Debtor[]> {
  const [jobs, history] = await Promise.all([loadDebtJobs(), loadHistoryDebts()]);
  return groupDebts(jobs, history);
}

/**
 * Every month of a customer's papers (v0.62) — what its invoices came to and what is still owed of it: the jobs gone (the
 * invoice in force, else — a debt with none — the agreed lines; by the day their debt began, as `debtMonths`) and the
 * invoices from before the app. A month owing nothing is a month paid. Read for one customer, when its card is opened.
 */
export async function loadCustomerMonths(customerId: string): Promise<MonthTotal[]> {
  const [owing, { gone, invoices, payments }, history, incomes] = await Promise.all([
    loadDebtJobs(customerId),
    customerGone(customerId),
    db.historyInvoices.where('customerId').equals(customerId).toArray(),
    db.incomes.where('customerId').equals(customerId).toArray(),
  ]);
  const owes = new Set(owing.map((j) => j.order.id));
  const rows = owing.map((j) => ({ date: dubaiDate(j.since), totalFils: j.totalFils ?? j.dueFils, dueFils: j.dueFils }));
  for (const o of gone) {
    // Nothing is owed on history carried over or on a job closed without payment: not a month paid either.
    if (owes.has(o.id) || o.imported?.history || o.waived) continue;
    const inv = invoices.get(o.id) ?? [];
    const active = activeInvoice(inv);
    if (active) rows.push({ date: dubaiDate(active.issuedAt), totalFils: active.totalFils, dueFils: Math.max(0, amountDue(0, inv, payments.get(o.id) ?? [])) });
  }
  for (const h of historyLeft(history, incomes)) rows.push({ date: h.date, totalFils: h.totalFils, dueFils: h.dueFils });
  return monthTotals(rows);
}

export interface DebtPaymentInput {
  amountFils: number;
  method: PayMethod;
  /** Whose debt it is; none — money in with no debt to it. */
  customerId?: string;
  /** The job to pay off first (then the oldest). */
  orderId?: string;
  /** v0.62: the months (YYYY-MM) to pay off first — their jobs and invoices from before the app, the oldest first. */
  months?: string[];
  /**
   * v0.63 (the user: «возможность оплаты конкретного инвойса в конкретном месяце»): the invoices to pay off first, by
   * their keys in the queue (`debtQueue`: a job's id, `h:` an invoice from before the app) — over the months and the job.
   */
  keys?: string[];
  date?: string;
  note?: string;
  /** v1.163: the book's past brought in (`IncomeInput.past`). */
  past?: boolean;
}

const receiptYear = () => Number(dubaiDate().slice(0, 4));

/**
 * Money received towards a customer's debts: any sum, a part of a debt too. One income — one movement of money
 * (cash: the cash box grows by the whole sum) — spread over the customer's debts, the oldest first or the job picked
 * first: each job gets a payment of its own that carries the income's id (a receipt, the journal, the job closed
 * when nothing is due any more); an invoice from before the app (v0.47) — its part in the income (`historyParts`).
 * What is not owed by anyone — no customer picked, or more than they owe — stays in the income as money in with no
 * debt to it.
 */
export function addDebtPayment(input: DebtPaymentInput): Promise<{ income: Income; parts: DebtShare[]; historyParts: { invoiceId: string; amountFils: number }[]; restFils: number }> {
  // One after another (audit 25/11): each reads the debts the one before it paid.
  return oneAtATime('debt-payment', () => payDebts(input));
}

async function payDebts(input: DebtPaymentInput): Promise<{ income: Income; parts: DebtShare[]; historyParts: { invoiceId: string; amountFils: number }[]; restFils: number }> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  if (input.date && input.date > dubaiDate()) throw new AppError('err.futureDate');
  const customer = input.customerId ? await db.customers.get(input.customerId) : undefined;
  if (input.customerId && !customer) throw new AppError('err.notFound');
  const [debts, history] = customer ? await Promise.all([loadDebtJobs(customer.id), loadHistoryDebts(customer.id)]) : [[], []];
  const dues = history[0]?.dues ?? [];
  // The invoices picked go first (v0.63), else the months picked (v0.62), else the job picked; then the oldest.
  const first = input.keys?.length ? input.keys : input.months?.length ? monthKeys(debtMonths(debts, dues), input.months) : input.orderId;
  const spent = spread(input.amountFils, debtQueue(debts, dues), first);
  const restFils = spent.restFils;
  const parts: DebtShare[] = spent.parts.filter((p) => !historyKeyOf(p.key)).map((p) => ({ orderId: p.key, amountFils: p.amountFils }));
  const historyParts = spent.parts.flatMap((p) => {
    const invoiceId = historyKeyOf(p.key);
    return invoiceId ? [{ invoiceId, amountFils: p.amountFils }] : [];
  });
  const now = nowIso();
  const date = input.date ?? dubaiDate();
  // Typed for an earlier day: the jobs' payments stand on that day too (noon in Dubai).
  const receivedAt = date === dubaiDate() ? now : `${date}T08:00:00.000Z`;
  const who = customer ? (customer.type === 'company' && customer.companyName ? customer.companyName : customer.name) : '';
  const income: Income = {
    id: uid(),
    date,
    category: 'debt',
    amountFils: input.amountFils,
    method: input.method,
    customerId: customer?.id,
    note: input.note?.trim() || undefined,
    createdAt: now,
    ...(historyParts.length ? { historyParts } : {}),
    ...(!input.past && asksArrival({ method: input.method, kind: 'in', date }) ? { arrived: false as const } : {}),
  };
  const movementId = uid();
  await db.transaction('rw', [db.incomes, db.cashMovements, db.payments, db.counters, db.events], async () => {
    await db.incomes.add(income);
    if (income.method === 'cash') {
      await db.cashMovements.add({ id: movementId, at: now, direction: 'in', amountFils: income.amountFils, reason: 'debt_payment', incomeId: income.id, note: [who, income.note].filter(Boolean).join(' · ') || undefined });
    }
    for (const part of parts) {
      const n = await nextNumber(`receipt-${receiptYear()}`);
      const p: Payment = {
        id: uid(),
        orderId: part.orderId,
        customerId: customer!.id,
        kind: 'payment',
        method: income.method,
        amountFils: part.amountFils,
        receiptNumber: formatDocNumber('RC', receiptYear(), n),
        receivedAt,
        typedAt: now,
        incomeId: income.id,
      };
      await db.payments.add(p);
      await logEvent(part.orderId, 'payment', { kind: p.kind, method: p.method, amount: p.amountFils, receipt: p.receiptNumber, debt: true });
    }
  });
  // Taken on a day already counted: the cash into that day's closing; its jobs' card payments in that day's card total.
  if (date !== dubaiDate(now)) await placeInDay(`income:${income.id}`, date, now, income.method === 'cash' ? movementId : undefined);
  for (const part of parts) await settleIfPaid(part.orderId);
  return { income, parts, historyParts, restFils };
}

/** The jobs a "debt payment" went to, with what each got (a cancelled one — nothing). */
export async function debtPaymentParts(incomeId: string): Promise<DebtShare[]> {
  const by = new Map<string, number>();
  for (const p of await db.payments.where('incomeId').equals(incomeId).toArray()) by.set(p.orderId, (by.get(p.orderId) ?? 0) + (p.kind === 'refund' ? -p.amountFils : p.amountFils));
  return [...by.entries()].filter(([, amountFils]) => amountFils > 0).map(([orderId, amountFils]) => ({ orderId, amountFils }));
}

/** The invoices from before the app a «debt payment» went to (v0.47), by month: how many, how much. */
export async function debtPaymentHistory(incomeId: string): Promise<{ month: string; invoices: number; amountFils: number }[]> {
  const parts = (await db.incomes.get(incomeId))?.historyParts ?? [];
  if (!parts.length) return [];
  const invoices = await db.historyInvoices.bulkGet(parts.map((p) => p.invoiceId));
  const by = new Map<string, { month: string; invoices: number; amountFils: number }>();
  parts.forEach((p, i) => {
    const month = invoices[i]?.date.slice(0, 7) ?? '';
    const m = by.get(month) ?? by.set(month, { month, invoices: 0, amountFils: 0 }).get(month)!;
    m.invoices++;
    m.amountFils += p.amountFils;
  });
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/* ---------------- The garage's own debts: expenses taken on credit ---------------- */

export interface CompanyDebt {
  expense: Expense;
  /** What was paid towards it (cancelled payments left out), oldest first. */
  paid: CreditPayment[];
  leftFils: number;
}

/** What was paid towards expenses on credit, by expense (cancelled payments left out). */
async function creditPaid(expenseIds: string[]): Promise<Map<string, CreditPayment[]>> {
  const by = new Map<string, CreditPayment[]>();
  if (!expenseIds.length) return by;
  const list = await db.creditPayments.where('expenseId').anyOf(expenseIds).sortBy('paidAt');
  for (const p of list) {
    if (p.voidedAt) continue;
    const had = by.get(p.expenseId);
    if (had) had.push(p);
    else by.set(p.expenseId, [p]);
  }
  return by;
}

/** One expense on credit with what is still owed on it (undefined — not on credit, cancelled or gone). */
export async function companyDebtOf(expenseId: string): Promise<CompanyDebt | undefined> {
  const expense = await db.expenses.get(expenseId);
  if (!expense || expense.voidedAt || expense.method !== 'credit') return undefined;
  const paid = (await creditPaid([expenseId])).get(expenseId) ?? [];
  return { expense, paid, leftFils: creditLeft(expense, paid) };
}

/** Every expense on credit (paid off ones too), the one owing most first. */
export async function loadCredits(): Promise<CompanyDebt[]> {
  const expenses = await db.expenses.filter((e) => e.method === 'credit' && !e.voidedAt).toArray();
  const paid = await creditPaid(expenses.map((e) => e.id));
  return expenses
    .map((expense) => ({ expense, paid: paid.get(expense.id) ?? [], leftFils: creditLeft(expense, paid.get(expense.id) ?? []) }))
    .sort((a, b) => b.leftFils - a.leftFils || a.expense.date.localeCompare(b.expense.date));
}

/** What the garage still owes: the expenses on credit not paid off yet. */
export async function loadCompanyDebts(): Promise<CompanyDebt[]> {
  return (await loadCredits()).filter((d) => d.leftFils > 0);
}

/**
 * What the garage owes, by whom (v0.50.2: one seller — one card with its credits; v0.61: a person who paid for it too —
 * however many times, one card); a credit owed to nobody on its own. A card has its paid-off credits too (`settled`).
 */
export async function loadCreditors(): Promise<{ creditors: Creditor<CompanyDebt>[]; loose: CompanyDebt[] }> {
  const [credits, suppliers, lenders] = await Promise.all([loadCredits(), db.suppliers.toArray(), db.lenders.toArray()]);
  return groupCredits(credits, suppliers, lenders);
}

/** What the two sides owe now, each in one sum — the same as «Долги» says (the money's overview on a PC, the Money Tracker's). */
export interface Owing {
  owed: number;
  owedWho: number;
  owe: number;
  oweWho: number;
}

/** The tables it is read from — for a screen that reads it calmly (ui/calmQuery.ts). */
export const OWING_TABLES = ['orders', 'items', 'invoices', 'payments', 'customers', 'debts', 'historyInvoices', 'incomes', 'expenses', 'creditPayments', 'suppliers', 'lenders'];

export async function loadOwing(): Promise<Owing> {
  const [debtors, { creditors, loose }] = await Promise.all([loadDebtors(), loadCreditors()]);
  return {
    owed: debtors.reduce((s, d) => s + d.totalFils, 0),
    owedWho: debtors.length,
    owe: creditors.reduce((s, c) => s + c.leftFils, 0) + loose.reduce((s, d) => s + d.leftFils, 0),
    oweWho: creditors.length + loose.length,
  };
}

/** What is given towards credits: the sum, the way, the day; v1.61 — a note, and the signature of the one who got it. */
export interface CreditPayInput {
  amountFils: number;
  method: PayMethod;
  date?: string;
  note?: string;
  /** The receiver's signature (v1.61, not required): a copy under each payment it makes. */
  signature?: Blob;
}

/**
 * A seller paid at once (v0.50.2): the sum goes to its credits the oldest first, each part a payment of its own (as
 * `payCredit`: the money moves by the way it is paid). More than is owed — refused. v0.62: the credits of the months
 * picked (`first`) go first, the oldest of them first.
 */
export function paySupplier(expenseIds: string[], input: CreditPayInput & { first?: string[] }): Promise<CreditPayment[]> {
  return oneAtATime('credit', () => payCreditsNow(expenseIds, input));
}

/** `paySupplier` itself — for a service already inside `oneAtATime('credit')` (services/debtPay.ts). */
export async function payCreditsNow(expenseIds: string[], input: CreditPayInput & { first?: string[] }): Promise<CreditPayment[]> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  if (input.date && input.date > dubaiDate()) throw new AppError('err.futureDate');
  const debts = (await Promise.all(expenseIds.map((id) => companyDebtOf(id)))).filter((d): d is CompanyDebt => !!d && d.leftFils > 0);
  const { parts, restFils } = spread(
    input.amountFils,
    debts.map((d) => ({ key: d.expense.id, dueFils: d.leftFils, since: creditSince(d.expense) })),
    input.first,
  );
  if (restFils > 0) throw new AppError('err.creditOver');
  const done: CreditPayment[] = [];
  // Checked as a whole above, the credits not changed meanwhile (one credit payment at a time): no part is refused.
  for (const p of parts) done.push(await payOne(p.key, { amountFils: p.amountFils, method: input.method, date: input.date, note: input.note }));
  if (input.signature && done.length) await signPaid('credit', done.map((p) => p.id), input.signature);
  return done;
}

/**
 * Pay towards an expense on credit — all of it or a part. The money moves now and by the way it is paid (cash:
 * out of the cash box); the expense itself is not counted again.
 */
export function payCredit(expenseId: string, input: CreditPayInput): Promise<CreditPayment> {
  return oneAtATime('credit', async () => {
    const p = await payOne(expenseId, input);
    if (input.signature) await signPaid('credit', [p.id], input.signature);
    return p;
  });
}

async function payOne(expenseId: string, input: { amountFils: number; method: PayMethod; date?: string; note?: string }): Promise<CreditPayment> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  if (input.date && input.date > dubaiDate()) throw new AppError('err.futureDate');
  const now = nowIso();
  const movementId = uid();
  const paid = await db.transaction('rw', db.expenses, db.creditPayments, db.cashMovements, async () => {
    const debt = await companyDebtOf(expenseId);
    if (!debt) throw new AppError('err.notFound');
    if (input.amountFils > debt.leftFils) throw new AppError('err.creditOver');
    const p: CreditPayment = { id: uid(), expenseId, method: input.method, amountFils: input.amountFils, date: input.date ?? dubaiDate(), paidAt: now, note: input.note?.trim() || undefined };
    await db.creditPayments.add(p);
    if (p.method === 'cash') {
      const e = debt.expense;
      await db.cashMovements.add({ id: movementId, at: now, direction: 'out', amountFils: p.amountFils, reason: 'credit_payment', creditPaymentId: p.id, orderId: e.orderId, note: [e.vendor, p.note ?? expenseNoteLine(e)].filter(Boolean).join(' · ') || undefined });
    }
    return p;
  });
  // Paid on a day already counted (v0.23: the day is picked): into that day's closing — the count had it gone already.
  if (paid.method === 'cash' && paid.date !== dubaiDate(now)) await placeInDay(`credit:${paid.id}`, paid.date, now, movementId);
  return paid;
}

/** What money in for a car or a customer settles — `paysWhat`. */
export type PaysWhat =
  | { kind: 'job'; orderId: string; number: number; dueFils: number; payKind: 'payment' | 'prepayment' }
  | { kind: 'debt'; customerId: string; orderId?: string; /** All he owes: the months it is for. */ months?: string[]; dueFils: number };

/** A job still in the garage — its money is the job's payment, not income beside it. */
const IN_GARAGE = new Set(['booked', 'intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check', 'ready']);

/**
 * What money in «for» a car or a customer really pays (the audit of 30/11, Д1: «＋ → Приход» for a car picked its open job and
 * wrote income beside it — the job stayed «К оплате», the customer in «Долги», the report counted the revenue twice; a debtor's
 * card had «Приход» as its only money button): a job in the garage with something due — its payment (an advance before its
 * invoice); a job gone with something due, or a customer who owes — a debt payment, that job first. Nothing due — plain income.
 */
export async function paysWhat(link: { orderId?: string; customerId?: string }): Promise<PaysWhat | null> {
  let customerId = link.customerId;
  if (link.orderId) {
    const [order, items, invoices, payments] = await Promise.all([
      db.orders.get(link.orderId),
      db.items.where('orderId').equals(link.orderId).toArray(),
      db.invoices.where('orderId').equals(link.orderId).toArray(),
      db.payments.where('orderId').equals(link.orderId).toArray(),
    ]);
    if (order) {
      customerId = customerId || order.customerId;
      const due = orderDue(order, items, invoices, payments);
      if (due > 0 && isCustomerDebt(order, due)) return { kind: 'debt', customerId: order.customerId, orderId: order.id, dueFils: due };
      if (due > 0 && IN_GARAGE.has(order.stage)) return { kind: 'job', orderId: order.id, number: order.number, dueFils: due, payKind: activeInvoice(invoices) ? 'payment' : 'prepayment' };
    }
  }
  if (!customerId) return null;
  const owes = (await loadDebtors()).find((d) => d.customer.id === customerId);
  return owes && owes.totalFils > 0 ? { kind: 'debt', customerId, months: owes.months.filter((m) => m.dueFils > 0).map((m) => m.month), dueFils: owes.totalFils } : null;
}

export type { Creditor, DebtJob, Debtor };
