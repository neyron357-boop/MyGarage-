import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { jobBegan, marketerNow, withMarketer } from '../domain/marketers';
import type { Customer, CustomerSource, Marketer, MarketerStep, Order, Vehicle } from '../domain/types';
import { AppError } from './errors';

/*
 * The marketers and whose each customer is (v1.172 — domain/marketers.ts). A customer's card never writes `marketer` with the rest of it:
 * only from here, so a card open on another device does not put an old one back.
 */

export const loadMarketers = async (): Promise<Marketer[]> => (await db.marketers.toArray()).sort((a, b) => Number(!!a.hiddenAt) - Number(!!b.hiddenAt) || a.name.localeCompare(b.name));

/** A new one; the same name is there already — that one (hidden — offered again). */
export async function addMarketer(name: string): Promise<Marketer> {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new AppError('marketer.nameNeeded');
  return db.transaction('rw', db.marketers, async () => {
    const same = (await db.marketers.toArray()).find((m) => m.name.toLowerCase() === clean.toLowerCase());
    if (same) {
      if (same.hiddenAt) await db.marketers.update(same.id, { hiddenAt: undefined });
      return { ...same, hiddenAt: undefined };
    }
    const m: Marketer = { id: uid(), name: clean, createdAt: nowIso() };
    await db.marketers.add(m);
    return m;
  });
}

export async function renameMarketer(id: string, name: string): Promise<void> {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new AppError('marketer.nameNeeded');
  if ((await db.marketers.toArray()).some((m) => m.id !== id && m.name.toLowerCase() === clean.toLowerCase())) throw new AppError('marketer.nameTaken');
  await db.marketers.update(id, { name: clean });
}

/** No longer offered for new customers; the customers and the money stay theirs. */
export async function hideMarketer(id: string, hidden: boolean): Promise<void> {
  await db.marketers.update(id, { hiddenAt: hidden ? nowIso() : undefined });
}

/** Whose each of these was before — to put back by «Отменить». */
export type MarketersWere = { id: string; marketer?: MarketerStep[] }[];

/**
 * These customers are this marketer's (none — the garage's): `always` — with every job of theirs; `new` — from the next job on, those before
 * stay with the one of then; `first` — with every job where nobody was ever written down, else from the next one.
 */
export async function setMarketer(customerIds: string[], id: string | undefined, from: 'always' | 'new' | 'first'): Promise<MarketersWere> {
  return db.transaction('rw', db.customers, async () => {
    const was: MarketersWere = [];
    const now = nowIso();
    for (const c of await db.customers.bulkGet(customerIds)) {
      if (!c) continue;
      was.push({ id: c.id, marketer: c.marketer });
      await db.customers.update(c.id, { marketer: withMarketer(c.marketer, id, from === 'always' || (from === 'first' && !c.marketer?.length) ? 'always' : now) });
    }
    return was;
  });
}

export async function putMarketersBack(was: MarketersWere): Promise<void> {
  await db.transaction('rw', db.customers, async () => {
    for (const w of was) await db.customers.update(w.id, { marketer: w.marketer });
  });
}

export async function setSource(customerId: string, source: CustomerSource | undefined): Promise<void> {
  await db.customers.update(customerId, { source });
}

/** When the job's visit began — a copy's with its original (domain/marketers.ts), as the money counts it. */
export async function jobBeganAt(o: Order): Promise<string> {
  const chain = new Map([[o.id, o]]);
  for (let id = o.copyOf?.id; id && !chain.has(id); ) {
    const from = await db.orders.get(id);
    if (!from) break;
    chain.set(from.id, from);
    id = from.copyOf?.id;
  }
  return jobBegan(o, chain);
}

export const jobsOfCustomer = (id: string): Promise<number> => db.orders.where('customerId').equals(id).count();

/** A customer to be marked: who, their cars, how many visits, when they were here last. */
export interface FreeCustomer {
  c: Customer;
  cars: Vehicle[];
  visits: number;
  seen: string;
}

/** The customers nobody is written down for, the latest here first. */
export async function freeCustomers(): Promise<FreeCustomer[]> {
  const [customers, vehicles, orders] = await Promise.all([db.customers.toArray(), db.vehicles.toArray(), db.orders.toArray()]);
  const cars = new Map<string, Vehicle[]>();
  for (const v of vehicles) cars.set(v.customerId, [...(cars.get(v.customerId) ?? []), v]);
  const visits = new Map<string, { n: number; last: string }>();
  for (const o of orders) {
    const was = visits.get(o.customerId) ?? { n: 0, last: '' };
    visits.set(o.customerId, { n: was.n + 1, last: o.createdAt > was.last ? o.createdAt : was.last });
  }
  return customers
    .filter((c) => !c.archivedAt && !marketerNow(c))
    .map((c) => ({ c, cars: cars.get(c.id) ?? [], visits: visits.get(c.id)?.n ?? 0, seen: visits.get(c.id)?.last || c.createdAt }))
    .sort((a, b) => b.seen.localeCompare(a.seen));
}
