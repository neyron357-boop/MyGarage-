import { dubaiDate, inRange } from './dates';
import { liveLines } from './flow';
import { firstOf } from './jobCopy';
import type { CarOwed, UnpaidCars } from './monthMoney';
import { goneJob, heirsOf, jobOfCar, jobProfit, movedCosts, type CostCategories, type MovedCosts } from './profit';
import type { CashClosing, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The garage's report for a period. Every sum is with VAT (v0.22, the user's decision): money as it is received and paid — what customers
 * paid, parts as bought (`itemCostPaid`), expenses as on the receipt. VAT is not taken out or shown here; the accountant's CSV keeps it apart.
 *
 * v1.117 (the manager, 24/12: «неоплаченных не отображать, не считать… только если оплатили фактически и записал — тогда чтобы считалось как
 * прибыль»): only money that came in is profit. v1.116 of the same day («внутри инвойса есть расходы на запчасти, на услуги… вот это
 * разделить… то, что не касается расходов данного автомобиля, не нужно минусовать из чистой прибыли других автомобилей») stands: a car's own
 * costs go with its own invoice, the garage's go apart:
 *
 *   paid by customers for invoices − what was spent on those cars = the invoices' profit
 *   + paid for invoices from before the app + other money in       = the net profit
 *   − the garage's own expenses (rent, salaries, tools…)           = the result of the day, the week, the month
 *
 * On which day (`stepsOf`): the day the customer paid — not before the invoice's own day (a prepayment waits for it: `prepaid`). Paid in part:
 * the money covers what was spent on the car first, what is over is profit — so a car half paid never shows a profit that is not there, nor a
 * loss that may not come. Paid whole, or closed «Без оплаты» (no more will come): all its cost counts, a loss too. «Оплата у главного» is money
 * paid. An invoice nobody has paid is in no figure here — «Долги» say who owes; what was spent on its car is said apart (`otherCars`), as is what
 * was bought for cars still being worked on: it counts when they are paid, once. So the days add up to the month, and nothing counts twice.
 *
 * What a car cost is the same whenever it was bought, and on whatever terms (parts taken on credit are a cost all the same: the garage owes
 * them). The garage owner's money given, handed back, moved between purses or put to even the cash is neither earned nor spent (`aside`,
 * domain/finance.ts `profitAside`).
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

/** What one invoice brought in the period: paid for it, what of its car's cost that covered, what is left (v1.117; v1.116 — the invoice, paid or not). */
export interface JobResult {
  orderId: string;
  invoiceId: string;
  number: string;
  /** The day it was paid (Dubai) — the last of the period, when it was in parts. */
  day: string;
  /** Paid by the customer in the period, a refund less. */
  received: number;
  parts: number;
  outside: number;
  /** The car's other expenses. */
  other: number;
  spent: number;
  /** `received − spent`; of an invoice paid whole — what the job itself says («Прибыль» on it — `jobProfit`), before `stock` is taken off there. */
  profit: number;
  /** Not paid whole by the end of the period: how much is by then, of what the invoice says, and what its car cost in all. */
  part?: { paid: number; invoiced: number; spent: number };
  /** Closed «Без оплаты»: the rest of the money will not come. */
  free?: boolean;
  /** «Оплата у главного»: paid to the garage's owner. */
  toOwner?: boolean;
  /** The garage's own stock parts on it, at their cost: paid for when they were bought (v1.79) — said on the row, in no sum here. */
  stock: number;
  /** Lines bought, with no purchase price anywhere: the profit is less than it says. */
  noCost: number;
}

/** Spent in the period on a car that no money of the period was for: counted when it is paid, not here. */
export interface OtherCar {
  orderId: string;
  gross: number;
  expenseIds: string[];
  /** Its invoice is out; none — the car is still being worked on. */
  invoiced?: boolean;
  /** Paid whole: the day its cost counted. */
  paidOn?: string;
  /** Paid in part by now. */
  part?: { paid: number; invoiced: number };
  /** Closed «Без оплаты» in another period. */
  free?: boolean;
}

export interface Report {
  ordersReceived: number;
  ordersDelivered: number;
  /** The invoices paid in the period, wholly or in part, each with what its car cost — the last paid first. */
  jobs: JobResult[];
  /** What customers paid for them. */
  received: number;
  /** The same by what the invoices are for: work, parts, the rest (fees, discounts) — they add up to `received`. */
  laborGross: number;
  partsGross: number;
  otherGross: number;
  /** What was spent on these cars, whenever it was bought. */
  jobCosts: { parts: number; outside: number; other: number; total: number };
  /** `received − jobCosts.total`. */
  invoicesProfit: number;
  /** v1.115: paid in the period for invoices from before the app (what those cars cost was never written here). */
  oldInvoicesPaid: number;
  /** Received without an invoice (gross, as received) — not the garage owner's money, not old invoices (above). */
  otherIncome: number;
  otherIncomeBy: { category: string; gross: number }[];
  /** «Чистая прибыль»: `invoicesProfit + oldInvoicesPaid + otherIncome`. */
  net: number;
  /** The garage's own expenses of the period: on no car — and on a car gone with no invoice, which nothing will ever pay for. */
  general: number;
  generalByCategory: { categoryId: string; gross: number; expenseIds: string[] }[];
  /** «Итог»: `net − general`. */
  result: number;
  /** Spent in the period on cars not paid for in it — in no figure above. */
  otherCars: { gross: number; jobs: OtherCar[] };
  /** Paid in the period before there is an invoice — in no figure above: it counts on the invoice's day. */
  prepaid: { gross: number; jobs: { orderId: string; fils: number; countsOn?: string }[] };
  /** Everything spent in the period, whatever for. */
  expensesGross: number;
  /** Cash given back by sellers for cars gone with no invoice, or for none: off `general` already (its list says it as a line of its own). */
  generalBack: number;
  /**
   * «Запчасти» and «Подрядчики» of the period on no job (v0.99, audit Ф26; contractors' bills — v1.116): a scanned receipt is put on its
   * job by hand (v0.81) — until then the job's line cost and this expense both count. Said in the report, a tap away.
   */
  loose: { ids: string[]; gross: number };
  payments: { cash: number; card: number; transfer: number; cheque: number; outside: number };
  cashDiffFils: number;
  averageTicketGross: number;
}

const day = (iso?: string) => (iso ? dubaiDate(iso) : '');

/** A day of a job's money: what came in for its invoice, and what of its car's cost that covered. */
interface JobStep {
  day: string;
  received: number;
  parts: number;
  outside: number;
  other: number;
}

/** A job with an invoice in force: what its car cost, and its money day by day. */
interface BookJob {
  orderId: string;
  invoiceId: string;
  number: string;
  invoiced: number;
  cost: { parts: number; outside: number; other: number; total: number };
  stock: number;
  noCost: number;
  free: boolean;
  toOwner: boolean;
  steps: JobStep[];
  /** Which split it is of («Дублировать»: one job, two invoices). */
  split: string;
  /** Its «Запчасти» receipts paid for the lines of the split's other half too. */
  gave: boolean;
}

/** Where an expense counts: with its car's invoice, with an invoice still to come, or with the garage's own. */
interface Placed {
  e: Expense;
  orderId?: string;
  /** Its car's invoice; none — `waiting` says whether there will be one. */
  job?: BookJob;
  waiting?: boolean;
}

/** The records read once: every invoice's money and every expense's place — any period is a sum of them. */
export interface ProfitBook {
  input: Omit<ReportInput, 'from' | 'to'>;
  jobs: BookJob[];
  lines: Map<string, Invoice['lines']>;
  placed: Placed[];
  /** Other money in, on its day: incomes, money kept on a job that went with no invoice. */
  other: { date: string; category: string; fils: number }[];
  old: { date: string; fils: number }[];
  /** Paid before the invoice's day (`counts` — that day; none — no invoice yet). */
  early: { date: string; counts?: string; orderId: string; fils: number }[];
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

const netOf = (p: Payment) => (p.kind === 'refund' ? -p.amountFils : p.amountFils);
const total = <T>(list: readonly T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);

/**
 * A job's money, day by day (v1.117). `from` — its first invoice's day: what was paid before it counts on it. Each day the money covers what
 * the car cost, the rest is profit; once the invoice is paid whole — or let go (`freed`) — all of the cost counts, and a refund after that does
 * not bring it back: the parts are on the car.
 */
function stepsOf(cost: BookJob['cost'], invoiced: number, from: string, paid: { day: string; fils: number }[], freed?: string): JobStep[] {
  const days = new Map<string, number>([[from, 0]]);
  const on = (d: string) => (d < from ? from : d);
  for (const p of paid) days.set(on(p.day), (days.get(on(p.day)) ?? 0) + p.fils);
  if (freed && !days.has(on(freed))) days.set(on(freed), 0);
  let got = 0;
  let whole = false;
  let was = { parts: 0, outside: 0, other: 0 };
  const steps: JobStep[] = [];
  for (const [d, received] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    got += received;
    whole ||= got >= invoiced || (!!freed && d >= freed);
    const covered = whole ? cost.total : Math.min(cost.total, Math.max(0, got));
    const parts = cost.total ? Math.round((covered * cost.parts) / cost.total) : 0;
    const outside = cost.total ? Math.min(covered - parts, Math.round((covered * cost.outside) / cost.total)) : 0;
    const now = { parts, outside, other: covered - parts - outside };
    steps.push({ day: d, received, parts: now.parts - was.parts, outside: now.outside - was.outside, other: now.other - was.other });
    was = now;
  }
  return steps.filter((x) => x.received || x.parts || x.outside || x.other);
}

export function profitBook(input: Omit<ReportInput, 'from' | 'to'>): ProfitBook {
  const expenses = input.expenses.filter((e) => !e.voidedAt && !input.aside?.expenses.has(e.id));
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const items = byKey(input.items, (i) => i.orderId);
  const invoices = byKey(input.invoices, (i) => i.orderId);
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

  // What was paid for a job — and for one gone whose copy goes on: that money is the copy's.
  const paidTo = byKey(input.payments, (p) => now(p.orderId));
  const jobs = new Map<string, BookJob>();
  const lines: ProfitBook['lines'] = new Map();
  const early: ProfitBook['early'] = [];
  for (const [orderId, list] of invoices) {
    const inv = invoiceOf(list);
    if (!inv) continue;
    const order = orders.get(orderId);
    const p = jobProfit({ order: {}, ...costs(orderId), invoices: [inv], asGiven: true, moved: moved.get(orderId) });
    const cost = { parts: p.parts, outside: p.outside, other: p.expenses, total: p.spent };
    // (The first invoice's day: one put right — in place, or by a credit note and a new one — does not move the money paid for it.)
    const from = list.flatMap((i) => (i.type === 'credit_note' ? [] : [i.issuedAt, ...(i.edits ?? []).map((x) => x.was.issuedAt)])).map(day).sort()[0];
    const paid = (paidTo.get(orderId) ?? []).map((x) => ({ day: day(x.receivedAt), fils: netOf(x) }));
    for (const x of paid) if (x.day < from) early.push({ date: x.day, counts: from, orderId, fils: x.fils });
    const w = order?.waived;
    if (w?.via === 'owner') paid.push({ day: day(w.at), fils: w.fils });
    jobs.set(orderId, {
      orderId,
      invoiceId: inv.id,
      number: inv.number,
      invoiced: inv.totalFils,
      cost,
      stock: p.stock,
      noCost: p.noCost,
      free: !!w && !w.via,
      toOwner: w?.via === 'owner',
      split: order ? firstOf(order, orders) : orderId,
      gave: !!moved.get(orderId)?.parts,
      steps: stepsOf(cost, inv.totalFils, from, paid, w && !w.via ? day(w.at) : undefined),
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
  for (const p of input.payments) if (p.incomeId) toJobs.set(p.incomeId, (toJobs.get(p.incomeId) ?? 0) + netOf(p));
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
  // Paid on a job with no invoice: there will be one — it waits for it; the job is gone — kept, nothing else says it.
  for (const [id, list] of paidTo) {
    const o = orders.get(id);
    if (!o || jobs.has(id) || o.imported?.history) continue;
    for (const p of list) {
      if (gone(o)) other.push({ date: day(p.receivedAt), category: 'kept', fils: netOf(p) });
      else early.push({ date: day(p.receivedAt), orderId: id, fils: netOf(p) });
    }
  }
  for (const o of input.orders) if (o.waived?.via === 'owner' && !jobs.has(o.id) && !o.imported?.history) other.push({ date: day(o.waived.at), category: 'kept', fils: o.waived.fils });
  return { input, jobs: [...jobs.values()], lines, placed, other, old, early, back };
}

/** How a job stands whose cost is not in the period: paid whole (the day its cost counted), closed without money, a part of it paid. */
function paidSoFar(j: BookJob): Pick<OtherCar, 'paidOn' | 'part' | 'free'> {
  const paid = total(j.steps, (x) => x.received);
  if (j.free) return { free: true };
  if (j.steps.length && paid >= j.invoiced) return { paidOn: (j.steps.filter((x) => x.parts || x.outside || x.other).at(-1) ?? j.steps.at(-1)!).day };
  return paid > 0 ? { part: { paid, invoiced: j.invoiced } } : {};
}

export function reportOf(book: ProfitBook, from: string, to: string): Report {
  const { input } = book;
  const inDays = (d: string) => !!d && inRange(d, from, to);
  const inPeriod = (iso?: string) => inDays(day(iso));
  const jobs = book.jobs
    .flatMap((j): JobResult[] => {
      const steps = j.steps.filter((x) => inDays(x.day));
      if (!steps.length) return [];
      const [received, parts, outside, other] = [total(steps, (x) => x.received), total(steps, (x) => x.parts), total(steps, (x) => x.outside), total(steps, (x) => x.other)];
      const paid = total(j.steps.filter((x) => x.day <= to), (x) => x.received);
      return [
        {
          orderId: j.orderId,
          invoiceId: j.invoiceId,
          number: j.number,
          day: steps.at(-1)!.day,
          received,
          parts,
          outside,
          other,
          spent: parts + outside + other,
          profit: received - parts - outside - other,
          ...(paid < j.invoiced && !j.free ? { part: { paid, invoiced: j.invoiced, spent: j.cost.total } } : {}),
          ...(j.free ? { free: true } : {}),
          ...(j.toOwner ? { toOwner: true } : {}),
          stock: j.stock,
          noCost: j.noCost,
        },
      ];
    })
    .sort((a, b) => b.day.localeCompare(a.day) || b.number.localeCompare(a.number, 'en', { numeric: true }));
  // The cars whose cost is in these days' figures (a last part paid when the money before it covered all the cost brings none).
  const spent = new Set(jobs.flatMap((j) => (j.spent ? [j.orderId] : [])));
  const counted = new Set(book.jobs.flatMap((j) => (spent.has(j.orderId) ? [j.split] : [])));
  const r: Report = {
    ordersReceived: input.orders.filter((o) => inPeriod(o.arrivedAt)).length,
    ordersDelivered: input.orders.filter((o) => inPeriod(o.deliveredAt)).length,
    jobs,
    received: total(jobs, (j) => j.received),
    laborGross: 0,
    partsGross: 0,
    otherGross: 0,
    jobCosts: { parts: total(jobs, (j) => j.parts), outside: total(jobs, (j) => j.outside), other: total(jobs, (j) => j.other), total: total(jobs, (j) => j.spent) },
    invoicesProfit: total(jobs, (j) => j.profit),
    oldInvoicesPaid: total(book.old.filter((x) => inDays(x.date)), (x) => x.fils),
    otherIncome: 0,
    otherIncomeBy: [],
    net: 0,
    general: 0,
    generalByCategory: [],
    result: 0,
    otherCars: { gross: 0, jobs: [] },
    prepaid: { gross: 0, jobs: [] },
    expensesGross: 0,
    generalBack: 0,
    loose: { ids: [], gross: 0 },
    payments: { cash: 0, card: 0, transfer: 0, cheque: 0, outside: 0 },
    cashDiffFils: 0,
    averageTicketGross: 0,
  };
  // What the money was paid for: by the invoice's lines, of a part of it — their share.
  for (const j of jobs) {
    const lines = book.lines.get(j.orderId) ?? [];
    const whole = total(lines, (l) => l.gross);
    const of = (kind: string) => (whole ? Math.round((j.received * total(lines.filter((l) => l.kind === kind), (l) => l.gross)) / whole) : 0);
    const [work, parts] = [of('labor'), of('part')];
    r.laborGross += work;
    r.partsGross += parts;
    r.otherGross += j.received - work - parts;
  }

  // (a purchase in parts: put on the shelf once, from any of them — all of them are it)
  const onShelf = new Set(input.stockExpenseIds ?? []);
  const stock = new Set(book.placed.filter(({ e }) => onShelf.has(e.id)).map(({ e }) => e.splitId ?? e.id));
  onShelf.forEach((id) => stock.add(id));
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
      // (On a car paid for in these very days: in what it cost, above — as is a receipt that paid for the split's other half.)
      if (spent.has(orderId) || (job?.gave && e.categoryId === input.partsCategoryId && counted.has(job.split))) continue;
      let c = cars.get(orderId);
      if (!c) cars.set(orderId, (c = { orderId, gross: 0, expenseIds: [], ...(job ? { invoiced: true, ...paidSoFar(job) } : {}) }));
      c.gross += e.amountFils;
      c.expenseIds.push(e.id);
      continue;
    }
    r.general += e.amountFils;
    const c = cat(e.categoryId);
    c.gross += e.amountFils;
    c.expenseIds.push(e.id);
    if (!orderId && (e.categoryId === input.partsCategoryId || !!input.outsideCategoryIds?.includes(e.categoryId)) && !stock.has(e.splitId ?? e.id)) {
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
  r.otherCars = { gross: total([...cars.values()], (c) => c.gross), jobs: [...cars.values()].sort((a, b) => b.gross - a.gross) };

  const before = new Map<string, Report['prepaid']['jobs'][number]>();
  for (const x of book.early) {
    if (!inDays(x.date) || (x.counts && inDays(x.counts))) continue;
    const had = before.get(x.orderId);
    if (had) had.fils += x.fils;
    else before.set(x.orderId, { orderId: x.orderId, fils: x.fils, ...(x.counts ? { countsOn: x.counts } : {}) });
  }
  const prepaid = [...before.values()].filter((x) => x.fils).sort((a, b) => b.fils - a.fils);
  r.prepaid = { gross: total(prepaid, (x) => x.fils), jobs: prepaid };

  const byIncome = new Map<string, number>();
  for (const x of book.other) if (inDays(x.date)) byIncome.set(x.category, (byIncome.get(x.category) ?? 0) + x.fils);
  r.otherIncomeBy = [...byIncome].map(([category, gross]) => ({ category, gross })).filter((x) => x.gross).sort((a, b) => b.gross - a.gross);
  r.otherIncome = total(r.otherIncomeBy, (x) => x.gross);

  for (const p of input.payments) if (inPeriod(p.receivedAt)) r.payments[p.method] += netOf(p);
  for (const c of input.closings) if (inRange(c.date, from, to)) r.cashDiffFils += c.diffFils;

  r.net = r.invoicesProfit + r.oldInvoicesPaid + r.otherIncome;
  r.result = r.net - r.general;
  const paid = jobs.filter((j) => j.received > 0);
  r.averageTicketGross = paid.length ? Math.round(total(paid, (j) => j.received) / paid.length) : 0;
  return r;
}

export const computeReport = (input: ReportInput): Report => reportOf(profitBook(input), input.from, input.to);

/**
 * What the cars cost and what their customers gave so far (v1.167, «Ещё вернётся» — domain/monthMoney.ts `toReturn`): a job with its invoice, one
 * still waiting for it; the jobs of one split («Дублировать») together — their receipts pay for each other's lines. One gone — none.
 */
export function unpaidCars(book: ProfitBook): UnpaidCars {
  const orders = new Map(book.input.orders.map((o) => [o.id, o]));
  const splitOf = (id: string) => (orders.has(id) ? firstOf(orders.get(id)!, orders) : id);
  const spent = new Map<string, number>();
  const on = book.placed.flatMap(({ e, orderId, job, waiting }) => (orderId && (job || waiting) ? [{ e, orderId, car: splitOf(orderId) }] : []));
  for (const { e, car } of on) {
    spent.set(car, (spent.get(car) ?? 0) + e.amountFils);
  }
  const ahead = new Map<string, number>();
  for (const x of book.early) if (!x.counts) ahead.set(splitOf(x.orderId), (ahead.get(splitOf(x.orderId)) ?? 0) + x.fils);
  const refunds = byKey((book.input.refunds ?? []).filter((r) => r.orderId), (r) => splitOf(r.orderId!));
  const cars = new Map<string, { jobs: CarOwed[]; refunds: Map<string, number> }>();
  const at = (car: string) => cars.get(car) ?? cars.set(car, { jobs: [], refunds: new Map() }).get(car)!;
  const invoiced = new Set<string>();
  for (const j of book.jobs) {
    invoiced.add(j.orderId);
    if (spent.has(j.split)) at(j.split).jobs.push({ orderId: j.orderId, cost: j.cost.total, got: total(j.steps, (x) => x.received), cap: j.invoiced, none: j.free || j.toOwner });
  }
  for (const o of book.input.orders) {
    const car = splitOf(o.id);
    if (invoiced.has(o.id) || goneJob(o) || !spent.has(car)) continue;
    const x = at(car);
    // (Two of a split with no invoice yet: one and the same customer, one sum.)
    if (x.jobs.some((j) => j.cap === undefined)) continue;
    x.jobs.push({ orderId: o.id, cost: Math.max(0, spent.get(car)! - total(refunds.get(car) ?? [], (r) => r.amountFils) - total(x.jobs, (j) => j.cost)), got: ahead.get(car) ?? 0 });
  }
  // (A job with no invoice of its own stands on the one row of those still waiting — or, gone, on the first.)
  const rowOf = (id: string, car: string) => {
    const jobs = cars.get(car)?.jobs ?? [];
    return (jobs.find((j) => j.orderId === id) ?? jobs.find((j) => j.cap === undefined) ?? jobs[0])?.orderId ?? id;
  };
  for (const [car, list] of refunds) for (const r of list) if (cars.has(car)) at(car).refunds.set(rowOf(r.orderId!, car), (at(car).refunds.get(rowOf(r.orderId!, car)) ?? 0) + r.amountFils);
  return { placeOf: new Map(on.map(({ e, orderId, car }) => [e.id, { car, job: rowOf(orderId, car) }])), cars };
}
