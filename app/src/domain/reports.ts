import { dubaiDate, inRange } from './dates';
import { activeInvoice } from './invoice';
import { itemCostPaid } from './items';
import { partsPaid } from './profit';
import type { CashClosing, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The owner's report for a period. Every sum is with VAT (v0.22, the user's decision): money as it is
 * received and paid — invoice totals, parts as bought (cost × qty + the seller's VAT — `itemCostPaid`),
 * expenses as on the receipt. A job's parts bought as its expenses in «Запчасти» are those expenses: only what its
 * lines cost beyond them is a cost of its own (v0.31 — the same purchase was counted twice). VAT is not taken out or shown here; the accountant's CSV keeps it apart.
 *
 * The net profit (v1.115, the owner's note №134: «нигде не могу найти блока чистой прибыли с вычетом всех расходов») is this report's:
 * the Money Tracker says the same figure of the same days (services/report.ts). Money the owner gave the cash box, handed back to him,
 * moved between purses or put to even the cash is neither earned nor spent (`aside`, domain/finance.ts `profitAside`) — until v1.115 the
 * owner's own money counted as income; invoices from before the app paid now are said apart (`oldInvoicesPaid`): this work was done earlier.
 */

export interface ReportInput {
  from: string; // YYYY-MM-DD inclusive (Dubai)
  to: string;
  orders: Order[];
  invoices: Invoice[];
  items: OrderItem[];
  expenses: Expense[];
  payments: Payment[];
  closings: CashClosing[];
  /** Money received without an invoice (items sold, small jobs). */
  incomes?: Income[];
  /** The money book's «Запчасти» (`code: 'parts'`): a job's expenses there are what its parts were bought for. */
  partsCategoryId?: string;
  /** v1.79: the expenses that bought the garage's own stock (put on the shelf off their receipts) — not a job's parts to look for. */
  stockExpenseIds?: string[];
  /** v1.115: incomes and expenses that are no earning and no spending (domain/finance.ts `profitAside`), by their ids. */
  aside?: { incomes: ReadonlySet<string>; expenses: ReadonlySet<string> };
}

export interface Report {
  ordersReceived: number;
  ordersDelivered: number;
  /** Invoices of the period with VAT, credit notes less. */
  revenueGross: number;
  /** The same by line: work, parts, the rest (fees, discounts) — they add up to `revenueGross`. */
  laborGross: number;
  partsGross: number;
  otherGross: number;
  /** Parts of the jobs invoiced in the period, as bought (`itemCostPaid`), beyond what their «Запчасти» expenses paid. */
  partsCostGross: number;
  /** Expenses dated in the period, as paid. */
  expensesGross: number;
  expensesByCategory: { categoryId: string; gross: number }[];
  /**
   * «Запчасти» expenses of the period with no job on them (v0.99, audit Ф26): a scanned receipt is put on its job by
   * hand (v0.81) — until then the job's line cost and this expense both count. Said in the report, a tap away.
   */
  partsLoose: { ids: string[]; gross: number };
  /** Received without an invoice (gross, as received) — not the owner's money, not old invoices (below). */
  otherIncome: number;
  /** v1.115: invoices from before the app paid in the period: never in this app's revenue — counted when their money came. */
  oldInvoicesPaid: number;
  /**
   * Let go in the period — jobs closed «Без оплаты» (`closeUnpaid`): their invoice is in the revenue, the money will not
   * come. Off the profit, as `jobProfit` takes it off the job's; «Оплата у главного» is the garage's money and stays.
   */
  writtenOffGross: number;
  grossProfit: number;
  payments: { cash: number; card: number; transfer: number; cheque: number; outside: number };
  cashDiffFils: number;
  averageTicketGross: number;
}

const day = (iso?: string) => (iso ? dubaiDate(iso) : '');

export function computeReport(input: ReportInput): Report {
  const { from, to } = input;
  const expenses = input.aside?.expenses.size ? input.expenses.filter((e) => !input.aside!.expenses.has(e.id)) : input.expenses;
  const inPeriod = (iso?: string) => !!iso && inRange(day(iso), from, to);

  const r: Report = {
    ordersReceived: input.orders.filter((o) => inPeriod(o.arrivedAt)).length,
    ordersDelivered: input.orders.filter((o) => inPeriod(o.deliveredAt)).length,
    revenueGross: 0,
    laborGross: 0,
    partsGross: 0,
    otherGross: 0,
    partsCostGross: 0,
    expensesGross: 0,
    expensesByCategory: [],
    partsLoose: { ids: [], gross: 0 },
    otherIncome: 0,
    oldInvoicesPaid: 0,
    writtenOffGross: 0,
    grossProfit: 0,
    payments: { cash: 0, card: 0, transfer: 0, cheque: 0, outside: 0 },
    cashDiffFils: 0,
    averageTicketGross: 0,
  };

  // Revenue: invoices issued in the period, credit notes subtract.
  // The average ticket is per job (audit 27/11): an invoice cancelled by a credit note and issued again is one sale,
  // not two — a job counts when what it was invoiced in the period, less its credit notes, is above nothing.
  const netByJob = new Map<string, number>();
  for (const inv of input.invoices) {
    if (!inPeriod(inv.issuedAt)) continue;
    const sign = inv.type === 'credit_note' ? -1 : 1;
    netByJob.set(inv.orderId, (netByJob.get(inv.orderId) ?? 0) + sign * inv.totalFils);
    r.revenueGross += sign * inv.totalFils;
    for (const l of inv.lines) {
      if (l.kind === 'labor') r.laborGross += sign * l.gross;
      else if (l.kind === 'part') r.partsGross += sign * l.gross;
      else r.otherGross += sign * l.gross;
    }
  }

  // Cost of parts for orders invoiced in the period (only invoices that are still active).
  const activeOrders = new Set(
    input.invoices
      .filter((i) => i.type !== 'credit_note' && i.status === 'issued' && inPeriod(i.issuedAt))
      .map((i) => i.orderId),
  );
  const linesCost = new Map<string, number>();
  for (const it of input.items) {
    if (!activeOrders.has(it.orderId)) continue;
    // v1.79: a part off the garage's own stock was paid for when it was bought (an expense then, or before the app) — not again
    if (it.kind !== 'part' || it.approvalState !== 'approved' || it.customerSupplied || it.fromStock) continue;
    linesCost.set(it.orderId, (linesCost.get(it.orderId) ?? 0) + itemCostPaid(it));
  }
  // The job's «Запчасти» expenses (whenever dated — they count in their own period) bought the same parts.
  for (const [orderId, cost] of linesCost) {
    const paid = partsPaid(expenses.filter((e) => e.orderId === orderId), input.partsCategoryId);
    r.partsCostGross += Math.max(0, cost - paid);
  }

  const stockBought = new Set(input.stockExpenseIds ?? []);
  const byCat = new Map<string, number>();
  for (const e of expenses) {
    if (e.voidedAt || !inRange(e.date, from, to)) continue;
    r.expensesGross += e.amountFils;
    byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? 0) + e.amountFils);
    if (input.partsCategoryId && e.categoryId === input.partsCategoryId && !e.orderId && !stockBought.has(e.id)) {
      r.partsLoose.ids.push(e.id);
      r.partsLoose.gross += e.amountFils;
    }
  }
  r.expensesByCategory = [...byCat.entries()].map(([categoryId, gross]) => ({ categoryId, gross })).sort((a, b) => b.gross - a.gross);

  for (const p of input.payments) {
    if (!inPeriod(p.receivedAt)) continue;
    r.payments[p.method] += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  }
  for (const c of input.closings) if (inRange(c.date, from, to)) r.cashDiffFils += c.diffFils;
  // A debt payment went to its jobs' invoices (revenue already): only what no job owed is income of its own.
  const toJobs = new Map<string, number>();
  for (const p of input.payments) if (p.incomeId) toJobs.set(p.incomeId, (toJobs.get(p.incomeId) ?? 0) + (p.kind === 'refund' ? -p.amountFils : p.amountFils));
  for (const i of input.incomes ?? []) {
    if (i.voidedAt || !inRange(i.date, from, to) || input.aside?.incomes.has(i.id)) continue;
    if (i.category !== 'debt') {
      r.otherIncome += i.amountFils;
      continue;
    }
    const rest = Math.max(0, i.amountFils - (toJobs.get(i.id) ?? 0));
    const old = Math.min(rest, (i.historyParts ?? []).reduce((s, p) => s + p.amountFils, 0));
    r.oldInvoicesPaid += old;
    r.otherIncome += rest - old;
  }

  // Written off when it was let go; only what an invoice put into the revenue (a job never invoiced added nothing).
  const invoicesOf = new Map<string, Invoice[]>();
  for (const inv of input.invoices) {
    const list = invoicesOf.get(inv.orderId);
    if (list) list.push(inv);
    else invoicesOf.set(inv.orderId, [inv]);
  }
  for (const o of input.orders) {
    const w = o.waived;
    if (!w || w.via === 'owner' || w.fils <= 0 || !inPeriod(w.at)) continue;
    const inv = activeInvoice(invoicesOf.get(o.id) ?? []);
    if (inv) r.writtenOffGross += Math.min(w.fils, inv.totalFils);
  }

  r.grossProfit = r.revenueGross + r.oldInvoicesPaid + r.otherIncome - r.writtenOffGross - r.partsCostGross - r.expensesGross;
  const salesCount = [...netByJob.values()].filter((v) => v > 0).length;
  r.averageTicketGross = salesCount ? Math.round(r.revenueGross / salesCount) : 0;
  return r;
}
