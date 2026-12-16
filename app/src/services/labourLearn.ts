import { db } from '../db/db';
import { lineName } from '../domain/items';
import { LIST_DAY, learnRates, type LearnJob } from '../domain/labourLearn';
import { labourClassOf, worksInWords, type LabourRates, type LearntRates, type PartLine } from '../domain/labourRates';
import { isLabourCharge } from '../domain/linePrices';
import type { Invoice, Order, Vehicle } from '../domain/types';
import { keptRead } from './tableCache';

/*
 * What the garage's newest jobs say of its labour prices (v1.85, domain/labourLearn.ts) — read off the invoices in force since the
 * list's day: an invoice holds its job's lines as they were charged, so nothing else of the job is read. Read again when an invoice is
 * written; nothing is kept in the data.
 */

/** How far back the newest jobs are looked at. */
const DAYS = 120;
const DAY = 86_400_000;

/** An invoice as a job the prices are learnt from (none — no labour charge on it, or no word of what it was for). */
export function learnJobOf(inv: Pick<Invoice, 'orderId' | 'issuedAt' | 'lines'>, order: Pick<Order, 'number' | 'arrivedAt' | 'createdAt'> | undefined, car: Pick<Vehicle, 'make' | 'model' | 'type'> | undefined): LearnJob | undefined {
  const charges = inv.lines.filter((l) => l.kind === 'labor' && isLabourCharge(l.description) && l.net > 0);
  if (!charges.length || !order) return undefined;
  const parts: PartLine[] = inv.lines.filter((l) => l.kind === 'part').map((l) => ({ title: lineName(l.description.trim()), qty: l.qty || 1, paid: l.unitPriceFils }));
  const lines = parts.length ? parts : charges.flatMap((l) => worksInWords(l.description));
  if (!lines.length) return undefined;
  return {
    orderId: inv.orderId,
    no: String(order.number),
    at: inv.issuedAt,
    cls: labourClassOf(car),
    lines,
    net: charges.reduce((s, l) => s + l.net, 0),
    car: [car?.make, car?.model].filter(Boolean).join(' '),
    final: true,
  };
}

/** The newest jobs' labour (the invoices in force since the list's day, the last months of them). */
async function newestJobs(now = Date.now()): Promise<LearnJob[]> {
  const from = new Date(Math.max(Date.parse(`${LIST_DAY}T20:00:00Z`), now - DAYS * DAY)).toISOString();
  const invoices = (await db.invoices.where('issuedAt').above(from).toArray()).filter((i) => i.status === 'issued' && i.type !== 'credit_note');
  if (!invoices.length) return [];
  const orders = await db.orders.bulkGet([...new Set(invoices.map((i) => i.orderId))]);
  const byId = new Map(orders.filter((o): o is Order => !!o).map((o) => [o.id, o]));
  const cars = new Map((await db.vehicles.bulkGet([...new Set([...byId.values()].map((o) => o.vehicleId))])).filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  return invoices.map((i) => learnJobOf(i, byId.get(i.orderId), cars.get(byId.get(i.orderId)?.vehicleId ?? ''))).filter((j): j is LearnJob => !!j);
}

/** The works' prices the newest jobs say, over the list's (`own` — the owner's, never moved). */
export async function learntRates(own?: LabourRates): Promise<LearntRates> {
  return learnRates(await keptRead(`labourLearn:${db.name}`, ['invoices'], newestJobs), own);
}
