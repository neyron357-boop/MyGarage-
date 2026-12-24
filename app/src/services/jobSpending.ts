import { db } from '../db/db';
import { liveLines } from '../domain/flow';
import { costCategories, firstOf, goneJob, heirsOf, jobOfCar, movedCosts, type CostCategories, type MovedCosts } from '../domain/profit';
import type { Expense } from '../domain/types';
import { supplierRefunds } from './parts';

/*
 * What went out for one job — for «Прибыль» on it and «Владельцу на проверку» (v1.116): the same records, matched the same way as in the
 * report (domain/reports.ts `profitBook`), so a car's profit is one figure wherever it is looked at.
 */
export interface JobSpending extends CostCategories {
  expenses: Expense[];
  refundFils: number;
  moved?: MovedCosts;
}

export async function loadJobSpending(orderId: string): Promise<JobSpending> {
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
    return { items, expenses: [...paid, ...others.filter((e) => !theirs?.has(e.id))].filter((e) => !e.voidedAt), refundFils };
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
