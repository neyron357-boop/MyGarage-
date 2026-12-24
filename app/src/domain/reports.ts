import { dubaiDate, inRange } from './dates';
import { liveLines } from './flow';
import { paidNet } from './invoice';
import { firstOf, goneJob, heirsOf, jobOfCar, jobProfit, movedCosts, type CostCategories, type MovedCosts } from './profit';
import type { CashClosing, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The garage's report for a period. Every sum is with VAT (v0.22, the user's decision): money as it is received and paid — invoice
 * totals, parts as bought (`itemCostPaid`), expenses as on the receipt. VAT is not taken out or shown here; the accountant's CSV keeps it apart.
 *
 * v1.116 (the owner, 24/12: «внутри инвойса есть расходы на запчасти, на услуги… вот это разделить, оставить чистую прибыль из инвойса… то, что
 * не касается расходов данного автомобиля, не нужно минусовать из чистой прибыли других автомобилей»). A car's own costs go with its own
 * invoice; the garage's go apart:
 *
 *   invoices given − let go − what was spent on those cars = the invoices' profit
 *   + other money in (no invoice)                          = the net profit
 *   − the garage's own expenses (rent, salaries, tools…)   = the result of the day, the week, the month
 *
 * Bought in the period for other cars — not invoiced yet, or invoiced on another day — is in neither: it counts with that car's invoice, once
 * (`otherCars`). Until v1.116 every expense of the period was taken off every invoice of it: a day three cars' parts were bought for later read as
 * a loss. So the days add up to the month, and nothing counts twice.
 *
 * An invoice counts on its own day, as it is in force now: one cancelled by a credit note is no invoice, the new one is on its new day (until
 * v1.116 the credit note took the sum off another month). Money paid now for invoices from before the app is not this period's profit, as a debt
 * paid now for this app's invoice is not (`oldInvoicesPaid`). The garage owner's money given, handed back, moved between purses or put to even the
 * cash is neither earned nor spent (`aside`, domain/finance.ts `profitAside`).
 */

export interface ReportInput extends CostCategories {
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
  /** v1.79: the expenses that bought the garage's own stock (put on the shelf off their receipts) — not a job's parts to look for. */
  stockExpenseIds?: string[];
  /** v1.115: incomes and expenses that are no earning and no spending (domain/finance.ts `profitAside`), by their ids. */
  aside?: { incomes: ReadonlySet<string>; expenses: ReadonlySet<string> };
  /** v1.116: cash a seller gave back for a returned part (a cash movement) — off what the car cost. */
  refunds?: { orderId?: string; at: string; amountFils: number }[];
}

/** What one invoice brought: its car's money in, everything spent on that car whenever it was bought, what is left (v1.116). */
export interface JobResult {
  orderId: string;
  invoiceId: string;
  number: string;
  /** The invoice's day (Dubai). */
  day: string;
  /** The invoice's total, with VAT. */
  invoiced: number;
  /** Let go — closed «Без оплаты»: this money will not come. «Оплата у главного» is the garage's money and is not here. */
  waived: number;
  parts: number;
  outside: number;
  /** The car's other expenses. */
  other: number;
  spent: number;
  /** `invoiced − waived − spent`: what the job itself says («Прибыль» on it — `jobProfit`), before `stock` is taken off there. */
  profit: number;
  /** The garage's own stock parts on it, at their cost: paid for when they were bought (v1.79) — said on the row, in no sum here. */
  stock: number;
  /** Lines bought, with no purchase price anywhere: the profit is less than it says. */
  noCost: number;
  /** Still owed by the customer now. */
  unpaid: number;
}

/** An expense of the period that is on another car: counted with that car's invoice, not here. */
export interface OtherCar {
  orderId: string;
  gross: number;
  expenseIds: string[];
  /** The day of its invoice, when it has one (another period's); none — the car is still being worked on. */
  invoiceDay?: string;
}

export interface Report {
  ordersReceived: number;
  ordersDelivered: number;
  /** The invoices in force given in the period, each with what its car cost — the newest first. */
  jobs: JobResult[];
  /** Their totals with VAT. */
  revenueGross: number;
  /** The same by line: work, parts, the rest (fees, discounts) — they add up to `revenueGross`. */
  laborGross: number;
  partsGross: number;
  otherGross: number;
  writtenOffGross: number;
  /** What was spent on these cars, whenever it was bought. */
  jobCosts: { parts: number; outside: number; other: number; total: number };
  /** `revenueGross − writtenOffGross − jobCosts.total`. */
  invoicesProfit: number;
  /** Received without an invoice (gross, as received) — not the garage owner's money, not old invoices (below). */
  otherIncome: number;
  otherIncomeBy: { category: string; gross: number }[];
  /** «Чистая прибыль»: the invoices' and the other money in. */
  net: number;
  /** The garage's own expenses of the period: on no car — and on a car gone with no invoice, which nothing will ever pay for. */
  general: number;
  generalByCategory: { categoryId: string; gross: number; expenseIds: string[] }[];
  /** «Итог»: `net − general`. */
  result: number;
  /** Spent in the period on cars whose invoice is not of it — in no figure above. */
  otherCars: { gross: number; jobs: OtherCar[] };
  /** v1.115: paid in the period for invoices from before the app — in no figure above since v1.116. */
  oldInvoicesPaid: number;
  /** Everything spent in the period, whatever for. */
  expensesGross: number;
  /** Cash given back by sellers for cars gone with no invoice, or for none: off `general` already (its list says it as a line of its own). */
  generalBack: number;
  /**
   * «Запчасти» and «Подрядчики» of the period on no job (v0.99, audit Ф26; contractors' bills — v1.116): a scanned receipt is put on its
   * job by hand (v0.81) — until then the job's line cost and this expense both count. Said in the report, a tap away.
   */
  loose: { ids: string[]; gross: number };
  /** Of these invoices, still owed now. */
  unpaid: number;
  payments: { cash: number; card: number; transfer: number; cheque: number; outside: number };
  cashDiffFils: number;
  averageTicketGross: number;
}

const day = (iso?: string) => (iso ? dubaiDate(iso) : '');

/** Where an expense counts: with its car's invoice, with an invoice still to come, or with the garage's own. */
interface Placed {
  e: Expense;
  orderId?: string;
  /** Its car's invoice; none — `waiting` says whether there will be one. */
  job?: JobResult;
  waiting?: boolean;
}

/** The records read once: every invoice's result and every expense's place — any period is a sum of them. */
export interface ProfitBook {
  input: Omit<ReportInput, 'from' | 'to'>;
  jobs: JobResult[];
  lines: Map<string, Invoice['lines']>;
  placed: Placed[];
  /** Other money in, on its day: incomes, money kept on a job that went with no invoice. */
  other: { date: string; category: string; fils: number }[];
  old: { date: string; fils: number }[];
  /** Given back by a seller for a car no invoice will come for, or for none: off the garage's own expenses. */
  back: { date: string; fils: number }[];
}

const byKey = <T>(list: readonly T[], key: (x: T) => string | undefined): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!k) continue;
    const had = m.get(k);
    if (had) had.push(x);
    else m.set(k, [x]);
  }
  return m;
};

/** The invoice that counts: in force — one open for changes (v1.107) as it was until they are saved. */
const invoiceOf = (invoices: readonly Invoice[] | undefined): Invoice | undefined =>
  (invoices ?? []).filter((i) => i.type !== 'credit_note' && i.status === 'issued').sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];

export function profitBook(input: Omit<ReportInput, 'from' | 'to'>): ProfitBook {
  const expenses = input.expenses.filter((e) => !e.voidedAt && !input.aside?.expenses.has(e.id));
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const items = byKey(input.items, (i) => i.orderId);
  const invoices = byKey(input.invoices, (i) => i.orderId);
  const payments = byKey(input.payments, (p) => p.orderId);
  // A job split into two invoices: its receipts pay for the copy's lines too; one gone with no invoice — the copy goes on for it.
  const copied = new Set(input.orders.flatMap((o) => (o.copyOf ? [o.copyOf.id] : [])));
  const copies = byKey(input.orders.filter((o) => o.copyOf || copied.has(o.id)), (o) => firstOf(o, orders));
  const heirs = new Map([...copies.values()].flatMap((group) => [...heirsOf(group.map((o) => ({ id: o.id, invoiced: !!invoiceOf(invoices.get(o.id)), gone: goneJob(o) })))]));
  const now = (id: string | undefined) => (id ? (heirs.get(id) ?? id) : undefined);
  // Work outside knows the expense that paid for it: that expense is the job's, whatever is written on it; one on the car alone — its visit's.
  const paidFor = new Map<string, string>();
  for (const its of items.values()) for (const i of liveLines(its)) if (i.outsource?.expenseId) paidFor.set(i.outsource.expenseId, i.orderId);
  const visits = byKey(input.orders, (o) => o.vehicleId);
  const jobOf = (e: Expense) => now(paidFor.get(e.id) ?? e.orderId ?? (e.vehicleId ? jobOfCar(visits.get(e.vehicleId) ?? [], e.date) : undefined));
  const spentOn = byKey(expenses, jobOf);
  const refunds = byKey(input.refunds ?? [], (r) => now(r.orderId));
  const costs = (orderId: string) => ({
    items: items.get(orderId) ?? [],
    invoices: invoices.get(orderId) ?? [],
    expenses: spentOn.get(orderId) ?? [],
    partsCategoryId: input.partsCategoryId,
    outsideCategoryIds: input.outsideCategoryIds,
    refundFils: (refunds.get(orderId) ?? []).reduce((s, r) => s + r.amountFils, 0),
    // v1.79: a part off the garage's own stock was paid for when it was bought (an expense then, or before the app) — not again.
    stockPaid: true,
  });
  const moved = new Map<string, MovedCosts>();
  for (const group of copies.values()) for (const [id, m] of movedCosts(group.filter((o) => !!invoiceOf(invoices.get(o.id)) || !goneJob(o)).map((o) => ({ id: o.id, ...costs(o.id) })))) moved.set(id, m);

  const jobs = new Map<string, JobResult>();
  const lines: ProfitBook['lines'] = new Map();
  for (const [orderId, list] of invoices) {
    const inv = invoiceOf(list);
    if (!inv) continue;
    const order = orders.get(orderId);
    const p = jobProfit({ order: order ?? {}, ...costs(orderId), invoices: [inv], asGiven: true, moved: moved.get(orderId) });
    const waived = inv.totalFils - p.revenue;
    const settled = !order || !!order.imported?.history || !!order.waived;
    jobs.set(orderId, {
      orderId,
      invoiceId: inv.id,
      number: inv.number,
      day: day(inv.issuedAt),
      invoiced: inv.totalFils,
      waived,
      parts: p.parts,
      outside: p.outside,
      other: p.expenses,
      spent: p.spent,
      profit: p.profit,
      stock: p.stock,
      noCost: p.noCost,
      unpaid: settled ? 0 : Math.max(0, inv.totalFils - paidNet(payments.get(orderId) ?? [])),
    });
    lines.set(orderId, inv.lines);
  }

  // A car gone with no invoice in force (refused, closed for nothing, taken off the board): no invoice will ever pay for what it cost.
  const gone = goneJob;
  const placed = expenses.map((e): Placed => {
    const orderId = jobOf(e);
    if (!orderId) return { e };
    const job = jobs.get(orderId);
    return { e, orderId, job, waiting: !job && !gone(orders.get(orderId)) };
  });
  const back: ProfitBook['back'] = [];
  for (const r of input.refunds ?? []) {
    const id = now(r.orderId);
    if (!id || (!jobs.has(id) && gone(orders.get(id)))) back.push({ date: day(r.at), fils: r.amountFils });
  }

  // A debt payment went to its jobs' invoices (counted already): only what no job owed is money in of its own.
  const toJobs = new Map<string, number>();
  for (const p of input.payments) if (p.incomeId) toJobs.set(p.incomeId, (toJobs.get(p.incomeId) ?? 0) + (p.kind === 'refund' ? -p.amountFils : p.amountFils));
  const other: ProfitBook['other'] = [];
  const old: ProfitBook['old'] = [];
  for (const i of input.incomes ?? []) {
    if (i.voidedAt || input.aside?.incomes.has(i.id)) continue;
    if (i.category !== 'debt') {
      other.push({ date: i.date, category: i.category, fils: i.amountFils });
      continue;
    }
    const rest = Math.max(0, i.amountFils - (toJobs.get(i.id) ?? 0));
    const before = Math.min(rest, (i.historyParts ?? []).reduce((s, p) => s + p.amountFils, 0));
    if (before) old.push({ date: i.date, fils: before });
    if (rest > before) other.push({ date: i.date, category: i.category, fils: rest - before });
  }
  // Money kept on a job that went with no invoice (a prepayment of a refused job): nothing else says it.
  const paid = (p: Payment) => (p.kind === 'refund' ? -p.amountFils : p.amountFils);
  for (const p of input.payments) {
    const o = orders.get(p.orderId);
    if (!o || jobs.has(p.orderId) || !gone(o) || o.imported?.history || heirs.has(o.id)) continue;
    other.push({ date: day(p.receivedAt), category: 'kept', fils: paid(p) });
  }
  // (Its copy goes on: the money was for the copy's invoice — in it already; only what is over that invoice is kept.)
  for (const [from, heir] of heirs) {
    const job = jobs.get(heir);
    const kept = payments.get(from);
    if (!job || !kept?.length) continue;
    const over = Math.min(paidNet(kept), paidNet(kept) + paidNet(payments.get(heir) ?? []) - (job.invoiced - job.waived));
    if (over > 0) other.push({ date: day(kept.map((p) => p.receivedAt).sort().at(-1)), category: 'kept', fils: over });
  }
  return { input, jobs: [...jobs.values()].sort((a, b) => b.day.localeCompare(a.day) || b.number.localeCompare(a.number, 'en', { numeric: true })), lines, placed, other, old, back };
}

export function reportOf(book: ProfitBook, from: string, to: string): Report {
  const { input } = book;
  const inDays = (d: string) => !!d && inRange(d, from, to);
  const inPeriod = (iso?: string) => inDays(day(iso));
  const jobs = book.jobs.filter((j) => inDays(j.day));
  const sum = <T>(list: readonly T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
  const r: Report = {
    ordersReceived: input.orders.filter((o) => inPeriod(o.arrivedAt)).length,
    ordersDelivered: input.orders.filter((o) => inPeriod(o.deliveredAt)).length,
    jobs,
    revenueGross: sum(jobs, (j) => j.invoiced),
    laborGross: 0,
    partsGross: 0,
    otherGross: 0,
    writtenOffGross: sum(jobs, (j) => j.waived),
    jobCosts: { parts: sum(jobs, (j) => j.parts), outside: sum(jobs, (j) => j.outside), other: sum(jobs, (j) => j.other), total: sum(jobs, (j) => j.spent) },
    invoicesProfit: sum(jobs, (j) => j.profit),
    otherIncome: 0,
    otherIncomeBy: [],
    net: 0,
    general: 0,
    generalByCategory: [],
    result: 0,
    otherCars: { gross: 0, jobs: [] },
    oldInvoicesPaid: sum(book.old.filter((x) => inDays(x.date)), (x) => x.fils),
    expensesGross: 0,
    generalBack: 0,
    loose: { ids: [], gross: 0 },
    unpaid: sum(jobs, (j) => j.unpaid),
    payments: { cash: 0, card: 0, transfer: 0, cheque: 0, outside: 0 },
    cashDiffFils: 0,
    averageTicketGross: 0,
  };
  for (const j of jobs)
    for (const l of book.lines.get(j.orderId) ?? []) {
      if (l.kind === 'labor') r.laborGross += l.gross;
      else if (l.kind === 'part') r.partsGross += l.gross;
      else r.otherGross += l.gross;
    }

  const stock = new Set(input.stockExpenseIds ?? []);
  const byCat = new Map<string, { categoryId: string; gross: number; expenseIds: string[] }>();
  const cat = (categoryId: string) => {
    let c = byCat.get(categoryId);
    if (!c) byCat.set(categoryId, (c = { categoryId, gross: 0, expenseIds: [] }));
    return c;
  };
  const cars = new Map<string, OtherCar>();
  for (const { e, orderId, job, waiting } of book.placed) {
    if (!inDays(e.date)) continue;
    r.expensesGross += e.amountFils;
    if (orderId && (job || waiting)) {
      // (On a car invoiced in these very days: already in what its invoice cost.)
      if (job && inDays(job.day)) continue;
      let c = cars.get(orderId);
      if (!c) cars.set(orderId, (c = { orderId, gross: 0, expenseIds: [], ...(job ? { invoiceDay: job.day } : {}) }));
      c.gross += e.amountFils;
      c.expenseIds.push(e.id);
      continue;
    }
    r.general += e.amountFils;
    const c = cat(e.categoryId);
    c.gross += e.amountFils;
    c.expenseIds.push(e.id);
    if (!orderId && (e.categoryId === input.partsCategoryId || !!input.outsideCategoryIds?.includes(e.categoryId)) && !stock.has(e.id)) {
      r.loose.ids.push(e.id);
      r.loose.gross += e.amountFils;
    }
  }
  for (const b of book.back)
    if (inDays(b.date)) {
      r.general -= b.fils;
      r.generalBack += b.fils;
    }
  r.generalByCategory = [...byCat.values()].sort((a, b) => b.gross - a.gross);
  r.otherCars = { gross: sum([...cars.values()], (c) => c.gross), jobs: [...cars.values()].sort((a, b) => b.gross - a.gross) };

  const byIncome = new Map<string, number>();
  for (const x of book.other) if (inDays(x.date)) byIncome.set(x.category, (byIncome.get(x.category) ?? 0) + x.fils);
  r.otherIncomeBy = [...byIncome].map(([category, gross]) => ({ category, gross })).filter((x) => x.gross).sort((a, b) => b.gross - a.gross);
  r.otherIncome = sum(r.otherIncomeBy, (x) => x.gross);

  for (const p of input.payments) {
    if (!inPeriod(p.receivedAt)) continue;
    r.payments[p.method] += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  }
  for (const c of input.closings) if (inRange(c.date, from, to)) r.cashDiffFils += c.diffFils;

  r.net = r.invoicesProfit + r.otherIncome;
  r.result = r.net - r.general;
  const sales = jobs.filter((j) => j.invoiced > 0).length;
  r.averageTicketGross = sales ? Math.round(r.revenueGross / sales) : 0;
  return r;
}

export const computeReport = (input: ReportInput): Report => reportOf(profitBook(input), input.from, input.to);

/** The net profit and the garage's own expenses, day by day (or month by month) — the bars of the overview. The same sums as `reportOf`. */
export interface ProfitStep {
  /** The day, or the month (`YYYY-MM`). */
  at: string;
  net: number;
  general: number;
}

export function profitSteps(book: ProfitBook, from: string, to: string, by: 'day' | 'month'): ProfitStep[] {
  const steps = new Map<string, ProfitStep>();
  const step = (d: string) => {
    const at = by === 'day' ? d : d.slice(0, 7);
    let s = steps.get(at);
    if (!s) steps.set(at, (s = { at, net: 0, general: 0 }));
    return s;
  };
  for (const j of book.jobs) if (inRange(j.day, from, to)) step(j.day).net += j.profit;
  for (const x of book.other) if (inRange(x.date, from, to)) step(x.date).net += x.fils;
  for (const { e, job, waiting } of book.placed) if (!job && !waiting && inRange(e.date, from, to)) step(e.date).general += e.amountFils;
  for (const b of book.back) if (inRange(b.date, from, to)) step(b.date).general -= b.fils;
  return [...steps.values()].sort((a, b) => a.at.localeCompare(b.at));
}
