import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { ScanDiag } from '../domain/types';
import { addDiagParts, afterJobFromDiag, diagJob, diagPartsOnJobs, diagTargets, holdDiagParts, undoDiagJob, undoDiagParts } from './diagParts';
import { lockOrder } from './orderLock';
import { checkIn, createOrder } from './orders';
import { settleScanDiags } from './scanDiags';
import { ensureSeed } from './seed';

/*
 * v1.105 — «В заказ»: the AI summary's parts put on a job only by a person — one open job at once with «Отменить», several — a choice,
 * none — a job for the car's own customer (never one made up), each part once. Made-up cars and codes.
 */

const VIN = 'JN1AB0000AB000777';
const now = new Date();
const diag = (p: Partial<ScanDiag> = {}): ScanDiag => ({
  id: 'sd_' + uid(),
  key: 'sn:1:' + uid(),
  hash: 'b'.repeat(64),
  vid: 1,
  startedAt: new Date(now.getTime() - 60_000).toISOString(),
  receivedAt: now.toISOString(),
  firstReceivedAt: now.toISOString(),
  vin: VIN,
  vehicle: { make: 'NISSAN', model: 'ALTIMA' },
  vinInfo: null,
  systems: [{ id: 1, name: 'BCM', nameId: 'bcm' }],
  dtcs: [{ id: 1, systemId: 1, code: 'B26E9-00', description: 'Lock Fault', status: 'CRNT' }],
  ...p,
});
const car = (n: string) => ({ plate: { emirate: 'DXB' as const, code: 'K', number: n }, make: 'Nissan', model: 'Altima', name: 'Diag Test', phone: `050 111 ${n.slice(-4)}`, docLanguage: 'en' as const, complaint: '', arrivedNow: true, vin: VIN });
const lock = { name: 'Steering lock unit', qty: 1, codes: ['B26E9-00'] };

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('v1.105: the summary’s parts on a job', () => {
  it('one open job — at once, a draft linked to the session and its codes; the same part again — not twice; «Отменить» — as it was', async () => {
    const order = await checkIn(car('41234'));
    const d = diag();
    await db.scanDiags.put(d);
    await settleScanDiags();
    const t = await diagTargets(d.id);
    expect(t.jobs.map((o) => o.id)).toEqual([order.id]);
    const r = await addDiagParts(order.id, d.id, [lock, { name: 'Battery', qty: 1, codes: ['B26E9-00'], priceFils: 52_500 }]);
    expect(r.added.map((i) => [i.titleEn, i.approvalState, i.kind, i.fromDiag?.codes])).toEqual([
      ['STEERING LOCK UNIT', 'draft', 'part', ['B26E9-00']],
      ['BATTERY', 'draft', 'part', ['B26E9-00']],
    ]);
    // no price unless typed; a typed one — as the line's prices are typed
    expect(r.added[0].unitPriceFils).toBe(0);
    expect(r.added[1].unitPriceFils).toBeGreaterThan(0);
    // no labour line brought: a hypothesis, not a decision
    expect((await db.items.where('orderId').equals(order.id).toArray()).filter((i) => i.kind === 'labor')).toEqual([]);
    expect((await diagPartsOnJobs(d.id)).get('steering lock unit')?.number).toBe((await db.orders.get(order.id))?.number);
    const again = await addDiagParts(order.id, d.id, [lock, { name: 'steering lock unit ', qty: 2, codes: [] }]);
    expect(again.added).toEqual([]);
    expect(again.already).toEqual(['Steering lock unit']);
    // a line of the same name typed by hand — not added again either
    const other = diag({ id: 'sd_other', key: 'sn:1:other' });
    await db.scanDiags.put(other);
    expect((await addDiagParts(order.id, other.id, [{ name: 'BATTERY', qty: 1, codes: [] }])).already).toEqual(['BATTERY']);
    await undoDiagParts(r);
    expect(await db.items.where('orderId').equals(order.id).count()).toBe(0);
    expect((await db.scanLinks.get(d.id))?.orderId).toBe(order.id);
  });

  it('several open jobs — a choice; a locked job — refused', async () => {
    const order = await checkIn(car('51234'));
    const second = await createOrder({ customerId: order.customerId, vehicleId: order.vehicleId, complaint: '', arrivedNow: true });
    const d = diag();
    await db.scanDiags.put(d);
    await settleScanDiags();
    expect((await db.scanLinks.get(d.id))?.choose).toBe(true);
    expect((await diagTargets(d.id)).jobs.map((o) => o.id).sort()).toEqual([order.id, second.id].sort());
    const r = await addDiagParts(second.id, d.id, [lock]);
    expect((await db.scanLinks.get(d.id))?.orderId).toBe(second.id);
    await undoDiagParts(r);
    expect((await db.scanLinks.get(d.id))?.orderId).toBeUndefined();
    await lockOrder(order.id);
    await expect(addDiagParts(order.id, d.id, [lock])).rejects.toThrow();
  });

  it('no open job — one for the car’s own customer, «Отменить» takes it away; a car with no customer — never one made up', async () => {
    const order = await checkIn(car('61234'));
    await db.orders.update(order.id, { stage: 'closed' });
    const d = diag();
    await db.scanDiags.put(d);
    await settleScanDiags();
    const customers = await db.customers.count();
    const t = await diagTargets(d.id);
    expect([t.jobs.length, t.customer?.id]).toEqual([0, order.customerId]);
    const made = await diagJob(d.id, [lock]);
    const job = await db.orders.get(made.orderId);
    expect([job?.customerId, job?.vehicleId, made.added.length]).toEqual([order.customerId, order.vehicleId, 1]);
    expect(await db.customers.count()).toBe(customers);
    expect((await db.scanLinks.get(d.id))?.orderId).toBe(made.orderId);
    await undoDiagJob(made);
    expect(await db.orders.get(made.orderId)).toBeUndefined();
    expect((await db.scanLinks.get(d.id))?.orderId).toBeUndefined();
    // a car with no customer: no job made here
    await db.vehicles.update(order.vehicleId, { customerId: undefined as unknown as string });
    expect((await diagTargets(d.id)).customer).toBeUndefined();
    await expect(diagJob(d.id, [lock])).rejects.toThrow();
    expect(await db.customers.count()).toBe(customers);
  });

  it('«Новый заказ» from the session: linked to it, the parts held for it put on it once', async () => {
    const d = diag({ vin: 'WDB0000000A000002' });
    await db.scanDiags.put(d);
    holdDiagParts(d.id, [lock]);
    const order = await checkIn({ ...car('71234'), vin: 'WDB0000000A000002' });
    const r = await afterJobFromDiag(d.id, order.id);
    expect(r?.added.map((i) => i.titleEn)).toEqual(['STEERING LOCK UNIT']);
    expect((await db.scanLinks.get(d.id))?.orderId).toBe(order.id);
    expect(await afterJobFromDiag(d.id, order.id)).toBeUndefined();
  });
});
