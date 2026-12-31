import { db } from '../db/db';
import { liveLines } from '../domain/flow';
import { firstOf } from '../domain/jobCopy';
import { costCategories, goneJob, heirsOf, jobOfCar, movedCosts, type CostCategories, type MovedCosts } from '../domain/profit';
import { roundFils } from '../domain/money';
import type { Expense, ShelfRole } from '../domain/types';
import { boughtForJob } from './jobReceipts';
import { supplierRefunds } from './parts';
import { wholeTable } from './tableCache';

/*
 * What went out for one job — for «Прибыль» on it and «Владельцу на проверку» (v1.116): the same records, matched the same way as in the
 * report (domain/reports.ts `profitBook`), so a car's profit is one figure wherever it is looked at.
 */
export interface JobSpending extends CostCategories {
  expenses: Expense[];
  refundFils: number;
  moved?: MovedCosts;
  /** v1.140: what one litre or piece of each product of the shelf costs. */
  shelfCosts?: ReadonlyMap<string, number>;
  /** …and which of its kinds the job's own receipts bought. */
  bought?: ReadonlySet<ShelfRole>;
}

export async function loadJobSpending(orderId: string): Promise<JobSpending> {
  const [spent, stock, order] = await Promise.all([spendingOf(orderId), wholeTable(db.stock), db.orders.get(orderId)]);
  return { ...spent, ...(order ? { bought: await boughtForJob(order) } : {}), shelfCosts: new Map(stock.flatMap((p) => (p.costFils ? [[p.id, p.costFils] as const] : []))) };
}

/**
 * v1.140: what of a job's receipt went onto the shelf is the shelf's — the job pays for what it takes off it (`shelfCost`), not for the whole
 * can as well. The report keeps the receipt whole: there the shelf is paid for when it is bought.
 */
async function lessShelf(expenses: Expense[]): Promise<Expense[]> {
  if (!expenses.length) return expenses;
  const [moves, stock] = await Promise.all([wholeTable(db.stockMoves), wholeTable(db.stock)]);
  const cost = new Map(stock.map((p) => [p.id, p.costFils]));
  const put = new Map<string, number>();
  for (const m of moves) {
    const e = m.expenseId && m.why === 'in' ? expenses.find((x) => x.id === m.expenseId) : undefined;
    if (!e || e.amountFils <= 0) continue;
    const net = roundFils(Math.max(0, m.qty) * (m.costFils ?? cost.get(m.stockId) ?? 0));
    const key = e.splitId ?? e.id;
    put.set(key, (put.get(key) ?? 0) + (e.vatFils ? roundFils((net * e.amountFils) / (e.amountFils - e.vatFils)) : net));
  }
  if (!put.size) return expenses;
  return expenses.flatMap((e) => {
    const key = e.splitId ?? e.id;
    const off = Math.min(e.amountFils, put.get(key) ?? 0);
    if (!off) return [e];
    put.set(key, put.get(key)! - off);
    const left = e.amountFils - off;
    // (Under a dirham — a can's price a litre, rounded.)
    return left > 100 ? [{ ...e, amountFils: left, vatFils: roundFils((e.vatFils * left) / e.amountFils) }] : [];
  });
}

async function spendingOf(orderId: string): Promise<JobSpending> {
  const [order, cats] = await Promise.all([db.orders.get(orderId), db.expenseCategories.toArray()]);
  const categories = costCategories(cats);
  if (!order) return { ...categories, expenses: [], refundFils: 0 };
  const visits = await db.orders.where('vehicleId').equals(order.vehicleId).toArray();
  const onCar = (await db.expenses.where('vehicleId').equals(order.vehicleId).toArray()).filter((e) => !e.orderId && !e.voidedAt);
  const of = async (id: string) => {
    const [items, own, refundFils] = await Promise.all([db.items.where('orderId').equals(id).toArray(), db.expenses.where('orderId').equals(id).toArray(), supplierRefunds(id)]);
    // Work outside knows the expense that paid for it: that expense is the job's, whatever is written on it; one on the car alone — its visit's.
    const linked = liveLines(items).flatMap((i) => (i.outsource?.expenseId ? [i.outsource.expenseId] : []));
    const paid = linked.length ? (await db.expenses.bulkGet(linked)).filter((e): e is Expense => !!e) : [];
    const others = [...own, ...onCar.filter((e) => jobOfCar(visits, e.date) === id)].filter((e) => !linked.includes(e.id));
    // (Another job's line paid by an expense that stands here: only when there is one of such a kind — the lines are read whole for it.)
    const maybe = new Set(others.filter((e) => e.categoryId !== categories.partsCategoryId).map((e) => e.id));
    const theirs = maybe.size ? new Set(liveLines(await db.items.filter((i) => !!i.outsource?.expenseId && maybe.has(i.outsource.expenseId)).toArray()).map((i) => i.outsource!.expenseId)) : undefined;
    return { items, expenses: await lessShelf([...paid, ...others.filter((e) => !theirs?.has(e.id))].filter((e) => !e.voidedAt)), refundFils };
  };
  // A job split into two invoices («Дублировать»): the receipts of one pay for the other's lines; one gone with no invoice — all of them.
  const byId = new Map(visits.map((o) => [o.id, o]));
  const split = visits.filter((o) => firstOf(o, byId) === firstOf(order, byId));
  const mine = await of(orderId);
  if (split.length < 2) return { ...categories, expenses: mine.expenses, refundFils: mine.refundFils };
  const group = await Promise.all(
    split.map(async (o) => {
      const invoices = await db.invoices.where('orderId').equals(o.id).toArray();
      return { id: o.id, invoices, invoiced: invoices.some((i) => i.type !== 'credit_note' && i.status === 'issued'), gone: goneJob(o), ...(o.id === orderId ? mine : await of(o.id)) };
    }),
  );
  const heirs = heirsOf(group);
  const taken = group.map((g) => {
    const from = group.filter((x) => heirs.get(x.id) === g.id);
    return { ...g, ...categories, stockPaid: true, expenses: [...g.expenses, ...from.flatMap((x) => x.expenses)], refundFils: g.refundFils + from.reduce((s, x) => s + x.refundFils, 0) };
  });
  const me = taken.find((g) => g.id === orderId)!;
  return { ...categories, expenses: me.expenses, refundFils: me.refundFils, moved: movedCosts(taken.filter((g) => g.invoiced || !g.gone)).get(orderId) };
}
