import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { formatPhone } from '../domain/phone';
import { formatPlate, hasPlate } from '../domain/plates';
import type { Media, Vehicle } from '../domain/types';
import { createVehicle, type VehicleInput } from './customers';
import { AppError } from './errors';
import { assertJobOpen } from './monthLock';
import { logEvent, setJobCustomer } from './orders';

/*
 * The job's car put right (v1.69, the owner: «данные автомобиля нужно было изменить… я перепутал… номер автомобиля и данные
 * совсем относятся к другому автомобилю… из-за того, что такой же номер существовал, система не позволяла изменить»): the job
 * goes to another car — one the garage already has (found by its plate) or a new one — and the car it was on stays as it was,
 * with its own visits. What the job holds goes with it; the car's own photos taken on this visit go too when asked. The
 * customer of the job follows the car's owner when asked. Not the plate of the car it was on: that is another car's.
 */

/** Before the job was made at the counter, its car's photos may have been taken a little earlier. */
const BEFORE_MS = 30 * 60_000;

/**
 * The car's own photos (its main photo, VIN, Mulkiya) taken on this visit: from the job's arrival until the car's next visit.
 * A kept one (`locked`) stays.
 */
export async function visitCarPhotos(orderId: string): Promise<Media[]> {
  const order = await db.orders.get(orderId);
  if (!order) return [];
  const came = order.arrivedAt ?? order.createdAt;
  const from = new Date(Date.parse(came) - BEFORE_MS).toISOString();
  const next = (await db.orders.where('vehicleId').equals(order.vehicleId).toArray())
    .filter((o) => o.id !== orderId && o.stage !== 'cancelled')
    .map((o) => o.arrivedAt ?? o.createdAt)
    .filter((at) => at > came)
    .sort()[0];
  return (await db.media.where('ownerId').equals(order.vehicleId).toArray()).filter(
    (m) => m.ownerType === 'vehicle' && !m.locked && m.createdAt >= from && (!next || m.createdAt < next),
  );
}

/** What «Отменить» needs after the job was put on another car. */
export interface CarUndo {
  orderId: string;
  from: string;
  to: string;
  /** The car's photos that went with the job. */
  photos: string[];
  /** The job's customer before (when it followed the car's owner). */
  customerFrom?: string;
  /** The car made for the job here (a new one) — gone again with «Отменить» when nothing else is its. */
  created?: string;
}

const carWords = (v: Pick<Vehicle, 'make' | 'model' | 'plate'>) => [[v.make, v.model].filter(Boolean).join(' '), hasPlate(v.plate) ? formatPlate(v.plate, 'en') : ''].filter(Boolean).join(' · ');

/** The job and what it holds to the car `to`; the photos named go with it. */
async function moveJob(orderId: string, from: string, to: Vehicle, photos: string[]): Promise<void> {
  const now = nowIso();
  await db.transaction('rw', [db.orders, db.media, db.expenses, db.incomes, db.claims, db.events], async () => {
    await db.orders.update(orderId, { vehicleId: to.id, carSetAt: now, updatedAt: now });
    for (const id of photos) await db.media.update(id, { ownerId: to.id });
    // The job's money and claims said its car: they say the car it is on now.
    await db.expenses.where('orderId').equals(orderId).filter((e) => e.vehicleId === from).modify({ vehicleId: to.id });
    await db.incomes.where('orderId').equals(orderId).filter((i) => i.vehicleId === from).modify({ vehicleId: to.id });
    await db.claims.where('orderId').equals(orderId).modify({ vehicleId: to.id });
    await logEvent(orderId, 'car_changed', { from, to: to.id, car: carWords(to) });
  });
}

/**
 * The job on another car the garage has. `customer` — the job's customer becomes the car's owner (when another);
 * `photos` — the car's own photos of this visit go with it (`visitCarPhotos`).
 */
export async function setJobVehicle(orderId: string, vehicleId: string, opts: { customer?: boolean; photos?: boolean } = {}): Promise<CarUndo> {
  await assertJobOpen(orderId);
  const [order, car] = await Promise.all([db.orders.get(orderId), db.vehicles.get(vehicleId)]);
  if (!order || !car || car.archivedAt) throw new AppError('err.notFound');
  const from = order.vehicleId;
  if (from === vehicleId) return { orderId, from, to: vehicleId, photos: [] };
  const photos = opts.photos ? (await visitCarPhotos(orderId)).map((m) => m.id) : [];
  await moveJob(orderId, from, car, photos);
  const customerFrom = opts.customer && car.customerId && car.customerId !== order.customerId ? order.customerId : undefined;
  if (customerFrom) await setJobCustomer(orderId, car.customerId);
  return { orderId, from, to: vehicleId, photos, ...(customerFrom ? { customerFrom } : {}) };
}

/** The job on a new car — the job's customer's (the plate must be nobody's); the car it was on stays as it was. */
export async function setJobNewVehicle(orderId: string, input: VehicleInput, opts: { photos?: boolean } = {}): Promise<CarUndo> {
  await assertJobOpen(orderId);
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const car = await createVehicle(order.customerId, input);
  const u = await setJobVehicle(orderId, car.id, { photos: opts.photos });
  return { ...u, created: car.id };
}

/**
 * «Отменить» right after: the job back on its car with the photos that went, its customer as it was; a car made for it here —
 * gone again when nothing else is its. False — the job is on another car since: nothing is changed.
 */
export async function undoJobVehicle(u: CarUndo): Promise<boolean> {
  const [order, back] = await Promise.all([db.orders.get(u.orderId), db.vehicles.get(u.from)]);
  if (!order || order.vehicleId !== u.to || !back) return false;
  const left = new Set((await db.media.bulkGet(u.photos)).filter((m): m is Media => !!m && m.ownerId === u.to).map((m) => m.id));
  await moveJob(u.orderId, u.to, back, u.photos.filter((id) => left.has(id)));
  if (u.customerFrom && (await db.customers.get(u.customerFrom))) await setJobCustomer(u.orderId, u.customerFrom);
  if (u.created) {
    const [jobs, media] = await Promise.all([db.orders.where('vehicleId').equals(u.created).count(), db.media.where('ownerId').equals(u.created).count()]);
    if (!jobs && !media)
      await db.transaction('rw', db.vehicles, db.ownerships, async () => {
        await db.ownerships.where('vehicleId').equals(u.created!).delete();
        await db.vehicles.delete(u.created!);
      });
  }
  return true;
}

/** What the job's car card asks (v1.69): the job's number and customer, the car's other visits, its photos of this visit. */
export interface JobCarFacts {
  number: number;
  customerId: string;
  customerName: string;
  /** The car's other visits (jobs, invoices of before the app): it is a car of its own, not only this job's. */
  visits: number;
  photos: number;
}

export async function jobCarFacts(orderId: string): Promise<JobCarFacts | undefined> {
  const order = await db.orders.get(orderId);
  if (!order) return undefined;
  const [customer, jobs, history, photos] = await Promise.all([
    db.customers.get(order.customerId),
    db.orders.where('vehicleId').equals(order.vehicleId).filter((o) => o.id !== orderId && o.stage !== 'cancelled').count(),
    db.historyInvoices.where('vehicleId').equals(order.vehicleId).count(),
    visitCarPhotos(orderId),
  ]);
  const customerName = customer ? (customer.type === 'company' && customer.companyName) || customer.name || formatPhone(customer.phone) : '';
  return { number: order.number, customerId: order.customerId, customerName, visits: jobs + history, photos: photos.length };
}
