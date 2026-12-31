import { db } from '../db/db';
import { customerLineOf, type CustomerLine } from '../domain/customerLine';
import { dubaiDate, nowIso } from '../domain/dates';
import { groupDebts } from '../domain/debts';
import { activeInvoice, amendingInvoice, invoiceSince } from '../domain/invoice';
import { isAwaitingClient } from '../domain/items';
import type { JobStatus } from '../domain/jobStatus';
import { chosenOnJob, nextStep, nowOrder, pricesMissing, READY_WORDS, type NextStep } from '../domain/nextStep';
import { orderLocked } from '../domain/orderLock';
import type { Customer, Vehicle } from '../domain/types';
import { visitCovers } from './cover';
import { loadDebtJobs, loadHistoryDebts } from './debts';
import { AppError } from './errors';
import { carArrived, phaseOf, statusOf, type LeaveUndo } from './flow';
import { loadRowBundles, type OrderBundle } from './orders';

/*
 * The customer's card (v1.149, the owner, 31/12: «Номер 16 вариант 1» — «Сначала то, что сейчас»): their cars in the garage with the
 * next step of each, what they owe, the visits before. One reading for the screen.
 */

export interface CardJob {
  b: OrderBundle;
  status: JobStatus;
  /** What is left to pay of a visit gone — the same as in «Долги» (0 — nothing). */
  dueFils: number;
  /** The car's photo at that visit. */
  cover?: string;
}
export interface CardNow extends CardJob {
  step?: NextStep;
  /** Lines without a price (`price`). */
  unpriced: number;
}

export interface CustomerCard {
  c: Customer;
  cars: Vehicle[];
  /** In the garage or to come: the manager's move first. */
  now: CardNow[];
  /** The rest, the latest first. */
  visits: CardJob[];
  line: CustomerLine;
  /** Every invoice they were given, those from before the app too. */
  invoicedFils: number;
}

/** When a visit was: the day the car came. */
export const visitAt = (o: { arrivedAt?: string; createdAt: string }): string => o.arrivedAt ?? o.createdAt;

export async function loadCustomerCard(id: string, now = nowIso()): Promise<CustomerCard | null> {
  const c = await db.customers.get(id);
  if (!c) return null;
  const [cars, orders, before, jobs, dues] = await Promise.all([
    db.vehicles.where('customerId').equals(id).toArray(),
    db.orders.where('customerId').equals(id).toArray(),
    db.historyInvoices.where('customerId').equals(id).toArray(),
    loadDebtJobs(id),
    loadHistoryDebts(id),
  ]);
  const bundles = (await loadRowBundles(orders)).flatMap((b) => (b ? [b] : []));
  const debtor = groupDebts(jobs, dues)[0];
  const owed = new Map(jobs.map((j) => [j.order.id, j.dueFils]));
  const card = (b: OrderBundle): CardJob => ({ b, status: statusOf(b, now), dueFils: Math.max(0, owed.get(b.order.id) ?? 0) });
  const all = bundles.map(card);
  // (one taken off the board by hand is not «сейчас» — it stands among the visits with its status)
  const isNow = (x: CardJob) => !!x.status.tab && !x.b.order.archivedAt;
  const here = nowOrder(all.filter(isNow));
  const visits = all.filter((x) => !isNow(x)).sort((a, b) => visitAt(b.b.order).localeCompare(visitAt(a.b.order)));
  const [covers, told] = await Promise.all([visitCovers([...here, ...visits.slice(0, 1)].map((x) => x.b.order)), toldReady(here.filter((x) => phaseOf(x.b) === 'out').map((x) => x.b))]);
  const reach = !!(c.whatsapp || c.phone);
  return {
    c,
    cars,
    now: here.map((x) => {
      const { order, items, invoices, versions } = x.b;
      const unpriced = pricesMissing(items);
      const waiting = items.filter(isAwaitingClient);
      const step = nextStep({
        phase: phaseOf(x.b),
        unpriced,
        chosenThere: chosenOnJob(order, items),
        locked: orderLocked(order),
        amending: !!amendingInvoice(invoices),
        reach,
        quote: versions.some((v) => waiting.some((i) => i.lastVersionId === v.id)),
        invoiced: !!activeInvoice(invoices),
        told: told.has(order.id),
      });
      return { ...x, step, unpriced, cover: covers.get(order.id) };
    }),
    visits: visits.map((x) => ({ ...x, cover: covers.get(x.b.order.id) })),
    line: customerLineOf(debtor, [], dubaiDate(now)),
    invoicedFils: bundles.reduce((a, b) => a + (activeInvoice(b.invoices)?.totalFils ?? 0), 0) + before.reduce((a, h) => a + h.totalFils, 0),
  };
}

/** Of these jobs — those whose customer was told the car is ready since the invoice says what it says. */
async function toldReady(jobs: OrderBundle[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const b of jobs) {
    const inv = activeInvoice(b.invoices);
    if (!inv) continue;
    const since = invoiceSince(inv);
    if ((await db.messages.where('orderId').equals(b.order.id).toArray()).some((m) => READY_WORDS.includes(m.template) && m.createdAt >= since)) out.add(b.order.id);
  }
  return out;
}

/** A booked car has come, said from the customer's card — with what «Отменить» needs (`undoLeave`: the job as it was). */
export async function arrivedFromCard(orderId: string): Promise<LeaveUndo> {
  const before = await db.orders.get(orderId);
  if (!before) throw new AppError('err.notFound');
  await carArrived(orderId);
  return { orderId, before, at: (await db.orders.get(orderId))?.stageChangedAt ?? '', writtenOff: [] };
}
