import { dubaiDate, inRange } from './dates';
import { activeInvoice } from './invoice';
import { itemCostPaid } from './items';
import { partsPaid } from './profit';
import type { CashClosing, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The owner's report for a period. Every sum is with VAT (v0.22, the user's decision): money as it is
 * received and paid — invoice totals, parts as bought (cost × qty + the seller's VAT — `itemCostPaid`),
 * expenses as on the receipt. A job's parts bought as its expenses in «Запчасти» are those expenses: only what its
 * lines cost beyond them is a cost of its own (v0.31 — the same purchase was counted twice).
 *
 * v1.56.8 (the owner: «для владельца доход разделить отдельно налог и составить чистый доход без налога… во всех позициях
 * расходов — сумма без налога, и сумма налога… но чтобы хауса не было»): the same figures without VAT too (`…Net`), and VAT in
 * one place — taken from customers (invoices), paid to sellers (parts as bought, receipts), to pay. The screen and the PDF show
 * the figures without VAT, VAT only in its own block; the gross ones stay for the day's summary.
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
}

export interface Report {
  ordersReceived: number;
  ordersDelivered: number;
  /** Invoices of the period with VAT, credit notes less. */
  revenueGross: number;
  /** v1.56.8: the invoices without VAT and their VAT (`revenueNet + revenueVat = revenueGross`). */
  revenueNet: number;
  revenueVat: number;
  /** The same by line: work, parts, the rest (fees, discounts) — they add up to `revenueGross`. */
  laborGross: number;
  partsGross: number;
  otherGross: number;
  /** The same without VAT — they add up to `revenueNet`. */
  laborNet: number;
  partsNet: number;
  otherNet: number;
  /** Parts of the jobs invoiced in the period, as bought (`itemCostPaid`), beyond what their «Запчасти» expenses paid. */
  partsCostGross: number;
  /** The same without the seller's VAT, and that VAT. */
  partsCostNet: number;
  partsCostVat: number;
  /** Expenses dated in the period, as paid. */
  expensesGross: number;
  /** Without the VAT of their receipts (`Expense.vatFils`), and that VAT. */
  expensesNet: number;
  expensesVat: number;
  expensesByCategory: { categoryId: string; gross: number; net: number; vat: number }[];
  /**
   * «Запчасти» expenses of the period with no job on them (v0.99, audit Ф26): a scanned receipt is put on its job by
   * hand (v0.81) — until then the job's line cost and this expense both count. Said in the report, a tap away.
   */
  partsLoose: { ids: string[]; gross: number; net: number };
  /** Received without an invoice (gross, as received). */
  otherIncome: number;
  /**
   * Let go in the period — jobs closed «Без оплаты» (`closeUnpaid`): their invoice is in the revenue, the money will not
   * come. Off the profit, as `jobProfit` takes it off the job's; «Оплата у главного» is the garage's money and stays.
   */
  writtenOffGross: number;
  /** Its share without VAT. */
  writtenOffNet: number;
  grossProfit: number;
  /**
   * v1.56.8: the profit without VAT — invoices without VAT + other income − let go without VAT − parts and expenses without
   * VAT. Other income has no VAT written, it counts as received.
   */
  netProfit: number;
  /** VAT taken from customers (invoices) less VAT paid to sellers (parts, receipts) — to pay. */
  vatDue: number;
  /** VAT paid to sellers: `partsCostVat + expensesVat`. */
  vatPaid: number;
  payments: { cash: number; card: number; transfer: number; outside: number };
  cashDiffFils: number;
  averageTicketGross: number;
  /** The same without VAT. */
  averageTicketNet: number;
}

const day = (iso?: string) => (iso ? dubaiDate(iso) : '');

export function computeReport(input: ReportInput): Report {
  const { from, to } = input;
  const inPeriod = (iso?: string) => !!iso && inRange(day(iso), from, to);

  const r: Report = {
    ordersReceived: input.orders.filter((o) => inPeriod(o.arrivedAt)).length,
    ordersDelivered: input.orders.filter((o) => inPeriod(o.deliveredAt)).length,
    revenueGross: 0,
    revenueNet: 0,
    revenueVat: 0,
    laborGross: 0,
    partsGross: 0,
    otherGross: 0,
    laborNet: 0,
    partsNet: 0,
    otherNet: 0,
    partsCostGross: 0,
    partsCostNet: 0,
    partsCostVat: 0,
    expensesGross: 0,
    expensesNet: 0,
    expensesVat: 0,
    expensesByCategory: [],
    partsLoose: { ids: [], gross: 0, net: 0 },
    otherIncome: 0,
    writtenOffGross: 0,
    writtenOffNet: 0,
    grossProfit: 0,
    netProfit: 0,
    vatDue: 0,
    vatPaid: 0,
    payments: { cash: 0, card: 0, transfer: 0, outside: 0 },
    cashDiffFils: 0,
    averageTicketGross: 0,
    averageTicketNet: 0,
  };

  // Revenue: invoices issued in the period, credit notes subtract.
  // The average ticket is per job (audit 27/11): an invoice cancelled by a credit note and issued again is one sale,
  // not two — a job counts when what it was invoiced in the period, less its credit notes, is above nothing.
  const netByJob = new Map<string, number>();
  const withoutVat = new Map<string, number>();
  for (const inv of input.invoices) {
    if (!inPeriod(inv.issuedAt)) continue;
    const sign = inv.type === 'credit_note' ? -1 : 1;
    netByJob.set(inv.orderId, (netByJob.get(inv.orderId) ?? 0) + sign * inv.totalFils);
    withoutVat.set(inv.orderId, (withoutVat.get(inv.orderId) ?? 0) + sign * inv.subtotalFils);
    r.revenueGross += sign * inv.totalFils;
    r.revenueNet += sign * inv.subtotalFils;
    r.revenueVat += sign * inv.vatFils;
    for (const l of inv.lines) {
      if (l.kind === 'labor') {
        r.laborGross += sign * l.gross;
        r.laborNet += sign * l.net;
      } else if (l.kind === 'part') {
        r.partsGross += sign * l.gross;
        r.partsNet += sign * l.net;
      } else {
        r.otherGross += sign * l.gross;
        r.otherNet += sign * l.net;
      }
    }
  }

  // Cost of parts for orders invoiced in the period (only invoices that are still active).
  const activeOrders = new Set(
    input.invoices
      .filter((i) => i.type !== 'credit_note' && i.status === 'issued' && inPeriod(i.issuedAt))
      .map((i) => i.orderId),
  );
  const linesCost = new Map<string, { gross: number; net: number }>();
  for (const it of input.items) {
    if (!activeOrders.has(it.orderId)) continue;
    if (it.kind !== 'part' || it.approvalState !== 'approved' || it.customerSupplied) continue;
    const c = linesCost.get(it.orderId) ?? { gross: 0, net: 0 };
    c.gross += itemCostPaid(it);
    c.net += itemCostPaid({ ...it, purchaseVatFils: 0, vatRateBp: 0 });
    linesCost.set(it.orderId, c);
  }
  // The job's «Запчасти» expenses (whenever dated — they count in their own period) bought the same parts.
  for (const [orderId, cost] of linesCost) {
    const paid = partsPaid(input.expenses.filter((e) => e.orderId === orderId), input.partsCategoryId);
    const over = Math.max(0, cost.gross - paid);
    // What is beyond those expenses, without VAT — in the lines' own share of it.
    const net = cost.gross > 0 ? Math.round((over * cost.net) / cost.gross) : 0;
    r.partsCostGross += over;
    r.partsCostNet += net;
    r.partsCostVat += over - net;
  }

  const byCat = new Map<string, { gross: number; vat: number }>();
  for (const e of input.expenses) {
    if (e.voidedAt || !inRange(e.date, from, to)) continue;
    // The receipt's VAT, never more than the receipt.
    const vat = Math.max(0, Math.min(e.amountFils, e.vatFils ?? 0));
    r.expensesGross += e.amountFils;
    r.expensesVat += vat;
    const c = byCat.get(e.categoryId) ?? { gross: 0, vat: 0 };
    c.gross += e.amountFils;
    c.vat += vat;
    byCat.set(e.categoryId, c);
    if (input.partsCategoryId && e.categoryId === input.partsCategoryId && !e.orderId) {
      r.partsLoose.ids.push(e.id);
      r.partsLoose.gross += e.amountFils;
      r.partsLoose.net += e.amountFils - vat;
    }
  }
  r.expensesNet = r.expensesGross - r.expensesVat;
  r.expensesByCategory = [...byCat.entries()]
    .map(([categoryId, c]) => ({ categoryId, gross: c.gross, net: c.gross - c.vat, vat: c.vat }))
    .sort((a, b) => b.gross - a.gross);

  for (const p of input.payments) {
    if (!inPeriod(p.receivedAt)) continue;
    r.payments[p.method] += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  }
  for (const c of input.closings) if (inRange(c.date, from, to)) r.cashDiffFils += c.diffFils;
  // A debt payment went to its jobs' invoices (revenue already): only what no job owed is income of its own.
  const toJobs = new Map<string, number>();
  for (const p of input.payments) if (p.incomeId) toJobs.set(p.incomeId, (toJobs.get(p.incomeId) ?? 0) + (p.kind === 'refund' ? -p.amountFils : p.amountFils));
  for (const i of input.incomes ?? []) if (!i.voidedAt && inRange(i.date, from, to)) r.otherIncome += i.category === 'debt' ? Math.max(0, i.amountFils - (toJobs.get(i.id) ?? 0)) : i.amountFils;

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
    if (!inv) continue;
    const off = Math.min(w.fils, inv.totalFils);
    r.writtenOffGross += off;
    r.writtenOffNet += inv.totalFils > 0 ? Math.round((off * inv.subtotalFils) / inv.totalFils) : 0;
  }

  r.grossProfit = r.revenueGross + r.otherIncome - r.writtenOffGross - r.partsCostGross - r.expensesGross;
  r.netProfit = r.revenueNet + r.otherIncome - r.writtenOffNet - r.partsCostNet - r.expensesNet;
  r.vatPaid = r.partsCostVat + r.expensesVat;
  r.vatDue = r.revenueVat - r.vatPaid;
  const sales = [...netByJob.entries()].filter(([, v]) => v > 0);
  const salesCount = sales.length;
  r.averageTicketGross = salesCount ? Math.round(r.revenueGross / salesCount) : 0;
  r.averageTicketNet = salesCount ? Math.round(sales.reduce((sum, [id]) => sum + (withoutVat.get(id) ?? 0), 0) / salesCount) : 0;
  return r;
}
