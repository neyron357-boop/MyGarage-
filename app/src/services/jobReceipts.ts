import { db } from '../db/db';
import { firstOf } from '../domain/jobCopy';
import { jobOfCar } from '../domain/profit';
import { boughtRoles } from '../domain/shelf';
import type { Order, ShelfRole } from '../domain/types';
import { wholeTable } from './tableCache';

/**
 * What the receipts of a job bought of the shelf's kinds (v1.140, №27): the same receipts its cost counts (services/jobSpending.ts) — its own,
 * those on the car alone in its visit, those of the other half of a job split in two —, less what of them was put onto the shelf.
 */
export async function boughtForJob(order: Pick<Order, 'id' | 'vehicleId' | 'copyOf'>): Promise<Set<ShelfRole>> {
  const visits = await db.orders.where('vehicleId').equals(order.vehicleId).toArray();
  const byId = new Map(visits.map((o) => [o.id, o]));
  const ids = new Set([order.id, ...visits.filter((o) => firstOf(o, byId) === firstOf(order, byId)).map((o) => o.id)]);
  const [own, onCar] = await Promise.all([db.expenses.where('orderId').anyOf([...ids]).toArray(), db.expenses.where('vehicleId').equals(order.vehicleId).toArray()]);
  const receipts = [...own, ...onCar.filter((e) => !e.orderId && ids.has(jobOfCar(visits, e.date) ?? ''))];
  if (!receipts.length) return new Set();
  const [moves, stock] = await Promise.all([wholeTable(db.stockMoves), wholeTable(db.stock)]);
  const roleOfId = new Map(stock.map((p) => [p.id, p.role]));
  const put = new Map<string, Set<ShelfRole>>();
  for (const m of moves) {
    const role = m.expenseId ? roleOfId.get(m.stockId) : undefined;
    if (role) put.set(m.expenseId!, (put.get(m.expenseId!) ?? new Set()).add(role));
  }
  return boughtRoles(receipts, put);
}
