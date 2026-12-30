import { db } from '../db/db';
import { customerLineOf, type CustomerLine, type LineCar } from '../domain/customerLine';
import { dubaiDate, nowIso } from '../domain/dates';
import { groupDebts } from '../domain/debts';
import { loadDebtJobs, loadDebtors, loadHistoryDebts } from './debts';
import { statusOf } from './flow';
import { loadRowBundles, type OrderBundle } from './orders';

const isOpen = (o: { stage: string }) => o.stage !== 'delivered' && o.stage !== 'closed' && o.stage !== 'cancelled';
const carOf = (b: OrderBundle, now: string): LineCar => ({
  orderId: b.order.id,
  vehicleId: b.vehicle.id,
  name: [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || `№${b.order.number}`,
  status: statusOf(b, now),
  ...(b.vehicle.plate?.number ? { plate: b.vehicle.plate } : {}),
  bookedFor: b.order.bookedFor,
});

/**
 * A customer's line (v1.54, the status audit, С6 — domain/customerLine.ts): what they owe, by the same reading as «Долги» (the jobs
 * gone with money due and the invoices from before the app), and their jobs still in the garage, each with its one status. Read for
 * one customer — the card, a found customer, their chat.
 */
export async function loadCustomerLine(customerId: string, { debtOnly = false, now = nowIso() }: { debtOnly?: boolean; now?: string } = {}): Promise<CustomerLine> {
  // A car found in the search says only its owner's debt (its own job's status is beside it): their jobs are not read then.
  const [jobs, history, orders] = await Promise.all([loadDebtJobs(customerId), loadHistoryDebts(customerId), debtOnly ? [] : db.orders.where('customerId').equals(customerId).toArray()]);
  const debtor = groupDebts(jobs, history)[0];
  // (v1.108: what a status is read from — not their journals, notes and photos)
  const cars = (await loadRowBundles(orders.filter(isOpen))).flatMap((b) => (b ? [carOf(b, now)] : []));
  return customerLineOf(debtor, cars, dubaiDate(now));
}

/**
 * Several customers' lines at once (v1.108: the list of a search — thirty customers read one by one, five reads each, at every
 * letter): what is owed as «Долги» reads it for everyone, their jobs in the garage together. By `lineKey`.
 */
export async function loadCustomerLines(asks: { customerId: string; debtOnly?: boolean }[], now = nowIso()): Promise<Map<string, CustomerLine>> {
  if (asks.length < 3) return new Map(await Promise.all(asks.map(async (a) => [lineKey(a.customerId, a.debtOnly), await loadCustomerLine(a.customerId, { debtOnly: a.debtOnly, now })] as const)));
  const whole = [...new Set(asks.filter((a) => !a.debtOnly).map((a) => a.customerId))];
  const [debtors, orders] = await Promise.all([loadDebtors(), whole.length ? db.orders.where('customerId').anyOf(whole).toArray() : []]);
  const owes = new Map(debtors.map((d) => [d.customer.id, d]));
  const cars = new Map<string, LineCar[]>();
  for (const b of await loadRowBundles(orders.filter(isOpen))) if (b) cars.set(b.order.customerId, [...(cars.get(b.order.customerId) ?? []), carOf(b, now)]);
  const today = dubaiDate(now);
  return new Map(asks.map((a) => [lineKey(a.customerId, a.debtOnly), customerLineOf(owes.get(a.customerId), a.debtOnly ? [] : (cars.get(a.customerId) ?? []), today)]));
}
export const lineKey = (customerId: string, debtOnly?: boolean): string => (debtOnly ? `${customerId}|debt` : customerId);
