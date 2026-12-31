import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { liveLines, type Phase } from '../domain/flow';
import { itemAmounts } from '../domain/items';
import { formatPlate } from '../domain/plates';
import type { Customer, HistoryInvoice, Order, Vehicle } from '../domain/types';
import { monthsWithNow, workMonths, type OpenWork, type WorkMonth } from '../domain/workMonths';
import { groupDebts, type Debtor } from '../domain/debts';
import { customerAccount } from './account';
import { loadDebtJobs, loadHistoryDebts } from './debts';
import { phaseOf, statusOf } from './flow';
import type { JobStatus } from '../domain/jobStatus';
import { loadRowBundles } from './orders';

/*
 * A customer's works by month (v0.69, «Долги» → a customer → «По месяцам»; the grouping — domain/workMonths.ts): its
 * account as the statement counts it, and its jobs still in the workshop, with what each row shows — the car, the job's
 * number, a job in the workshop's step.
 */

export interface WorkMonthsView {
  customer: Customer;
  months: WorkMonth[];
  /** Each job of the customer: the job, its car, and — in the workshop — its step. */
  jobs: Map<string, { order: Order; vehicle?: Vehicle; phase?: Phase; status?: JobStatus }>;
  history: Map<string, HistoryInvoice>;
  leftFils: number;
  /** What it owes, as its card in «Долги» has it (v1.154): the months' terms are told by it (`monthTerm`); owing nothing — none. */
  debtor?: Debtor;
}

/** In the workshop: arrived, not gone, not cancelled (a car booked for later is not a work yet). */
const inWorkshop = (o: Order) => !['delivered', 'closed', 'cancelled', 'booked'].includes(o.stage);

export async function loadWorkMonths(customerId: string): Promise<WorkMonthsView | undefined> {
  const account = await customerAccount(customerId);
  if (!account) return undefined;
  const [orders, history, owing, old] = await Promise.all([
    db.orders.where('customerId').equals(customerId).toArray(),
    db.historyInvoices.where('customerId').equals(customerId).toArray(),
    loadDebtJobs(customerId),
    loadHistoryDebts(customerId),
  ]);
  const cars = await db.vehicles.bulkGet([...new Set(orders.map((o) => o.vehicleId))]);
  const car = new Map(cars.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  const open = orders.filter(inWorkshop);
  const bundles = (await loadRowBundles(open)).filter((b): b is NonNullable<typeof b> => !!b);
  const jobs = new Map(orders.map((order) => [order.id, { order, vehicle: car.get(order.vehicleId) } as { order: Order; vehicle?: Vehicle; phase?: Phase; status?: JobStatus }]));
  const works: OpenWork[] = bundles.map((b) => {
    jobs.get(b.order.id)!.phase = phaseOf(b);
    // v1.52: its one status (domain/jobStatus.ts) — the board's words.
    jobs.get(b.order.id)!.status = statusOf(b);
    const v = car.get(b.order.vehicleId);
    return {
      orderId: b.order.id,
      date: dubaiDate(b.order.arrivedAt ?? b.order.createdAt),
      totalFils: liveLines(b.items).reduce((a, i) => a + itemAmounts(i).gross, 0),
      label: v ? [[v.make, v.model].filter(Boolean).join(' '), formatPlate(v.plate, 'en')].filter(Boolean).join(' · ') : undefined,
    };
  });
  const months = monthsWithNow(workMonths(account.lines, account.payments, works, account.customer), dubaiDate(), account.customer);
  return {
    customer: account.customer,
    months,
    jobs,
    history: new Map(history.map((h) => [h.id, h])),
    leftFils: months.reduce((a, m) => a + m.leftFils, 0),
    debtor: groupDebts(owing, old)[0],
  };
}
