import { db } from '../db/db';
import { buildCarIndex, OPEN_STAGES, type CarIndex } from '../domain/carFind';
import type { JobStatus } from '../domain/jobStatus';
import type { Customer, Order, Vehicle } from '../domain/types';
import type { Links } from './ledger';
import { loadStatuses } from './flow';
import { keptRead, wholeTable } from './tableCache';

/*
 * What the finder of a car or a customer looks through (v1.110, the owner's note №126) — read once for the whole picker, three tables whole,
 * and kept until one of them changes: a letter typed, a row drawn ask the database for nothing (domain/carFind.ts does the finding).
 */

/** The tables the finder is made of. */
export const CAR_FIND_TABLES = ['customers', 'vehicles', 'orders'];

export function loadCarIndex(): Promise<CarIndex> {
  return keptRead('carFind', CAR_FIND_TABLES, async () => {
    const [customers, vehicles, orders] = await Promise.all([wholeTable(db.customers), wholeTable(db.vehicles), wholeTable(db.orders)]);
    return buildCarIndex(customers, vehicles, orders);
  });
}

/** How many of a car's jobs are offered under it. */
const JOBS = 12;

export interface PickedLink {
  vehicle?: Vehicle;
  customer?: Customer;
  /** How many cars the customer has (no car picked). */
  cars?: number;
  /** The car's jobs: the open ones first, then the latest visits — and the one linked, however old it is. */
  jobs: { order: Order; open: boolean; status?: JobStatus }[];
}

const isOpen = (o: Order) => OPEN_STAGES.has(o.stage);

/** What is picked, as its card shows it: the car, whose it is, the car's jobs with their statuses. */
export async function loadPicked(value: Links): Promise<PickedLink> {
  const linked = value.orderId ? await db.orders.get(value.orderId) : undefined;
  const vehicleId = value.vehicleId ?? linked?.vehicleId;
  const customerId = value.customerId ?? linked?.customerId;
  const [vehicle, customer, orders, cars] = await Promise.all([
    vehicleId ? db.vehicles.get(vehicleId) : undefined,
    customerId ? db.customers.get(customerId) : undefined,
    vehicleId ? db.orders.where('vehicleId').equals(vehicleId).toArray() : [],
    !vehicleId && customerId ? db.vehicles.where('customerId').equals(customerId).toArray() : [],
  ]);
  const day = (o: Order) => o.arrivedAt ?? o.createdAt;
  orders.sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || day(b).localeCompare(day(a)) || b.number - a.number);
  const shown = orders.slice(0, JOBS);
  const own = value.orderId && !shown.some((o) => o.id === value.orderId) ? orders.find((o) => o.id === value.orderId) : undefined;
  if (own) shown.push(own);
  const statuses = await loadStatuses(shown.map((o) => o.id));
  return { vehicle, customer, cars: vehicleId ? undefined : cars.filter((v) => !v.archivedAt).length, jobs: shown.map((order) => ({ order, open: isOpen(order), status: statuses.get(order.id) })) };
}
