import { dubaiDate, shiftDay } from './dates';
import { liveLines } from './flow';
import { activeInvoice } from './invoice';
import { itemAmounts, itemCostPaid } from './items';
import { shelfCost } from './shelf';
import type { Expense, ExpenseCategory, Invoice, Order, OrderItem, ShelfRole } from './types';

/** Every sum with VAT (v0.22, the user's decision): money as the customer pays it and as the garage pays out. */
export interface Profit {
  /** What the job brings, with VAT, as the customer pays it. */
  revenue: number;
  /**
   * What its parts cost, once: the lines' purchase prices with VAT (`itemCostPaid`) and the job's expenses in
   * «Запчасти» are the same purchase (v0.31) — the larger of the two counts.
   */
  parts: number;
  /** What the work done outside cost — once too (v1.116): a line's price and the expense that paid it are one bill (`matchBills`). */
  outside: number;
  /** v1.140: oil and filters off the garage's own shelf (domain/shelf.ts) — with `stockPaid` paid for when bought: in `stock`, not here. */
  shelf: number;
  /** The job's other expenses, as paid. */
  expenses: number;
  /** Everything that went out for the job: parts, work outside, expenses. */
  spent: number;
  profit: number;
  /** Some cost is known — without any, "profit" would just repeat the revenue. */
  known: boolean;
  /** Paid for parts beyond what the lines say (in `parts` already). */
  partsBeyond: number;
  /** The lines whose bill is among the job's expenses: what it says is their cost, by the line's id. */
  bills: Map<string, Bill>;
  /** The expenses counted with a line, or with a copy's: no cost of their own. */
  covered: Set<string>;
  /** With `stockPaid`: what the garage's own stock parts on it cost — paid for when they were bought, not in `parts`. */
  stock: number;
  /** Lines bought, with no purchase price anywhere: the profit is less than it says. */
  noCost: number;
}

export type JobExpense = Pick<Expense, 'id' | 'amountFils' | 'voidedAt'> & Partial<Pick<Expense, 'categoryId' | 'supplierId' | 'vatFils' | 'splitId'>>;

/** What was paid for a line of work outside: the sum and the VAT in it, as its bill says. */
export interface Bill {
  amountFils: number;
  vatFils: number;
}

/** The money book's categories the profit asks about: «Запчасти» (`code: 'parts'`), and those of work bought outside. */
export interface CostCategories {
  partsCategoryId?: string;
  outsideCategoryIds?: string[];
}

/** «Подрядчики» — and a category of the garage's own named for the same («SERVICE FOR CUSTOMER»). */
const OUTSIDE_NAME = /service|customer|client|contract|outside|recovery|tow|wash|подряд|клиент|на сторон|эвакуатор|мойк/i;
export const costCategories = (cats: readonly Pick<ExpenseCategory, 'id' | 'code' | 'nameEn' | 'nameRu'>[]): CostCategories => ({
  partsCategoryId: cats.find((c) => c.code === 'parts')?.id,
  outsideCategoryIds: cats.filter((c) => c.code === 'subcontract' || (/^(c_|ai_)/.test(c.code) && OUTSIDE_NAME.test(`${c.nameEn} ${c.nameRu}`))).map((c) => c.id),
});

/** The bills met with lines of work outside. */
interface MetBills {
  bills: Map<string, Bill>;
  covered: Set<string>;
}

/** A job split into two invoices («Дублировать»): its bills met with the lines of the whole split, and what of its «Запчасти» paid for the other's. */
export interface MovedCosts extends MetBills {
  parts: number;
}

/**
 * The lines a job's costs are taken from: what its invoice bills — a line added since is a job still to be done, not this invoice's cost
 * (v1.116) —; with no invoice, or one open for changes, every line that counts.
 */
function costLines(items: OrderItem[], invoices: Invoice[]): OrderItem[] {
  const live = liveLines(items);
  const open = invoices.some((i) => i.type !== 'credit_note' && i.status === 'issued' && i.amending);
  return !open && activeInvoice(invoices) ? live.filter((i) => i.approvalState === 'approved') : live;
}

const sum = <T>(list: readonly T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);

/** Work bought outside: handed out — or a service with its own purchase price (a car wash read off the group's photo, a contractor's invoice). */
export const boughtOutside = (i: Pick<OrderItem, 'kind' | 'outsource' | 'costPriceFils'>): boolean => i.kind !== 'part' && i.kind !== 'discount' && (!!i.outsource || (i.costPriceFils ?? 0) > 0);

/** A line's cost without the pieces taken off the garage's own stock: paid for when the stock was bought (v1.79). */
function boughtCost(i: OrderItem): number {
  const own = Math.min(i.qty, i.fromStock?.qty ?? 0);
  if (!own) return itemCostPaid(i);
  const qty = i.qty - own;
  // (A seller's VAT written for the whole line — its share.)
  return itemCostPaid({ ...i, qty, ...(i.purchaseVatFils === undefined ? {} : { purchaseVatFils: Math.round((i.purchaseVatFils * qty) / i.qty) }) });
}

interface CostInput extends CostCategories {
  items: OrderItem[];
  invoices: Invoice[];
  expenses: JobExpense[];
  refundFils?: number;
  stockPaid?: boolean;
  /** What the shelf's products cost today, for the uses that went before their cost was kept. */
  shelfCosts?: ReadonlyMap<string, number>;
  /** What of the shelf's kinds the job's receipts bought (services/jobReceipts.ts). */
  bought?: ReadonlySet<ShelfRole>;
}

/** A sum the same but for a dirham of rounding. */
const same = (a: number, b: number) => Math.abs(a - b) <= 100;

/** A bill for several lines, by what each of them costs. */
function spread(bill: Bill, costs: number[]): Bill[] {
  let { amountFils, vatFils } = bill;
  let rest = sum(costs, (x) => x);
  return costs.map((x) => {
    const part = { amountFils: rest ? Math.round((amountFils * x) / rest) : 0, vatFils: rest ? Math.round((vatFils * x) / rest) : 0 };
    amountFils -= part.amountFils;
    vatFils -= part.vatFils;
    rest -= x;
    return part;
  });
}

interface Paper extends Bill {
  ids: string[];
  outside: boolean;
  supplierId?: string;
}

/**
 * Which of the job's expenses are the bills for its lines of work done outside (v1.116): a line says what the garage will pay, the expense —
 * that it did; until this both were taken off. Only the line's own «Оплатить» links them; the rest are known by the sum (with the VAT or
 * without it), by the seller, one bill for all the lines, or — in a category of work bought outside — by a sum near enough. A bill nothing
 * matches stands for itself: a tow truck beside a painter. `reserved` — paid with the button of a line that is not among these: another purchase.
 */
function matchBills(lines: OrderItem[], pool: JobExpense[], isOutside: (e: JobExpense) => boolean, reserved: ReadonlySet<string>): MetBills {
  const bills = new Map<string, Bill>();
  const covered = new Set<string>();
  // (Paid in parts, «Частями», — one bill.)
  const papers = new Map<string, Paper>();
  for (const e of pool) {
    const p = papers.get(e.splitId ?? e.id);
    if (!p) papers.set(e.splitId ?? e.id, { ids: [e.id], amountFils: e.amountFils, vatFils: e.vatFils ?? 0, outside: isOutside(e), supplierId: e.supplierId });
    else Object.assign(p, { ids: [...p.ids, e.id], amountFils: p.amountFils + e.amountFils, vatFils: p.vatFils + (e.vatFils ?? 0), outside: p.outside || isOutside(e), supplierId: p.supplierId ?? e.supplierId });
  }
  const cover = (p: Paper) => p.ids.forEach((id) => covered.add(id));
  const take = (i: OrderItem, p: Paper) => {
    bills.set(i.id, { amountFils: p.amountFils, vatFils: p.vatFils });
    cover(p);
  };
  const share = (of: OrderItem[], bill: Bill) => spread(bill, of.map(itemCostPaid)).forEach((b, k) => bills.set(of[k].id, b));
  for (const i of lines) {
    const id = i.outsource?.expenseId;
    const p = id ? [...papers.values()].find((x) => x.ids.includes(id)) : undefined;
    if (!p) continue;
    if (covered.has(p.ids[0])) bills.set(i.id, { amountFils: 0, vatFils: 0 });
    else take(i, p);
  }
  const priced = () => lines.filter((i) => !bills.has(i.id) && itemCostPaid(i) > 0);
  const free = () => [...papers.values()].filter((p) => !p.ids.some((id) => covered.has(id) || reserved.has(id)));
  const theirOwn = (i: OrderItem, p: Paper) => !p.supplierId || !i.outsource?.supplierId || p.supplierId === i.outsource.supplierId;
  const net = (i: OrderItem) => Math.round((i.costPriceFils ?? 0) * i.qty);
  for (const i of priced()) {
    const p = free().find((x) => theirOwn(i, x) && (same(x.amountFils, itemCostPaid(i)) || same(x.amountFils, net(i))));
    if (p) take(i, p);
  }
  // The same seller: all its bills against all its lines — paid in parts, or more than was agreed.
  for (const seller of new Set(priced().flatMap((i) => (i.outsource?.supplierId ? [i.outsource.supplierId] : [])))) {
    const theirs = free().filter((p) => p.supplierId === seller);
    if (!theirs.length) continue;
    const of = priced().filter((i) => i.outsource?.supplierId === seller);
    const paid = { amountFils: sum(theirs, (p) => p.amountFils), vatFils: sum(theirs, (p) => p.vatFils) };
    theirs.forEach(cover);
    // (Not all of it paid yet — the lines' own price.)
    if (paid.amountFils < sum(of, itemCostPaid)) for (const i of of) bills.set(i.id, { amountFils: itemCostPaid(i), vatFils: itemCostPaid(i) - net(i) });
    else share(of, paid);
  }
  const left = priced();
  const whole = left.length > 1 ? free().find((p) => left.every((i) => theirOwn(i, p)) && (same(p.amountFils, sum(left, itemCostPaid)) || same(p.amountFils, sum(left, net)))) : undefined;
  if (whole) {
    share(left, whole);
    cover(whole);
  }
  for (const i of priced()) {
    const far = (p: Paper) => Math.abs(p.amountFils - itemCostPaid(i));
    const near = free()
      .filter((p) => p.outside && theirOwn(i, p) && far(p) <= itemCostPaid(i) / 4)
      .sort((a, b) => far(a) - far(b))[0];
    if (near) take(i, near);
  }
  return { bills, covered };
}

const outsideIn = (c: CostCategories) => (e: JobExpense) => !!e.categoryId && !!c.outsideCategoryIds?.includes(e.categoryId);

/** The two sides of what a job cost: what its lines say, what its receipts say. */
function costSides(input: CostInput) {
  const counted = costLines(input.items, input.invoices).filter((i) => i.kind !== 'discount' && !i.customerSupplied);
  const cost = input.stockPaid ? boughtCost : itemCostPaid;
  const partLines = counted.filter((i) => i.kind === 'part');
  const outsideLines = counted.filter(boughtOutside);
  const expenses = input.expenses.filter((e) => !e.voidedAt);
  // (A bill the line's own button paid is that work's, even written into «Запчасти» since.)
  const linked = new Set(outsideLines.flatMap((i) => (i.outsource?.expenseId ? [i.outsource.expenseId] : [])));
  const isParts = (e: JobExpense) => !!input.partsCategoryId && e.categoryId === input.partsCategoryId && !linked.has(e.id);
  return {
    counted,
    partsLines: sum(partLines, cost),
    partsPaid: Math.max(0, sum(expenses.filter(isParts), (e) => e.amountFils) - (input.refundFils ?? 0)),
    outsideLines,
    pool: expenses.filter((e) => !isParts(e)),
    reserved: liveLines(input.items).flatMap((i) => (i.outsource?.expenseId && !linked.has(i.outsource.expenseId) ? [i.outsource.expenseId] : [])),
    shelf: sum(counted, (i) => shelfCost(i, input.shelfCosts, input.bought)),
    stock: input.stockPaid ? sum(partLines, (i) => itemCostPaid(i) - boughtCost(i)) : 0,
  };
}

/**
 * What a job earns: the invoice's total with VAT (the lines' while there is none) less what was let go
 * (closed without payment), minus the parts as bought, the work done outside and the job's own expenses.
 * Parts the customer brought cost nothing; an expense that paid for work outside is counted once; so is one that
 * paid for the parts (v0.31: a part's cost and «Запчасти» bought for the job were counted twice).
 */
export function jobProfit(
  input: CostInput & {
    order: Pick<Order, 'waived'>;
    /** The report: an invoice open for changes counts as it was given until they are saved. */
    asGiven?: boolean;
    moved?: MovedCosts;
  },
): Profit {
  const inv = activeInvoice(input.asGiven ? input.invoices.map((i) => (i.amending ? { ...i, amending: undefined } : i)) : input.invoices);
  let revenue = inv ? inv.totalFils : sum(liveLines(input.items), (i) => itemAmounts(i).gross);
  // Let go (the money will not come) — off the revenue; settled with the owner — the garage's all the same.
  if (input.order.waived && input.order.waived.via !== 'owner' && revenue > 0) revenue -= Math.min(revenue, input.order.waived.fils);
  const c = costSides(input);
  const isOutside = outsideIn(input);
  // A job split in two: the bills met over both of them; else its own.
  const { bills, covered } = input.moved ?? matchBills(c.outsideLines, c.pool, isOutside, new Set(c.reserved));
  const parts = Math.max(c.partsLines, c.partsPaid - (input.moved?.parts ?? 0));
  const rest = c.pool.filter((e) => !covered.has(e.id));
  // (One paid with the button of a line this invoice does not bill — work outside all the same.)
  const forWork = (e: JobExpense) => isOutside(e) || c.reserved.includes(e.id);
  const outside = sum(c.outsideLines, (i) => bills.get(i.id)?.amountFils ?? itemCostPaid(i)) + sum(rest.filter(forWork), (e) => e.amountFils);
  const expenses = sum(rest.filter((e) => !forWork(e)), (e) => e.amountFils);
  const shelf = input.stockPaid ? 0 : c.shelf;
  const spent = parts + outside + shelf + expenses;
  return {
    revenue,
    parts,
    outside,
    shelf,
    expenses,
    spent,
    profit: revenue - spent,
    known: c.counted.some((i) => i.costPriceFils !== undefined) || c.partsPaid > 0 || outside > 0 || expenses > 0 || shelf > 0,
    partsBeyond: parts - c.partsLines,
    bills,
    covered,
    stock: c.stock + (input.stockPaid ? c.shelf : 0),
    noCost: c.counted.filter((i) => i.costPriceFils === undefined && !shelfCost(i, input.shelfCosts) && (i.kind === 'part' ? !c.partsPaid && i.qty > (i.fromStock?.qty ?? 0) : !!i.outsource && !bills.has(i.id) && !rest.some(isOutside))).length,
  };
}

/**
 * One job split into two invoices («Дублировать»): the copy's lines keep their purchase prices, the receipts stay on the original. What a
 * job's receipts paid beyond its own lines is what its copies' lines cost — counted once, with the invoice that bills them (v1.116).
 */
export function movedCosts(group: (CostInput & { id: string })[]): Map<string, MovedCosts> {
  const out = new Map<string, MovedCosts>();
  if (group.length < 2) return out;
  const sides = group.map((g) => ({ id: g.id, c: costSides(g) }));
  const met = matchBills(sides.flatMap((x) => x.c.outsideLines), sides.flatMap((x) => x.c.pool), outsideIn(group[0]), new Set(sides.flatMap((x) => x.c.reserved)));
  let left = sum(sides, (x) => Math.max(0, x.c.partsLines - x.c.partsPaid));
  for (const x of sides) {
    const parts = Math.min(left, Math.max(0, x.c.partsPaid - x.c.partsLines));
    left -= parts;
    out.set(x.id, { parts, ...met });
  }
  return out;
}

/**
 * A job gone with no invoice whose copy goes on (v1.116): the work moved to the copy, and what was bought for it with it. Which job of the
 * same split stands for each such one: the invoiced, else the one still open.
 */
export function heirsOf(group: { id: string; invoiced: boolean; gone: boolean }[]): Map<string, string> {
  const heir = group.find((g) => g.invoiced) ?? group.find((g) => !g.gone);
  return new Map(heir ? group.flatMap((g) => (g.gone && !g.invoiced ? [[g.id, heir.id] as const] : [])) : []);
}

/** The job a copy was made from, through copies of copies; itself — when it is none. */
export function firstOf(order: Pick<Order, 'id' | 'copyOf'>, orders: ReadonlyMap<string, Pick<Order, 'id' | 'copyOf'>>): string {
  let o = order;
  for (let i = 0; i < 20 && o.copyOf; i++) {
    const from = orders.get(o.copyOf.id);
    if (!from) return o.copyOf.id;
    o = from;
  }
  return o.id;
}

/** No invoice will come for it: closed, refused, off the board. */
export const goneJob = (o: Pick<Order, 'stage' | 'archivedAt'> | undefined): boolean => !o || !!o.archivedAt || o.stage === 'closed' || o.stage === 'cancelled';

/** How long after a car came an expense put on the car alone is still that visit's; how long before it a part may be bought. */
const VISIT_DAYS = 60;
const AHEAD_DAYS = 14;

/**
 * An expense put on a car, on no job of it (v1.116): the visit it was spent in — the last one begun by that day, not two months gone —, else
 * the one that began soon after. None — nobody's: the garage's own. A copy is the same visit: its original — while that is there.
 */
export function jobOfCar(jobs: readonly Pick<Order, 'id' | 'arrivedAt' | 'createdAt' | 'stage' | 'archivedAt' | 'imported' | 'copyOf'>[], date: string): string | undefined {
  const own = new Map(jobs.filter((o) => !o.imported?.history).map((o) => [o.id, o]));
  const visits = [...own.values()]
    // (A refused visit too: what was spent in it is its own, not the visit's before it.)
    .filter((o) => !o.copyOf || !own.has(firstOf(o, own)))
    .map((o) => ({ o, day: dubaiDate(o.arrivedAt ?? o.createdAt) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.o.createdAt.localeCompare(b.o.createdAt));
  const before = visits.filter((v) => v.day <= date).at(-1);
  // (Still in the garage — however long it stands there.)
  if (before && ((!goneJob(before.o) && before.o.stage !== 'delivered') || before.day >= shiftDay(date, -VISIT_DAYS))) return before.o.id;
  const after = visits.find((v) => v.day > date);
  return after && after.day <= shiftDay(date, AHEAD_DAYS) ? after.o.id : undefined;
}
