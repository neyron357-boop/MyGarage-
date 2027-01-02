import { db, recordsOf } from '../db/db';
import { broughtBy, type Brought } from '../domain/marketers';
import type { Customer, Marketer, Vehicle } from '../domain/types';
import { dataWhole } from './customers';
import { loadMarketers } from './marketers';
import { bookFor, loadReportCars } from './report';
import { wholeTable } from './tableCache';

/* What each marketer's customers brought (v1.172 — domain/marketers.ts), read for its screens. */

export interface BroughtView {
  marketers: Marketer[];
  rows: Brought[];
  /** The garage's data is all here — one not found is not there at all. */
  whole: boolean;
}

export async function loadBrought(from: string, to: string, today: string): Promise<BroughtView> {
  const [book, customers, marketers] = await Promise.all([bookFor(), wholeTable(db.customers), loadMarketers()]);
  return { marketers, rows: broughtBy(book, customers, marketers, from, to, today), whole: dataWhole() };
}

/** The names of a list's rows: the customers, their cars, the car of each job. */
export interface BroughtWho {
  /** Whom it was asked about — others are not read yet, not nameless. */
  asked: ReadonlySet<string>;
  customers: Map<string, Customer>;
  cars: Map<string, Vehicle[]>;
  titles: Map<string, string>;
}

export async function loadBroughtWho(customerIds: string[], orderIds: string[]): Promise<BroughtWho> {
  const [customers, vehicles, jobs] = await Promise.all([recordsOf(db.customers, customerIds), db.vehicles.where('customerId').anyOf(customerIds).toArray(), loadReportCars(orderIds)]);
  const cars = new Map<string, Vehicle[]>();
  for (const v of vehicles) cars.set(v.customerId, [...(cars.get(v.customerId) ?? []), v]);
  return { asked: new Set(customerIds), customers: new Map(customers.flatMap((c) => (c ? [[c.id, c] as const] : []))), cars, titles: new Map([...jobs].map(([id, x]) => [id, x.title])) };
}
