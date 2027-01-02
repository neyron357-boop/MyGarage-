import type { FinOp } from './finance';

/*
 * «Пришло − ушло» (v1.167, the owner's №6, variant 1): the net profit of any days is the money itself — all that came in less all the garage
 * paid, each on its own day. A prepayment came; a part for a car not paid for yet went; a debt to a shop goes when it is given back. The owner's
 * own money, moves between the cash and the account, corrections and counts are neither. What an operation is — `classify` of domain/finance.ts;
 * nothing is decided here a second time. So it ties with the cash and the account to the fils (`purse`, `aside`), and the days add up to the month.
 * A car's own profit is not this: what it brought less what it cost — domain/reports.ts, on «Инвойсы».
 */

export const IN_GROUPS = ['paid', 'prepaid', 'other', 'shopBack'] as const;
export const OUT_GROUPS = ['parts', 'outside', 'staff', 'rent', 'rest', 'debts', 'refunds'] as const;
export type InGroup = (typeof IN_GROUPS)[number];
export type OutGroup = (typeof OUT_GROUPS)[number];
export type MoneyGroup = InGroup | OutGroup;

/** The expense categories of the cars (domain/profit.ts `costCategories`). */
export interface CarCategories {
  partsCategoryId?: string;
  outsideCategoryIds?: readonly string[];
}

/** Money that moved and is neither earned nor spent: the owner's, between our own purses, put to even the cash. */
export type Aside = 'owner' | 'returned' | 'transfer' | 'adjust' | 'count';
const asideOf = (o: FinOp): Aside | undefined => {
  switch (o.type) {
    case 'owner_cash_advance':
    case 'owner_bank_advance':
      return 'owner';
    case 'cash_returned_to_owner':
      return 'returned';
    case 'internal_transfer':
      return 'transfer';
    case 'cash_adjustment':
      return o.count ? 'count' : 'adjust';
    default:
      return undefined;
  }
};

const spentOn = (o: FinOp, cats: CarCategories): OutGroup => {
  if (o.entry?.salary || o.categoryCode === 'salaries') return 'staff';
  // (Our money left at a shop; parts bought for cash before the expenses had their own table.)
  if (o.entry?.voucher || o.categoryCode === 'parts' || (!!o.categoryId && o.categoryId === cats.partsCategoryId) || o.entry?.category === 'parts_purchase') return 'parts';
  if (o.categoryId && cats.outsideCategoryIds?.includes(o.categoryId)) return 'outside';
  if (o.categoryCode === 'rent') return 'rent';
  return o.type === 'credit_repayment' ? 'debts' : 'rest';
};

/** Where an operation stands; none — no money of ours moved (on credit, the owner himself) or it is `Aside`. */
export function groupOf(o: FinOp, cats: CarCategories): MoneyGroup | undefined {
  if (!(o.cash + o.bank) || asideOf(o)) return undefined;
  if (o.kind === 'in') {
    if (o.type === 'customer_deposit') return 'prepaid';
    if (o.type === 'customer_payment') return 'paid';
    return o.entry?.category === 'supplier_refund' ? 'shopBack' : 'other';
  }
  return o.type === 'customer_refund' || o.type === 'customer_payment' || o.type === 'customer_deposit' ? 'refunds' : spentOn(o, cats);
}

export interface GroupSum<K extends MoneyGroup = MoneyGroup> {
  key: K;
  fils: number;
  ops: FinOp[];
  /** Bought on credit in these days and not paid in them: not in `fils`. */
  creditFils: number;
}

export interface MonthMoney {
  inFils: number;
  outFils: number;
  net: number;
  in: GroupSum<InGroup>[];
  out: GroupSum<OutGroup>[];
  /** How the cash box and the account really changed: together — `net` and everything of `aside`. */
  purse: { cash: number; bank: number };
  aside: Partial<Record<Aside, number>>;
  /** The owner took from customers, paid for the garage himself: past the cash and the account, in no sum here. */
  past: { tookFils: number; paidFils: number };
}

/** `till` — the last of these days: what a voucher paid of a debt later was still owed in them. */
export function moneyOf(ops: readonly FinOp[], cats: CarCategories, till = '9999'): MonthMoney {
  const groups = new Map<MoneyGroup, GroupSum>();
  const at = (key: MoneyGroup) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, fils: 0, ops: [], creditFils: 0 }));
    return g;
  };
  const r: MonthMoney = { inFils: 0, outFils: 0, net: 0, in: [], out: [], purse: { cash: 0, bank: 0 }, aside: {}, past: { tookFils: 0, paidFils: 0 } };
  const bought = new Map<string, { group: OutGroup; left: number }>();
  for (const o of ops) {
    r.purse.cash += o.cash;
    r.purse.bank += o.bank;
    const key = groupOf(o, cats);
    if (key) {
      const g = at(key);
      g.fils += o.amountFils;
      g.ops.push(o);
      if (o.kind === 'in') r.inFils += o.amountFils;
      else r.outFils += o.amountFils;
      continue;
    }
    const aside = asideOf(o);
    if (aside) r.aside[aside] = (r.aside[aside] ?? 0) + o.cash + o.bank;
    else if (o.type === 'credit_purchase') bought.set(o.id, { group: spentOn(o, cats), left: o.amountFils - (o.entry?.vouchers ?? []).reduce((s, x) => s + (x.date <= till ? x.fils : 0), 0) });
    // (His way of paying, whatever it was for: an expense, a debt to a shop, a voucher.)
    else if (o.holder === 'owner') r.past[o.kind === 'in' ? 'tookFils' : 'paidFils'] += o.amountFils;
  }
  // (What of it was given back in these very days is among the money that went.)
  for (const o of ops) {
    const b = o.type === 'credit_repayment' ? bought.get(o.entry?.credit?.expenseId ?? '') : undefined;
    if (b) b.left -= o.amountFils;
  }
  for (const b of bought.values()) if (b.left > 0) at(b.group).creditFils += b.left;
  r.net = r.inFils - r.outFils;
  r.in = IN_GROUPS.flatMap((k) => (groups.has(k) ? [groups.get(k) as GroupSum<InGroup>] : []));
  r.out = OUT_GROUPS.flatMap((k) => (groups.has(k) ? [groups.get(k) as GroupSum<OutGroup>] : []));
  return r;
}

/** What came and what went in a day, or in a month (`YYYY-MM`) — a column of the bars. */
export interface MoneyStep {
  at: string;
  in: number;
  out: number;
}

export function moneySteps(ops: readonly FinOp[], cats: CarCategories, by: 'day' | 'month'): MoneyStep[] {
  const steps = new Map<string, MoneyStep>();
  for (const o of ops) {
    const key = groupOf(o, cats);
    if (!key) continue;
    const at = by === 'day' ? o.date : o.date.slice(0, 7);
    let s = steps.get(at);
    if (!s) steps.set(at, (s = { at, in: 0, out: 0 }));
    s[o.kind] += o.amountFils;
  }
  return [...steps.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** More than two months — by months. */
export const stepBy = (from: string, to: string): 'day' | 'month' => ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > 62 ? 'month' : 'day');

/** A job the customer's money is to cover the cost of (domain/reports.ts `unpaidCars`). */
export interface CarOwed {
  orderId: string;
  /** What it cost, as far as the records say: a split's («Дублировать») receipts of one job paid for the other's lines too. */
  cost: number;
  /** What the customer gave so far. */
  got: number;
  /** What its invoice asks; none — no invoice yet. */
  cap?: number;
  /** Nothing will come: closed without money, paid to the owner. */
  none?: boolean;
}

export interface UnpaidCars {
  /** The car (a split — one) and the job of it an expense is on, by the expense. */
  placeOf: ReadonlyMap<string, { car: string; job: string }>;
  cars: ReadonlyMap<string, { jobs: CarOwed[]; /** Shops gave back, by the job. */ refunds: ReadonlyMap<string, number> }>;
}

/** What was really paid for a car, by its jobs: each job's own first, up to its cost; what is over — for the cost another still lacks. */
function shared(jobs: readonly CarOwed[], own: ReadonlyMap<string, number>): number[] {
  const mine = jobs.map((j) => own.get(j.orderId) ?? 0);
  const spent = Math.max(0, [...own.values()].reduce((s, x) => s + x, 0));
  if (jobs.length === 1) return [spent];
  const take = jobs.map((j, i) => Math.max(0, Math.min(mine[i], j.cost)));
  const lack = jobs.map((j, i) => j.cost - take[i]);
  const all = lack.reduce((s, x) => s + x, 0);
  // (A refund more than its own job had paid: less than nothing is over.)
  const over = Math.max(0, spent - take.reduce((s, x) => s + x, 0));
  const given = Math.min(over, all);
  let rest = given;
  const got = jobs.map((_, i) => {
    const fils = Math.min(rest, lack[i], all ? Math.ceil((given * lack[i]) / all) : 0);
    rest -= fils;
    return take[i] + fils;
  });
  // (Paid over every cost known: with the job it is on.)
  const most = mine.reduce((m, x, i) => (x - jobs[i].cost > mine[m] - jobs[m].cost ? i : m), 0);
  got[most] += over - given + rest;
  return got;
}

export interface ToReturn {
  fils: number;
  jobs: { orderId: string; fils: number }[];
  /** …by what it was paid for: the line of «Ушло» it is a part of. */
  by: Partial<Record<OutGroup, number>>;
}

/**
 * «Ещё вернётся»: paid in these days for cars whose customers have not covered it. What was really paid for a car — cash and account, a debt
 * once it is given back, a part out of a voucher on the voucher's day — less what its customers gave and the shops returned, never more than the
 * invoice asks. The customer's money covers what was paid first: the days add up. `ops` — of all time.
 */
export function toReturn(ops: readonly FinOp[], cats: CarCategories, owed: UnpaidCars, from: string, to: string): ToReturn {
  const paid = new Map<string, { own: Map<string, number>; within: { date: string; fils: number; group: OutGroup }[]; after: number }>();
  const add = (expenseId: string | undefined, date: string, fils: number, group: OutGroup) => {
    const at = owed.placeOf.get(expenseId ?? '');
    if (!at) return;
    const p = paid.get(at.car) ?? paid.set(at.car, { own: new Map(), within: [], after: 0 }).get(at.car)!;
    p.own.set(at.job, (p.own.get(at.job) ?? 0) + fils);
    if (date > to) p.after += fils;
    else if (date >= from) p.within.push({ date, fils, group });
  };
  const ours = ops.filter((o) => o.kind === 'out' && groupOf(o, cats));
  const vouchers = new Map(ours.flatMap((o) => (o.entry?.voucher ? [[o.id, o.date] as const] : [])));
  for (const o of ours) if (o.source === 'expense' || o.source === 'credit') add(o.source === 'credit' ? o.entry?.credit?.expenseId : o.id, o.date, o.amountFils, spentOn(o, cats));
  for (const o of ops) for (const v of o.entry?.vouchers ?? []) if (vouchers.has(v.of ?? '')) add(o.id, vouchers.get(v.of!)!, v.fils, 'parts');
  const jobs: ToReturn['jobs'] = [];
  const by: ToReturn['by'] = {};
  for (const [car, p] of paid) {
    if (!p.within.length) continue;
    const x = owed.cars.get(car);
    if (!x?.jobs.length) continue;
    for (const [job, fils] of x.refunds) p.own.set(job, (p.own.get(job) ?? 0) - fils);
    const share = shared(x.jobs, p.own);
    const need = x.jobs.map((j, i) => ({ orderId: j.orderId, fils: j.none ? 0 : Math.max(0, Math.min(share[i], j.cap ?? share[i]) - Math.max(0, j.got)) }));
    let back = Math.min(p.within.reduce((s, w) => s + w.fils, 0), Math.max(0, need.reduce((s, j) => s + j.fils, 0) - p.after));
    // (What it went on: what was paid last is what is not covered yet.)
    let last = back;
    for (const w of [...p.within].sort((a, b) => b.date.localeCompare(a.date))) {
      const fils = Math.min(last, w.fils);
      last -= fils;
      if (fils) by[w.group] = (by[w.group] ?? 0) + fils;
    }
    for (const j of need) {
      const fils = Math.min(back, j.fils);
      back -= fils;
      if (fils) jobs.push({ orderId: j.orderId, fils });
    }
  }
  jobs.sort((a, b) => b.fils - a.fils || a.orderId.localeCompare(b.orderId));
  return { fils: jobs.reduce((s, x) => s + x.fils, 0), jobs, by };
}
