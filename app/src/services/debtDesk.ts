import { db } from '../db/db';
import { dubaiDate, nowIso } from '../domain/dates';
import { debtorView, type DebtFlow, type DebtorView } from '../domain/debtDesk';
import { historyKey } from '../domain/debts';
import { activeInvoice } from '../domain/invoice';
import { summarize } from '../domain/items';
import type { DebtPromise, OrderItem, PayMethod, Payment } from '../domain/types';
import { loadDebtPayments } from './account';
import { loadCreditors, loadDebtors, type CompanyDebt, type Creditor } from './debts';
import { AppError } from './errors';

/*
 * «Долги» on a PC (v1.56, the debts audit 05/12 — domain/debtDesk.ts): the debtors with their aging, the last debt payment of each,
 * what was collected this month, the promises to pay; the debt month by month for the report. Reads only — the money is written as
 * before (`addIncome` → `addDebtPayment`, `paySupplier`); a promise is a note on the customer.
 */

/** A customer's last payment of a debt: «Оплата долга», or a job's payment taken after its car left. */
export interface LastPay {
  date: string;
  /** When it was typed (to tell a promise kept from one still open). */
  at: string;
  amountFils: number;
  method: PayMethod;
}

/** The last debt payment of each of these customers (none — never paid a debt). */
export async function loadLastPays(customerIds: string[]): Promise<Map<string, LastPay>> {
  const out = new Map<string, LastPay>();
  if (!customerIds.length) return out;
  const [incomes, orders] = await Promise.all([db.incomes.where('customerId').anyOf(customerIds).toArray(), db.orders.where('customerId').anyOf(customerIds).toArray()]);
  const gone = new Map(orders.filter((o) => o.deliveredAt).map((o) => [o.id, o]));
  const pays = gone.size ? await db.payments.where('orderId').anyOf([...gone.keys()]).toArray() : ([] as Payment[]);
  const see = (customerId: string, p: LastPay) => {
    const had = out.get(customerId);
    if (!had || p.date > had.date || (p.date === had.date && p.at > had.at)) out.set(customerId, p);
  };
  for (const i of incomes) if (i.category === 'debt' && !i.voidedAt && i.customerId) see(i.customerId, { date: i.date, at: i.createdAt, amountFils: i.amountFils, method: i.method });
  for (const p of pays) {
    const o = gone.get(p.orderId);
    if (!o || p.incomeId || p.kind !== 'payment' || p.receivedAt <= o.deliveredAt!) continue;
    see(o.customerId, { date: dubaiDate(p.receivedAt), at: p.typedAt ?? p.receivedAt, amountFils: p.amountFils, method: p.method });
  }
  return out;
}

/** A promise to pay still open: made after its last debt payment (a payment since — kept). */
export const promiseOpen = (promise: DebtPromise | undefined, last: Pick<LastPay, 'at'> | undefined): promise is DebtPromise => !!promise && (!last || last.at < promise.at);

export interface DebtDesk {
  views: DebtorView[];
  last: Map<string, LastPay>;
  /** Debt payments of this month (as «Платежи» — by payments). */
  collected: { fils: number; count: number; month: string };
  creditors: Creditor<CompanyDebt>[];
  loose: CompanyDebt[];
}

export async function loadDebtDesk(today = dubaiDate()): Promise<DebtDesk> {
  const month = today.slice(0, 7);
  const [debtors, owe, paidNow] = await Promise.all([loadDebtors(), loadCreditors(), loadDebtPayments('owed', `${month}-01`, today, 'payment')]);
  const views = debtors.map((d) => debtorView(d, today));
  const last = await loadLastPays(views.map((v) => v.id));
  return {
    views,
    last,
    collected: { fils: paidNow.rows.reduce((a, r) => a + r.amountFils, 0), count: paidNow.rows.length, month },
    creditors: owe.creditors,
    loose: owe.loose,
  };
}

/** The customers who promised to pay and still owe, the promise open (for «Сегодня»). */
export async function loadDebtPromises(): Promise<{ customerId: string; day: string; note?: string; amountFils: number }[]> {
  const promised = (await db.customers.toArray()).filter((c) => c.debtPromise);
  if (!promised.length) return [];
  const [debtors, last] = await Promise.all([loadDebtors(), loadLastPays(promised.map((c) => c.id))]);
  const owes = new Map(debtors.map((d) => [d.customer.id, d.totalFils]));
  return promised.flatMap((c) => (promiseOpen(c.debtPromise, last.get(c.id)) && (owes.get(c.id) ?? 0) > 0 ? [{ customerId: c.id, day: c.debtPromise.day, note: c.debtPromise.note, amountFils: owes.get(c.id)! }] : []));
}

/**
 * A promise to pay written down (v1.56, Д8) — or taken away (`null`). Returns what was there, for «Отменить» (`restoreDebtPromise`).
 * Only a note: no money, no debt changes; a payment after it keeps it (`promiseOpen`).
 */
export async function setDebtPromise(customerId: string, promise: { day: string; note?: string } | null): Promise<DebtPromise | undefined> {
  const c = await db.customers.get(customerId);
  if (!c) throw new AppError('err.notFound');
  if (promise && !/^\d{4}-\d{2}-\d{2}$/.test(promise.day)) throw new AppError('err.notFound');
  await db.customers.update(customerId, { debtPromise: promise ? { day: promise.day, ...(promise.note?.trim() ? { note: promise.note.trim() } : {}), at: nowIso() } : undefined });
  return c.debtPromise;
}

export async function restoreDebtPromise(customerId: string, before: DebtPromise | undefined): Promise<void> {
  await db.customers.update(customerId, { debtPromise: before });
}

/**
 * Every account's invoice with what was billed and paid towards it, each on its day (v1.56, Д5 — `debtDynamics`): the jobs gone
 * (the invoice in force, else the agreed lines; their payments, refunds taken back; settled with the owner — paid to him) and the
 * invoices from before the app (their parts of «Оплата долга»). As the account counts them: not the history carried over from the
 * old system, not a job closed unpaid.
 */
export async function loadDebtFlows(): Promise<DebtFlow[]> {
  const [orders, invoices, payments, history, incomes] = await Promise.all([
    db.orders.where('stage').anyOf('delivered', 'closed').toArray(),
    db.invoices.toArray(),
    db.payments.toArray(),
    db.historyInvoices.toArray(),
    db.incomes.filter((i) => i.category === 'debt').toArray(),
  ]);
  const jobs = orders.filter((o) => !o.imported?.history && (!o.waived || o.waived.via === 'owner'));
  const inv = groupBy(invoices.filter((i) => i.orderId));
  const pays = groupBy(payments);
  const bare = jobs.filter((o) => !activeInvoice(inv.get(o.id) ?? [])).map((o) => o.id);
  const items = bare.length ? groupBy<OrderItem>(await db.items.where('orderId').anyOf(bare).toArray()) : new Map<string, OrderItem[]>();
  const flows: DebtFlow[] = [];
  for (const o of jobs) {
    const active = activeInvoice(inv.get(o.id) ?? []);
    const total = active ? active.totalFils : summarize(items.get(o.id) ?? []).approvedGross;
    if (total <= 0) continue;
    const billedOn = dubaiDate(active?.issuedAt ?? o.deliveredAt ?? o.closedAt ?? o.createdAt);
    const paid = (pays.get(o.id) ?? []).map((p) => ({ date: dubaiDate(p.receivedAt), fils: p.kind === 'refund' ? -p.amountFils : p.amountFils }));
    if (o.waived?.via === 'owner' && o.waived.fils > 0) paid.push({ date: dubaiDate(o.waived.at), fils: o.waived.fils });
    flows.push({ billed: [{ date: billedOn, fils: total }], paid });
  }
  const parts = new Map<string, { date: string; fils: number }[]>();
  for (const i of incomes)
    if (i.category === 'debt' && !i.voidedAt) for (const h of i.historyParts ?? []) parts.set(historyKey(h.invoiceId), [...(parts.get(historyKey(h.invoiceId)) ?? []), { date: i.date, fils: h.amountFils }]);
  for (const h of history) flows.push({ billed: [{ date: h.date, fils: h.totalFils }], paid: parts.get(historyKey(h.id)) ?? [] });
  return flows;
}

function groupBy<T extends { orderId: string }>(list: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) m.set(x.orderId, [...(m.get(x.orderId) ?? []), x]);
  return m;
}

