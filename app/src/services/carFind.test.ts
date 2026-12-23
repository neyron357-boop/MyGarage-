import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { carsBefore, carsHere, findCars, linksOfCar } from '../domain/carFind';
import { loadCarIndex, loadPicked } from './carFind';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * The finder of a car or a customer for an entry of money (v1.111, the owner's note №126): what it is made of, how often the database is
 * asked for it, and what the card of a picked car shows. Every name and number here is made up.
 */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

const person = (name: string, phone: string) => createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
const visit = (customerId: string, name: string, phone: string, number: string, model = 'Camry', arrivedNow = true) =>
  checkIn({ customerId, plate: { emirate: 'DXB', code: 'K', number }, make: 'Toyota', model, name, phone, docLanguage: 'en', complaint: '', arrivedNow });

/** The same car again. */
const again = (o: { vehicleId: string; customerId: string }) => checkIn({ customerId: o.customerId, vehicleId: o.vehicleId, name: 'Ahmed Test', phone: '050 123 4567', docLanguage: 'en', complaint: '', arrivedNow: true } as never);

describe('loadCarIndex', () => {
  it('the cars, whose they are, their jobs — the tables read once and kept until one of them changes', async () => {
    const c = await person('Ahmed Test', '050 123 4567');
    const a = await visit(c.id, 'Ahmed Test', '050 123 4567', '11111');
    const b = await visit(c.id, 'Ahmed Test', '050 123 4567', '22222', 'Hilux');
    await db.orders.update(b.id, { stage: 'closed' });
    const ix = await loadCarIndex();
    expect(carsHere(ix).map((x) => x.car.model)).toEqual(['Camry']);
    expect(carsBefore(ix).map((x) => x.car.model)).toEqual(['Hilux']);
    expect(findCars(ix, '050 123 4567 hilux').cars.map((h) => h.car.id)).toEqual([b.vehicleId]);
    expect(linksOfCar(findCars(ix, 'ahmed 11111').cars[0].car)).toEqual({ vehicleId: a.vehicleId, customerId: c.id, orderId: a.id });
    // asked again — the very same, nothing read
    expect(await loadCarIndex()).toBe(ix);
    // a new car: there the next time
    const n = await visit(c.id, 'Ahmed Test', '050 123 4567', '33333', 'Yaris');
    const next = await loadCarIndex();
    expect(next).not.toBe(ix);
    expect(findCars(next, 'yaris').cars.map((h) => h.car.id)).toEqual([n.vehicleId]);
  });
  it('a line, a photo, a note written — not what it is made of: nothing is read again', async () => {
    const c = await person('Ahmed Test', '050 123 4567');
    const a = await visit(c.id, 'Ahmed Test', '050 123 4567', '11111');
    const ix = await loadCarIndex();
    await db.items.add({ id: uid(), orderId: a.id } as never);
    expect(await loadCarIndex()).toBe(ix);
  });
});

describe('loadPicked', () => {
  it('the car, whose it is, its jobs with their statuses: the open first, then the latest', async () => {
    const c = await person('Ahmed Test', '050 123 4567');
    const old = await visit(c.id, 'Ahmed Test', '050 123 4567', '11111');
    await db.orders.update(old.id, { stage: 'closed', arrivedAt: '2026-01-10T08:00:00.000Z', createdAt: '2026-01-10T08:00:00.000Z' });
    const mid = await again(old);
    await db.orders.update(mid.id, { stage: 'closed', arrivedAt: '2026-05-10T08:00:00.000Z', createdAt: '2026-05-10T08:00:00.000Z' });
    const now = await again(old);
    await addItem(now.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 0, vatRateBp: 500 });
    const p = await loadPicked({ vehicleId: now.vehicleId, customerId: c.id });
    expect([p.vehicle?.model, p.customer?.name, p.cars]).toEqual(['Camry', 'Ahmed Test', undefined]);
    expect(p.jobs.map((j) => [j.order.id, j.open])).toEqual([
      [now.id, true],
      [mid.id, false],
      [old.id, false],
    ]);
    expect(p.jobs.every((j) => !!j.status)).toBe(true);
    expect(p.jobs[1].status?.kind).toBe('closed');
  });
  it('the job linked is among them however old it is; a customer alone — how many cars he has', async () => {
    const c = await person('Ahmed Test', '050 123 4567');
    const jobs: Awaited<ReturnType<typeof visit>>[] = [];
    for (let i = 0; i < 15; i++) {
      const o = i ? await again(jobs[0]) : await visit(c.id, 'Ahmed Test', '050 123 4567', '11111');
      const at = `2026-01-${String(i + 1).padStart(2, '0')}T08:00:00.000Z`;
      await db.orders.update(o.id, { stage: 'closed', arrivedAt: at, createdAt: at });
      jobs.push(o);
    }
    expect((await loadPicked({ vehicleId: jobs[0].vehicleId })).jobs.map((j) => j.order.id)).not.toContain(jobs[0].id);
    const p = await loadPicked({ vehicleId: jobs[0].vehicleId, orderId: jobs[0].id });
    expect(p.jobs).toHaveLength(13);
    expect(p.jobs.at(-1)?.order.id).toBe(jobs[0].id);
    // an entry that keeps its job only (written before the car was): the car and the customer are the job's
    const only = await loadPicked({ orderId: jobs[0].id });
    expect([only.vehicle?.id, only.customer?.id]).toEqual([jobs[0].vehicleId, c.id]);
    const who = await loadPicked({ customerId: c.id });
    expect([who.vehicle, who.customer?.id, who.cars, who.jobs]).toEqual([undefined, c.id, 1, []]);
    expect(await loadPicked({})).toMatchObject({ jobs: [] });
  });
});
