import { dubaiDate } from './dates';
import { orderDue } from './debts';
import { liveLines } from './flow';
import { activeInvoice, paidNet } from './invoice';
import { moved, type LedgerEntry } from './ledger';
import { jobProfit, partsPaid, type Profit } from './profit';
import { computeReport, type Report } from './reports';
import type { CashClosing, Debt, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The day's money for the owner (v1.90, the user: «качественную систему ежедневного отчёта денег для отправки в PDF
 * владельцу, очень понятно… детализованно всё, чтобы после отправки не задавал мне лишних вопросов»). What the owner asks
 * after a day — how much came in and how, from whom and for which car; what went out, on what, with a receipt or without;
 * where the cash is (the box from the morning to the count); which jobs were invoiced, paid, left on debt or let go and what
 * each earned; what the day comes to; who owes; what was typed today for an earlier day — every answer is here, made of the
 * app's own records: the money book (domain/ledger.ts — its lines and running cash), the report of the day
 * (domain/reports.ts — the same profit as «Отчёт → Сегодня»), the jobs' dues (`orderDue`) and profits (`jobProfit`). No
 * words: the PDF (pdf/dayReport.tsx) and the message (services/dayReport.ts) say it in the owner's language.
 */

/** The ways money moves (a day's «пришло» and «ушло» by them); "credit" — taken on credit, no money moved, apart. */
export type DayWay = 'cash' | 'card' | 'transfer' | 'cheque' | 'outside';
export const DAY_WAYS: readonly DayWay[] = ['cash', 'card', 'transfer', 'cheque', 'outside'];

export interface DayInput {
  /** YYYY-MM-DD (Dubai). */
  day: string;
  /** The whole money book, oldest first, with its running balances (`buildLedger`). */
  entries: LedgerEntry[];
  /** The cash the book began with (the day's start when nothing came before it). */
  cashStartFils: number;
  closings: CashClosing[];
  orders: Order[];
  invoices: Invoice[];
  items: OrderItem[];
  payments: Payment[];
  incomes: Income[];
  /** Not cancelled. */
  expenses: Expense[];
  debts: Debt[];
  /** `${source} ${id}` → when the entry was typed (ISO): its time on the day, and the earlier days' entries typed on it. */
  typedAt: ReadonlyMap<string, string>;
  /** Entries with a photo (a receipt, a slip, a transfer screenshot). */
  photos: ReadonlySet<string>;
  /** Entries with the receiver's signature (a salary, a debt given back to a person). */
  signed: ReadonlySet<string>;
  partsCategoryId?: string;
  stockExpenseIds?: string[];
  /** What is owed as the report is made: customers to the garage, the garage on credit. */
  owed: { customersFils: number; customers: number; weFils: number; we: number };
  /** Cars at the garage now (on the board). */
  hereNow: number;
}

/** A line of the day's book, with what the owner asks about it. */
export interface DayEntry {
  e: LedgerEntry;
  /** HH:mm it was typed at ('' — typed on another day). */
  time: string;
  photo: boolean;
  signed: boolean;
  /** A job's payment or refund: its invoice, what is paid on it in all, what is left now. */
  job?: { invoiceFils?: number; invoiceNo?: string; paidFils: number; dueFils: number };
  /** A customer's debt paid at once: the jobs it paid and how much each, the old invoices' part. */
  spread?: { orderId: string; fils: number }[];
  historyFils?: number;
}

/** How a job of the day stands: paid; left on debt; let go; settled with the owner; invoiced and the car still here; its invoice cancelled. */
export type DayJobHow = 'paid' | 'debt' | 'waived' | 'owner' | 'waiting' | 'credited';

export interface DayJob {
  order: Order;
  /** The invoice in force (none — not invoiced, or cancelled by a credit note). */
  invoice?: Invoice;
  /** Its papers made today: invoices and credit notes. */
  issued: Invoice[];
  /** The car left today. */
  left: boolean;
  /** The discount on today's invoices (the job's own and the lines'). */
  discountFils: number;
  totalFils: number;
  paidFils: number;
  paidTodayFils: number;
  dueFils: number;
  how: DayJobHow;
  /** Left on debt with a signed promise: by when. */
  debtDue?: string;
  /** Let go: what the invoice had and will not come. */
  writtenOffFils: number;
  profit: Profit;
  /** Parts sold on it with no purchase price and nothing bought for it in «Запчасти»: its profit is not known yet. */
  noCost: boolean;
}

export type DayAttention =
  | { kind: 'cashMinus'; fils: number }
  | { kind: 'short' | 'over'; fils: number; comment?: string }
  | { kind: 'notClosed'; fils: number }
  | { kind: 'unsigned'; n: number; fils: number }
  | { kind: 'noPhoto'; n: number; fils: number }
  | { kind: 'refund'; n: number; fils: number }
  | { kind: 'waived'; n: number; fils: number }
  | { kind: 'owner'; n: number; fils: number }
  | { kind: 'debtOut'; n: number; fils: number }
  | { kind: 'credit'; n: number; fils: number }
  | { kind: 'loose'; n: number; fils: number }
  | { kind: 'late'; n: number; fils: number };

export interface DayReport {
  day: string;
  ins: DayEntry[];
  outs: DayEntry[];
  /** Taken on credit today (the garage owes it; no money moved). */
  credits: DayEntry[];
  /** Typed today for an earlier day (the report of that day did not have them). */
  late: DayEntry[];
  money: { in: Record<DayWay, number>; out: Record<DayWay, number>; inFils: number; outFils: number; creditFils: number };
  /** The cash box: start + in − out ± the count's difference = end (the book's own running cash). */
  cash: { start: number; inFils: number; outFils: number; handedFils: number; diffFils: number; end: number; closing?: CashClosing; closings: number };
  jobs: DayJob[];
  /** The day as «Отчёт → Сегодня» counts it (every sum with VAT). */
  report: Report;
  cars: { in: number; out: number; here: number };
  debts: { customersFils: number; customers: number; newFils: number; newCount: number; paidFils: number; weFils: number; we: number; takenFils: number; paidOffFils: number };
  /** What the owner should not miss, the most serious first. */
  attention: DayAttention[];
}

const ref = (e: Pick<LedgerEntry, 'source' | 'id'>) => `${e.source} ${e.id}`;
const zero = (): Record<DayWay, number> => ({ cash: 0, card: 0, transfer: 0, cheque: 0, outside: 0 });
const sum = (list: { e: LedgerEntry }[]) => list.reduce((s, x) => s + x.e.amountFils, 0);

function group<T>(list: T[], key: (x: T) => string | undefined): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!k) continue;
    const had = by.get(k);
    if (had) had.push(x);
    else by.set(k, [x]);
  }
  return by;
}

/** The discount an invoice gives: its discount lines and the lines' own (as on the documents). */
export const invoiceDiscount = (inv: Pick<Invoice, 'lines'>): number => inv.lines.reduce((s, l) => s + (l.kind === 'discount' ? Math.abs(l.gross) : (l.discountFils ?? 0)), 0);

export function dayReport(input: DayInput): DayReport {
  const { day } = input;
  const ordersBy = new Map(input.orders.map((o) => [o.id, o]));
  const invoicesOf = group(input.invoices, (i) => i.orderId);
  const itemsOf = group(input.items, (i) => i.orderId);
  const paymentsOf = group(input.payments, (p) => p.orderId);
  const expensesOf = group(input.expenses, (e) => e.orderId);
  const incomes = new Map(input.incomes.map((i) => [i.id, i]));
  const spreadOf = group(
    input.payments.filter((p) => p.incomeId),
    (p) => p.incomeId,
  );
  const dueOf = (o: Order) => orderDue(o, itemsOf.get(o.id) ?? [], invoicesOf.get(o.id) ?? [], paymentsOf.get(o.id) ?? []);

  const typedDay = (e: LedgerEntry) => {
    const at = input.typedAt.get(ref(e));
    return at ? dubaiDate(at) : e.date;
  };
  const enrich = (e: LedgerEntry): DayEntry => {
    const x: DayEntry = { e, time: typedDay(e) === e.date ? e.at.slice(11, 16) : '', photo: input.photos.has(e.id), signed: input.signed.has(e.id) };
    if (e.source === 'payment' && e.orderId) {
      const o = ordersBy.get(e.orderId);
      const inv = activeInvoice(invoicesOf.get(e.orderId) ?? []);
      if (o) x.job = { invoiceFils: inv?.totalFils, invoiceNo: inv?.number, paidFils: paidNet(paymentsOf.get(o.id) ?? []), dueFils: Math.max(0, dueOf(o)) };
    }
    if (e.source === 'income' && e.category === 'debt') {
      x.spread = (spreadOf.get(e.id) ?? []).map((p) => ({ orderId: p.orderId, fils: p.kind === 'refund' ? -p.amountFils : p.amountFils }));
      const hist = (incomes.get(e.id)?.historyParts ?? []).reduce((s, h) => s + h.amountFils, 0);
      if (hist) x.historyFils = hist;
    }
    return x;
  };

  // ---- the day's lines ----
  const today = input.entries.filter((e) => e.date === day);
  const ins = today.filter((e) => moved(e) && e.source !== 'closing' && e.kind === 'in').map(enrich);
  const outs = today.filter((e) => moved(e) && e.source !== 'closing' && e.kind === 'out').map(enrich);
  const credits = today.filter((e) => e.purse === 'credit').map(enrich);
  const late = input.entries.filter((e) => e.date < day && e.source !== 'closing' && typedDay(e) === day).map(enrich);

  const money = { in: zero(), out: zero(), inFils: sum(ins), outFils: sum(outs), creditFils: sum(credits) };
  const wayOf = (e: LedgerEntry): DayWay => (e.method && e.method !== 'credit' ? e.method : 'cash');
  for (const x of ins) money.in[wayOf(x.e)] += x.e.amountFils;
  for (const x of outs) money.out[wayOf(x.e)] += x.e.amountFils;

  // ---- the cash box: the book's running cash before the day and after it ----
  let start = input.cashStartFils;
  let end: number | undefined;
  for (const e of input.entries) {
    if (e.purse !== 'cash') continue;
    if (e.date < day) start = e.cashAfter;
    else if (e.date === day) end = e.cashAfter;
  }
  const dayCash = today.filter((e) => e.purse === 'cash');
  const closings = input.closings.filter((c) => c.date === day).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  const cash = {
    start,
    inFils: dayCash.filter((e) => e.source !== 'closing' && e.kind === 'in').reduce((s, e) => s + e.amountFils, 0),
    outFils: dayCash.filter((e) => e.source !== 'closing' && e.kind === 'out').reduce((s, e) => s + e.amountFils, 0),
    handedFils: dayCash.filter((e) => e.source === 'movement' && e.kind === 'out' && e.category === 'collection').reduce((s, e) => s + e.amountFils, 0),
    diffFils: dayCash.filter((e) => e.source === 'closing').reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0),
    end: end ?? start,
    closing: closings.at(-1),
    closings: closings.length,
  };

  // ---- the jobs of the day: invoiced (or a credit note), the car left, or let go today ----
  const on = (iso?: string) => !!iso && dubaiDate(iso) === day;
  const jobIds = new Set<string>();
  for (const i of input.invoices) if (on(i.issuedAt)) jobIds.add(i.orderId);
  for (const o of input.orders) if (on(o.deliveredAt) || on(o.waived?.at)) jobIds.add(o.id);
  const jobs: DayJob[] = [];
  for (const id of jobIds) {
    const o = ordersBy.get(id);
    if (!o) continue;
    const invoices = invoicesOf.get(id) ?? [];
    const payments = paymentsOf.get(id) ?? [];
    const invoice = activeInvoice(invoices);
    const issued = invoices.filter((i) => on(i.issuedAt)).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
    const due = dueOf(o);
    const gone = o.stage === 'delivered' || o.stage === 'closed';
    const how: DayJobHow =
      o.waived?.via === 'owner' ? 'owner' : o.waived ? 'waived' : !invoice && issued.some((i) => i.type === 'credit_note') ? 'credited' : due <= 0 ? 'paid' : gone ? 'debt' : 'waiting';
    const promise = input.debts.filter((d) => d.orderId === id && d.status === 'open').sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const profit = jobProfit({ order: o, items: itemsOf.get(id) ?? [], invoices, expenses: expensesOf.get(id) ?? [], partsCategoryId: input.partsCategoryId });
    jobs.push({
      order: o,
      invoice,
      issued,
      left: on(o.deliveredAt),
      discountFils: issued.filter((i) => i.type !== 'credit_note').reduce((s, i) => s + invoiceDiscount(i), 0),
      totalFils: invoice?.totalFils ?? 0,
      paidFils: paidNet(payments),
      paidTodayFils: paidNet(payments.filter((p) => on(p.receivedAt))),
      dueFils: Math.max(0, due),
      how,
      ...(how === 'debt' && promise ? { debtDue: promise.dueDate } : {}),
      writtenOffFils: how === 'waived' && o.waived ? Math.min(o.waived.fils, invoice?.totalFils ?? o.waived.fils) : 0,
      profit,
      noCost: liveLines(itemsOf.get(id) ?? []).some((i) => i.kind === 'part' && !i.customerSupplied && !i.fromStock && i.costPriceFils === undefined) && !partsPaid(expensesOf.get(id) ?? [], input.partsCategoryId),
    });
  }
  // As the day went: by the paper made today (or the car leaving), the job's number to keep it steady.
  const momentOf = (j: DayJob) => j.issued[0]?.issuedAt ?? j.order.deliveredAt ?? j.order.waived?.at ?? '';
  jobs.sort((a, b) => momentOf(a).localeCompare(momentOf(b)) || a.order.number - b.order.number);

  const report = computeReport({
    from: day,
    to: day,
    orders: input.orders,
    invoices: input.invoices,
    items: input.items,
    expenses: input.expenses,
    payments: input.payments,
    closings: input.closings,
    incomes: input.incomes,
    partsCategoryId: input.partsCategoryId,
    stockExpenseIds: input.stockExpenseIds,
  });

  // ---- debts: as they stand now, and what today did to them ----
  const leftOnDebt = jobs.filter((j) => j.left && j.how === 'debt');
  const debtIncomes = ins.filter((x) => x.e.source === 'income' && x.e.category === 'debt');
  // A job's payment after its car left (on an earlier day) — a debt paid, as «Платежи» counts it.
  const paidLater = ins.filter((x) => {
    if (x.e.source !== 'payment' || !x.e.orderId || x.e.category !== 'order') return false;
    const o = ordersBy.get(x.e.orderId);
    return !!o?.deliveredAt && dubaiDate(o.deliveredAt) < day;
  });
  const debts = {
    customersFils: input.owed.customersFils,
    customers: input.owed.customers,
    newFils: leftOnDebt.reduce((s, j) => s + j.dueFils, 0),
    newCount: leftOnDebt.length,
    paidFils: sum(debtIncomes) + sum(paidLater),
    weFils: input.owed.weFils,
    we: input.owed.we,
    takenFils: money.creditFils,
    paidOffFils: outs.filter((x) => x.e.source === 'credit').reduce((s, x) => s + x.e.amountFils, 0),
  };

  // ---- what the owner should not miss ----
  const attention: DayAttention[] = [];
  const count = <K extends DayAttention['kind']>(kind: K, list: { fils: number }[]) => {
    if (list.length) attention.push({ kind, n: list.length, fils: list.reduce((s, x) => s + x.fils, 0) } as Extract<DayAttention, { kind: K }>);
  };
  if (cash.end < 0) attention.push({ kind: 'cashMinus', fils: cash.end });
  if (cash.closing) {
    if (cash.diffFils < 0) attention.push({ kind: 'short', fils: -cash.diffFils, ...(cash.closing.comment ? { comment: cash.closing.comment } : {}) });
    else if (cash.diffFils > 0) attention.push({ kind: 'over', fils: cash.diffFils, ...(cash.closing.comment ? { comment: cash.closing.comment } : {}) });
  } else if (dayCash.length) attention.push({ kind: 'notClosed', fils: cash.end });
  const asFils = (list: DayEntry[]) => list.map((x) => ({ fils: x.e.amountFils }));
  count('unsigned', asFils(outs.filter((x) => x.e.salary && x.e.method === 'cash' && !x.e.salary.signed)));
  count('noPhoto', asFils(outs.filter((x) => ((x.e.source === 'expense' && !x.e.salary) || x.e.source === 'credit') && !x.photo)));
  count('refund', asFils(outs.filter((x) => x.e.source === 'payment')));
  count('waived', jobs.filter((j) => j.how === 'waived').map((j) => ({ fils: j.writtenOffFils })));
  count('owner', jobs.filter((j) => j.how === 'owner').map((j) => ({ fils: j.order.waived?.fils ?? 0 })));
  count('debtOut', leftOnDebt.map((j) => ({ fils: j.dueFils })));
  count('credit', asFils(credits));
  if (report.partsLoose.ids.length) attention.push({ kind: 'loose', n: report.partsLoose.ids.length, fils: report.partsLoose.gross });
  count('late', late.map((x) => ({ fils: (x.e.kind === 'in' ? 1 : -1) * x.e.amountFils })));

  return {
    day,
    ins,
    outs,
    credits,
    late,
    money,
    cash,
    jobs,
    report,
    cars: { in: report.ordersReceived, out: report.ordersDelivered, here: input.hereNow },
    debts,
    attention,
  };
}

/** The money of the day as it ends: what came in less what went out (taken on credit is not money out). */
export const dayNet = (r: Pick<DayReport, 'money'>): number => r.money.inFils - r.money.outFils;
