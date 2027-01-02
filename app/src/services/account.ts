import { db } from '../db/db';
import { dubaiDate, shiftDay } from '../domain/dates';
import { appliedBy, momentOf, paymentRows, paymentsFor, statementOf, statementPeriod, type AccountPayment, type OwedLine, type PaymentRow, type Statement, type StatementLine } from '../domain/account';
import { historyKey, historyKeyOf, owedIndex, owedSupplierIds, owedToOf, shopBeside } from '../domain/debts';
import { activeInvoice } from '../domain/invoice';
import { agreedGross } from '../domain/discount';
import { numberAndNote, ofPeriod } from '../domain/owePaper';
import { buildLedger, ownerWayOf, type LedgerEntry } from '../domain/ledger';
import { lockedMonthOf } from '../domain/monthLock';
import { formatPlate } from '../domain/plates';
import type { CreditPayment, Customer, Expense, Income, Invoice, Order, OrderItem, Payment } from '../domain/types';
import { expenseNoteLine, paperLineText, paperOf } from '../domain/paperLines';
import { loadCredits, loadDebtors, type CompanyDebt } from './debts';

/*
 * Accounts read from the records (v0.62.2; the figures — domain/account.ts): a customer's — every invoice of its jobs gone
 * (the invoice in force, else the agreed lines, as its debt is counted) and of before the app, and every payment set
 * against them (on a job, «Оплата долга»); the garage's with the ones it owes — every expense on credit and every payment
 * of one. Behind the statement of account for the customer (pdf/statement.tsx), the PAID stamp of the invoices of before
 * the app, and «Платежи» — the payments of debts of a period (features/money/DebtPayments.tsx).
 */

/** A job that counts on the account: its car has left, not carried over from the old system, not closed unpaid. */
const counts = (o: Order) => (o.stage === 'delivered' || o.stage === 'closed') && !o.imported?.history && !o.waived;

/**
 * A job on the customer's statement (v1.36, the owner: «не обязательно, чтобы было в долг… выпустить стейтмент сразу после
 * выпуска инвойсов»): as on the account — and a job whose car is still here once its invoice is issued (`issued` below), and
 * one settled with the owner (paid — not let go).
 */
const onStatement = (o: Order) => o.stage !== 'cancelled' && !o.imported?.history && (!o.waived || o.waived.via === 'owner');

function groupBy<T extends { orderId: string }>(list: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) m.set(x.orderId, [...(m.get(x.orderId) ?? []), x]);
  return m;
}

export interface CustomerAccount {
  customer: Customer;
  lines: OwedLine[];
  payments: AccountPayment[];
}

/**
 * A customer's account: its invoices and every payment set against them. `issued` — the statement's (v1.36): also the
 * invoices issued while the car is still here, and a job settled with the owner (paid to him: what was due then, on its day).
 */
export async function customerAccount(customerId: string, opts: { issued?: boolean } = {}): Promise<CustomerAccount | undefined> {
  const customer = await db.customers.get(customerId);
  if (!customer) return undefined;
  const [orders, history, incomes] = await Promise.all([
    db.orders.where('customerId').equals(customerId).toArray(),
    db.historyInvoices.where('customerId').equals(customerId).toArray(),
    db.incomes.where('customerId').equals(customerId).toArray(),
  ]);
  const jobs = orders.filter(opts.issued ? onStatement : counts);
  const ids = jobs.map((o) => o.id);
  const [invoices, pays, cars] = await Promise.all([
    ids.length ? db.invoices.where('orderId').anyOf(ids).toArray().then(groupBy<Invoice>) : new Map<string, Invoice[]>(),
    ids.length ? db.payments.where('orderId').anyOf(ids).toArray() : ([] as Payment[]),
    db.vehicles.bulkGet([...new Set(jobs.map((o) => o.vehicleId))]),
  ]);
  const car = new Map(cars.filter((v) => !!v).map((v) => [v!.id, v!]));
  // The lines are needed only where no invoice counts (the agreed lines are what is owed then).
  const bare = ids.filter((id) => !activeInvoice(invoices.get(id) ?? []));
  const items = bare.length ? groupBy<OrderItem>(await db.items.where('orderId').anyOf(bare).toArray()) : new Map<string, OrderItem[]>();
  const lines: OwedLine[] = [];
  const listed = new Set<string>();
  for (const o of jobs) {
    const inv = activeInvoice(invoices.get(o.id) ?? []);
    // The car still here: on the statement once its invoice is issued — its lines are not owed yet.
    if (!inv && !counts({ ...o, waived: undefined })) continue;
    const iso = inv?.issuedAt ?? o.deliveredAt ?? o.closedAt ?? o.createdAt;
    const totalFils = inv ? inv.totalFils : agreedGross(items.get(o.id) ?? []);
    if (totalFils <= 0) continue;
    listed.add(o.id);
    const v = car.get(o.vehicleId);
    const date = dubaiDate(iso);
    lines.push({
      key: o.id,
      owner: customerId,
      date,
      at: momentOf(date, iso),
      totalFils,
      number: inv?.number ?? `Job #${o.number}`,
      label: v ? [[v.make, v.model].filter(Boolean).join(' '), formatPlate(v.plate, 'en')].filter(Boolean).join(' · ') : undefined,
      ...(inv ? { invoiceId: inv.id } : {}),
    });
  }
  for (const h of history) lines.push({ key: historyKey(h.id), owner: customerId, date: h.date, at: momentOf(h.date), totalFils: h.totalFils, number: h.number, label: [h.vehicleText, h.plate].filter(Boolean).join(' · ') });
  const order = new Map(jobs.map((o) => [o.id, o]));
  const debtIncomes = new Map(incomes.filter((i) => i.category === 'debt' && !i.voidedAt).map((i) => [i.id, i]));
  const signed = (p: Payment) => (p.kind === 'refund' ? -p.amountFils : p.amountFils);
  const payments: AccountPayment[] = [];
  const within = new Map<string, Payment[]>();
  for (const p of pays) {
    if (p.incomeId && debtIncomes.has(p.incomeId)) {
      within.set(p.incomeId, [...(within.get(p.incomeId) ?? []), p]);
      continue;
    }
    const date = dubaiDate(p.receivedAt);
    const left = order.get(p.orderId)?.deliveredAt;
    payments.push({
      id: p.id,
      source: 'payment',
      owner: customerId,
      date,
      at: momentOf(date, p.receivedAt),
      amountFils: signed(p),
      method: p.method,
      ...ownerWayOf(p),
      ref: p.receiptNumber,
      parts: [{ key: p.orderId, amountFils: signed(p) }],
      // Paid after its car left: a debt paid (paid at the hand-over — not).
      debt: p.kind !== 'refund' && !!left && p.receivedAt > left,
    });
  }
  for (const i of debtIncomes.values()) {
    const jobsPaid = new Map<string, number>();
    for (const p of within.get(i.id) ?? []) jobsPaid.set(p.orderId, (jobsPaid.get(p.orderId) ?? 0) + signed(p));
    payments.push({
      id: i.id,
      source: 'income',
      owner: customerId,
      date: i.date,
      at: momentOf(i.date, i.createdAt),
      amountFils: i.amountFils,
      method: i.method,
      ...ownerWayOf(i),
      ref: (within.get(i.id) ?? [])[0]?.receiptNumber,
      parts: [...[...jobsPaid].map(([key, amountFils]) => ({ key, amountFils })), ...(i.historyParts ?? []).map((h) => ({ key: historyKey(h.invoiceId), amountFils: h.amountFils }))],
      debt: true,
    });
  }
  // Settled with the owner («Оплата у главного»): paid to him what was due then — on the statement, a payment of its day.
  for (const o of jobs)
    if (o.waived?.via === 'owner' && o.waived.fils > 0 && listed.has(o.id)) {
      const date = dubaiDate(o.waived.at);
      payments.push({ id: `owner:${o.id}`, source: 'payment', owner: customerId, date, at: momentOf(date, o.waived.at), amountFils: o.waived.fils, method: 'outside', parts: [{ key: o.id, amountFils: o.waived.fils }], debt: false });
    }
  return { customer, lines, payments };
}

/** What a statement can be of (v1.36): every invoice of the customer as it stands today, the latest first, and the period it opens on. */
export interface StatementChoice {
  customer: Customer;
  lines: StatementLine[];
  period: { from: string; to: string; owed: boolean };
  /**
   * The jobs on it owed with no invoice in force that one can be issued for now (v1.40.2, feedback #35: «в пдф один стейтмент
   * и один инвойс, а у этого клиента 2 инвойса» — a car gone on credit, its invoice cancelled by a credit note, the new one
   * never issued: no page of it in the file): the car gone, its month not closed — as the job's own «Готово» issues it.
   */
  issuable: { orderId: string; number: number }[];
}

/**
 * The customer's invoices for its statement (v1.36): any customer, whether it owes or not — the invoices issued while the car
 * is still here too; the period — the invoices still owed (`statementPeriod`), else the month of `day` (a job's invoice).
 */
export async function statementChoice(customerId: string, day?: string): Promise<StatementChoice | undefined> {
  const account = await customerAccount(customerId, { issued: true });
  if (!account) return undefined;
  const today = dubaiDate();
  const { lines } = statementOf(account.lines, account.payments, '0000-01-01', '9999-12-31', today);
  const bare = lines.filter((l) => !l.invoiceId && !historyKeyOf(l.key)).map((l) => l.key);
  const [jobs, invoices] = bare.length ? await Promise.all([db.orders.bulkGet(bare), db.invoices.where('orderId').anyOf(bare).toArray().then(groupBy<Invoice>)]) : [[], new Map<string, Invoice[]>()];
  const issuable = jobs.filter((o): o is Order => !!o && o.stage === 'delivered' && !lockedMonthOf(o, invoices.get(o.id) ?? [], account.customer)).map((o) => ({ orderId: o.id, number: o.number }));
  return { customer: account.customer, lines: [...lines].reverse(), period: statementPeriod(lines, today, day), issuable };
}

/** A customer's statement of the invoices of a period as they stand today (`statementOf`, v0.63), with the customer. */
export async function customerStatement(customerId: string, from: string, to: string, asOf = dubaiDate()): Promise<{ customer: Customer; statement: Statement } | undefined> {
  const account = await customerAccount(customerId);
  return account && { customer: account.customer, statement: statementOf(account.lines, account.payments, from, to, asOf) };
}

/** Whom the garage owes, as accounts: every expense on credit (paid off ones too) and every payment of one. */
export async function creditorAccounts(): Promise<{ lines: OwedLine[]; payments: AccountPayment[]; owners: Map<string, { name: string; phone?: string; person: boolean; leftFils: number }>; credits: (CompanyDebt & { owner: string; shop?: string })[] }> {
  const [credits, suppliers, lenders] = await Promise.all([loadCredits(), db.suppliers.toArray(), db.lenders.toArray()]);
  const idx = owedIndex(suppliers, lenders);
  const lines: OwedLine[] = [];
  const payments: AccountPayment[] = [];
  const owners = new Map<string, { name: string; phone?: string; person: boolean; leftFils: number }>();
  const mine: (CompanyDebt & { owner: string; shop?: string })[] = [];
  for (const c of credits) {
    const { expense: e, paid, leftFils } = c;
    const to = owedToOf(e, idx);
    const owner = to?.key ?? '';
    const o = owners.get(owner) ?? owners.set(owner, { name: to?.name ?? '', phone: to?.phone, person: !!to?.lender, leftFils: 0 }).get(owner)!;
    o.leftFils += Math.max(0, leftFils);
    // (nobody owed is named — the shop as it is written)
    mine.push({ ...c, owner, shop: to ? shopBeside(e, to) : e.vendor?.trim() || undefined });
    lines.push({ key: e.id, owner, date: e.date, at: momentOf(e.date, e.createdAt), totalFils: e.amountFils, label: [e.vendor, expenseNoteLine(e)].filter(Boolean).join(' · ') || undefined });
    for (const p of paid) payments.push({ id: p.id, source: 'credit', owner, date: p.date, at: momentOf(p.date, p.paidAt), amountFils: p.amountFils, method: p.method, ...(p.voucherId ? { voucher: true as const } : {}), parts: [{ key: e.id, amountFils: p.amountFils }], debt: true });
  }
  return { lines, payments, owners, credits: mine };
}

export type DebtSide = 'owed' | 'owe';

/**
 * What a period picks (v0.63, the user: «когда выбираю период, не получается за этот период скачать, потому что оплата
 * была сегодня»): the invoices of it — and every payment that paid them, whenever it was made (`invoice`); or the payments
 * made in it (`payment`, as in v0.62.2).
 */
export type PaidBy = 'invoice' | 'payment';

export interface PayOwner {
  key: string;
  name: string;
  phone?: string;
  /** A company (a customer), a person (one the garage owes). */
  company?: boolean;
  person?: boolean;
  /** Paid — for the period's invoices, or in the period; how many payments. */
  paidFils: number;
  count: number;
  /** Owed — on the period's invoices now, or (by payments) all of it now. */
  leftFils: number;
}

/** What was bought on credit, as a row says it (v1.128, the owner's note №149: «когда, для чего он дал в кредит, сколько за что»). */
export interface BoughtOn {
  expense: Expense;
  owner: string;
  /** What: its positions, «PADS ×2 +1», else what is written of it; none — its category says it. */
  what?: string;
  /** The paper's number. */
  number?: string;
  /** The shop, when it is not the one owed. */
  shop?: string;
  /** Its car — or its job, when there is no car: «Toyota Camry · A 12345». */
  car?: string;
  paidFils: number;
  leftFils: number;
  /** Its operation of the money book. */
  entry?: LedgerEntry;
}

export interface DebtPayments {
  rows: (PaymentRow & { entry?: LedgerEntry; /** The purchase it paid for (the garage's side). */ bought?: BoughtOn })[];
  /** The garage's side: the purchases on credit of the period (`ofPeriod`), the latest first. */
  bought?: BoughtOn[];
  /** Who paid or owes — the one who paid most first, then who owes most. */
  owners: PayOwner[];
}

/**
 * «Платежи» (v0.62.2): the payments of debts, the latest first — each with the months and invoices it paid and what was
 * left after it — and, for each one, what was paid and what is left. By invoices (v0.63): the period's invoices and every
 * payment that paid them up to today (a row is the part for them); by payments: the payments made in the period. Customers:
 * «Оплата долга» and a job paid after its car left (paid at the hand-over is not a debt paid); the garage: the payments of
 * its credits. Each row carries its operation of the money book (a tap opens it, as in «Учёт»).
 */
export async function loadDebtPayments(side: DebtSide, from: string, to: string, by: PaidBy = 'payment', old = false): Promise<DebtPayments> {
  if (side === 'owe') return by === 'invoice' ? creditorsFor(from, to) : creditorsPaid(from, to);
  return by === 'invoice' ? customersFor(from, to) : customersPaid(from, to, old);
}

const ownerOf = (c: Customer, paidFils: number, count: number, leftFils: number): PayOwner => ({
  key: c.id,
  name: (c.type === 'company' && c.companyName ? c.companyName : c.name) || c.phone || '',
  phone: c.phone || undefined,
  company: c.type === 'company',
  paidFils,
  count,
  leftFils,
});

/** What is left of the period's invoices of one account now (the payments up to today). */
const periodLeft = (lines: OwedLine[], payments: AccountPayment[], from: string, to: string) => {
  const applied = appliedBy(payments);
  return lines.reduce((a, l) => a + (l.date >= from && l.date <= to ? l.totalFils - (applied.get(l.key) ?? 0) : 0), 0);
};

/** `old` (v1.116) — only what was paid for invoices from before the app, of each payment its part for them: the net profit's own line. */
async function customersPaid(from: string, to: string, old = false): Promise<DebtPayments> {
  // Who paid a debt in the period: «Оплата долга» of that period; a job's payment of it, taken after its car left.
  const [incomes, pays, debtors] = await Promise.all([
    db.incomes.where('date').between(from, to, true, true).toArray(),
    db.payments.where('receivedAt').between(`${shiftDay(from, -1)}T20:00:00.000Z`, `${to}T20:00:00.000Z`, true, true).toArray(),
    loadDebtors(),
  ]);
  const late = pays.filter((p) => !p.incomeId && p.kind === 'payment' && dubaiDate(p.receivedAt) >= from && dubaiDate(p.receivedAt) <= to);
  const jobs = new Map((await db.orders.bulkGet([...new Set(late.map((p) => p.orderId))])).filter((o): o is Order => !!o).map((o) => [o.id, o]));
  const who = new Set<string>();
  for (const i of incomes) if (i.category === 'debt' && !i.voidedAt && i.customerId) who.add(i.customerId);
  for (const p of late) {
    const o = jobs.get(p.orderId);
    if (o?.deliveredAt && p.receivedAt > o.deliveredAt) who.add(o.customerId);
  }
  const accounts = (await Promise.all([...who].map((id) => customerAccount(id)))).filter((a): a is CustomerAccount => !!a);
  const every = accounts.flatMap((a) => paymentRows(a.lines, a.payments, from, to, (p) => p.debt)).sort(latest);
  const rows = old
    ? every.flatMap((r) => {
        const part = r.parts.reduce((a, x) => a + (x.key.startsWith('h:') ? x.amountFils : 0), 0);
        return part ? [{ ...r, amountFils: part, wholeFils: r.wholeFils ?? r.amountFils }] : [];
      })
    : every;
  const customers = new Map<string, Customer>([...accounts.map((a) => [a.customer.id, a.customer] as const), ...debtors.map((d) => [d.customer.id, d.customer] as const)]);
  const left = new Map(debtors.map((d) => [d.customer.id, d.totalFils]));
  const owners = new Map<string, PayOwner>();
  for (const [id, c] of customers) owners.set(id, ownerOf(c, 0, 0, left.get(id) ?? 0));
  for (const r of rows) {
    const o = owners.get(r.owner)!;
    o.paidFils += r.amountFils;
    o.count++;
  }
  if (old) for (const [id, o] of owners) if (!o.count) owners.delete(id);
  return { rows: await withCustomerEntries(rows), owners: rankOwners(owners) };
}

async function customersFor(from: string, to: string): Promise<DebtPayments> {
  // Whose invoices are of the period: this app's issued in it (its job's customer) and those from before the app.
  const [history, invoices] = await Promise.all([
    db.historyInvoices.where('date').between(from, to, true, true).toArray(),
    db.invoices.where('issuedAt').between(`${shiftDay(from, -1)}T20:00:00.000Z`, `${to}T20:00:00.000Z`, true, true).toArray(),
  ]);
  const issued = invoices.filter((i) => i.type !== 'credit_note' && i.status === 'issued' && dubaiDate(i.issuedAt) >= from && dubaiDate(i.issuedAt) <= to);
  const orders = (await db.orders.bulkGet([...new Set(issued.map((i) => i.orderId))])).filter((o): o is Order => !!o);
  const who = new Set([...history.map((h) => h.customerId), ...orders.map((o) => o.customerId)]);
  const accounts = (await Promise.all([...who].map((id) => customerAccount(id)))).filter((a): a is CustomerAccount => !!a);
  const rows: PaymentRow[] = [];
  const owners = new Map<string, PayOwner>();
  for (const a of accounts) {
    const paid = paymentsFor(a.lines, a.payments, from, to);
    const left = periodLeft(a.lines, a.payments, from, to);
    // A debt: something of it still owed, paid after the car left, or an invoice from before the app — not a job paid
    // at the hand-over.
    if (!(left > 0 || paid.some((p) => p.debt) || a.lines.some((l) => l.key.startsWith('h:') && l.date >= from && l.date <= to))) continue;
    rows.push(...paid);
    owners.set(a.customer.id, ownerOf(a.customer, paid.reduce((s, p) => s + p.amountFils, 0), paid.length, left));
  }
  return { rows: await withCustomerEntries(rows.sort(latest)), owners: rankOwners(owners) };
}

/** A customer's rows with their operations of the money book, to open from a row. */
async function withCustomerEntries(rows: PaymentRow[]): Promise<DebtPayments['rows']> {
  const [incomeRecs, paymentRecs] = await Promise.all([db.incomes.bulkGet(rows.filter((r) => r.source === 'income').map((r) => r.id)), db.payments.bulkGet(rows.filter((r) => r.source === 'payment').map((r) => r.id))]);
  const payments = paymentRecs.filter((x): x is Payment => !!x);
  const orders = (await db.orders.bulkGet([...new Set(payments.map((p) => p.orderId))])).filter((o): o is Order => !!o);
  const entries = entriesOf({ incomes: incomeRecs.filter((x): x is Income => !!x), payments, orders });
  return rows.map((r) => ({ ...r, entry: entries.get(`${r.source}:${r.id}`) }));
}

async function creditorsPaid(from: string, to: string): Promise<DebtPayments> {
  const { lines, payments, owners: who, credits } = await creditorAccounts();
  const rows = paymentRows(lines, payments, from, to);
  const owners = new Map<string, PayOwner>();
  for (const [key, o] of who) owners.set(key, { key, name: o.name, phone: o.phone, person: o.person, paidFils: 0, count: 0, leftFils: o.leftFils });
  for (const r of rows) {
    const o = owners.get(r.owner)!;
    o.paidFils += r.amountFils;
    o.count++;
  }
  return { ...(await withCreditEntries(rows, credits.filter((c) => ofPeriod(c, { from, to, by: 'payment' })))), owners: rankOwners(owners) };
}

async function creditorsFor(from: string, to: string): Promise<DebtPayments> {
  const { lines, payments, owners: who, credits } = await creditorAccounts();
  const rows = paymentsFor(lines, payments, from, to);
  const owners = new Map<string, PayOwner>();
  for (const [key, o] of who) {
    const mine = lines.filter((l) => l.owner === key);
    if (!mine.some((l) => l.date >= from && l.date <= to)) continue;
    const paid = rows.filter((r) => r.owner === key);
    owners.set(key, { key, name: o.name, phone: o.phone, person: o.person, paidFils: paid.reduce((s, r) => s + r.amountFils, 0), count: paid.length, leftFils: periodLeft(mine, payments, from, to) });
  }
  return { ...(await withCreditEntries(rows, credits.filter((c) => ofPeriod(c, { from, to, by: 'invoice' })))), owners: rankOwners(owners) };
}

/**
 * The garage's rows with their operations of the money book, and the purchases they paid for (`credits` — those of the period: every
 * row's purchase is among them).
 */
async function withCreditEntries(rows: PaymentRow[], credits: Awaited<ReturnType<typeof creditorAccounts>>['credits']): Promise<Pick<DebtPayments, 'rows' | 'bought'>> {
  const paid = credits.flatMap((c) => c.paid);
  const expenses = credits.map((c) => c.expense);
  const ids = (list: (string | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
  const [suppliers, lenders, orders] = await Promise.all([db.suppliers.bulkGet(owedSupplierIds(expenses)), db.lenders.toArray(), db.orders.bulkGet(ids(expenses.map((e) => e.orderId)))]);
  const jobs = new Map(orders.flatMap((o) => (o ? [[o.id, o] as const] : [])));
  const cars = new Map((await db.vehicles.bulkGet(ids(expenses.map((e) => jobs.get(e.orderId ?? '')?.vehicleId ?? e.vehicleId)))).flatMap((v) => (v ? [[v.id, v] as const] : [])));
  const entries = entriesOf({ creditPayments: paid, expenses, orders: [...jobs.values()], owed: owedIndex(suppliers.filter((s) => !!s) as never, lenders) });
  const bought = credits.map(({ expense: e, owner, shop, leftFils }): BoughtOn => {
    const paper = paperOf(e);
    const { number, note } = numberAndNote(paper.note);
    const o = jobs.get(e.orderId ?? '');
    const v = cars.get(o?.vehicleId ?? e.vehicleId ?? '');
    const car = v ? [[v.make, v.model].filter(Boolean).join(' '), formatPlate(v.plate, 'en')].filter(Boolean).join(' · ') : '';
    const what = paper.lines.length ? [paperLineText(paper.lines[0]), paper.lines.length > 1 ? `+${paper.lines.length - 1}` : ''].filter(Boolean).join(' ') : note;
    return { expense: e, owner, what, number, shop, car: car || (o ? `№${o.number}` : undefined), paidFils: e.amountFils - leftFils, leftFils, entry: entries.get(`expense:${e.id}`) };
  });
  const by = new Map(bought.map((b) => [b.expense.id, b]));
  return {
    rows: rows.map((r) => ({ ...r, entry: entries.get(`credit:${r.id}`), bought: by.get(r.parts[0]?.key) })),
    bought: bought.sort((a, b) => b.expense.date.localeCompare(a.expense.date) || b.expense.createdAt.localeCompare(a.expense.createdAt) || b.expense.id.localeCompare(a.expense.id)),
  };
}

const latest = (a: PaymentRow, b: PaymentRow) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

const rankOwners = (owners: Map<string, PayOwner>): PayOwner[] => [...owners.values()].filter((o) => o.paidFils || o.leftFils).sort((a, b) => b.paidFils - a.paidFils || b.leftFils - a.leftFils || a.name.localeCompare(b.name));

/** The money book's operations of these records (their balances are not this list's: nothing reads them here). */
function entriesOf(input: { incomes?: Income[]; payments?: Payment[]; creditPayments?: CreditPayment[]; expenses?: Expense[]; orders?: Order[]; owed?: Parameters<typeof buildLedger>[0]['owed'] }): Map<string, LedgerEntry> {
  const { entries } = buildLedger({ cashStartFils: 0, cardStartFils: 0, payments: input.payments ?? [], incomes: input.incomes ?? [], expenses: input.expenses ?? [], movements: [], closings: [], creditPayments: input.creditPayments ?? [], orders: input.orders ?? [], owed: input.owed });
  return new Map(entries.map((e) => [`${e.source}:${e.id}`, e]));
}
