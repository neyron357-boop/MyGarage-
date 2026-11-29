import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { ensureSeed } from './seed';
import { loadOrderBundle, loadOrderBundles } from './orders';

/*
 * v1.13: the board reads its open jobs a table at a time (`loadOrderBundles`) — each job must come exactly as its own
 * read (`loadOrderBundle`) gives it: the same records, in the same order (ties of the sorting field too), the same act
 * picked, the same photos (the job's, its lines', its versions', its acts', its debts'), its mechanic.
 */
const T = (h: number) => new Date(Date.UTC(2026, 10, 20, 8 + h)).toISOString();

async function job(k: number, mechanicId?: string) {
  const customerId = uid();
  const vehicleId = uid();
  const id = uid();
  await db.customers.add({ id: customerId, name: `C${k}`, phone: '', createdAt: T(0) } as never);
  await db.vehicles.add({ id: vehicleId, customerId, plate: { emirate: 'DXB', code: 'A', number: String(10000 + k) }, plateSearch: `A${10000 + k}`, make: 'Toyota', model: 'Camry', createdAt: T(0) } as never);
  await db.orders.add({ id, number: 400 + k, customerId, vehicleId, stage: 'in_progress', createdAt: T(k), updatedAt: T(k), mechanicId } as never);
  // ties on the sorting fields on purpose: the order they come in must be the job's own read's
  const items = [0, 1, 2].map((n) => ({ id: uid(), orderId: id, kind: 'part', block: 'A', titleEn: `PART ${n}`, qty: 1, unitPriceFils: 1000 * (n + 1), vatRateBp: 500, approvalState: 'draft', createdAt: n === 2 ? T(1) : T(0), position: 2 - n }));
  await db.items.bulkAdd(items as never);
  await db.versions.bulkAdd([2, 1].map((n) => ({ id: uid(), orderId: id, number: n, createdAt: T(n), items: [] })) as never);
  await db.decisions.bulkAdd([0, 1].map(() => ({ id: uid(), orderId: id, itemId: items[0].id, versionId: 'x', decision: 'approved', decidedAt: T(3) })) as never);
  const acts = [
    { id: uid(), orderId: id, kind: 'intake', locked: false, createdAt: T(1) },
    { id: uid(), orderId: id, kind: 'intake', locked: true, createdAt: T(2) },
    { id: uid(), orderId: id, kind: 'handover', locked: false, createdAt: T(5) },
  ];
  await db.inspections.bulkAdd(acts as never);
  await db.damageMarks.bulkAdd([{ id: uid(), inspectionId: acts[1].id, side: 'left', x: 0.2, y: 0.3, type: 'scratch' }, { id: uid(), inspectionId: acts[0].id, side: 'front', x: 0.5, y: 0.5, type: 'dent' }] as never);
  await db.payments.bulkAdd([T(6), T(4), T(4)].map((at) => ({ id: uid(), orderId: id, amountFils: 500, method: 'cash', receivedAt: at })) as never);
  await db.invoices.add({ id: uid(), orderId: id, number: `INV-${k}`, issuedAt: T(5), totalFils: 6300 } as never);
  const debt = { id: uid(), orderId: id, status: 'open', amountFils: 100, createdAt: T(6) };
  await db.debts.add(debt as never);
  await db.events.bulkAdd([T(2), T(1), T(1), T(3)].map((at, n) => ({ id: uid(), orderId: id, at, type: `e${n}` })) as never);
  await db.messages.bulkAdd([T(2), T(2)].map((at) => ({ id: uid(), orderId: id, customerId, createdAt: at, channel: 'whatsapp', template: 'x', language: 'en', text: 'x' })) as never);
  await db.notes.bulkAdd([T(4), T(3), T(4)].map((at) => ({ id: uid(), orderId: id, createdAt: at, text: 'n' })) as never);
  await db.incidents.add({ id: uid(), orderId: id, at: T(2) } as never);
  await db.claims.add({ id: uid(), orderId: id, vehicleId, createdAt: T(2) } as never);
  // photos of the job (two), of a line, of an act, of the debt
  const owners = [id, items[1].id, acts[1].id, debt.id, id];
  await db.media.bulkAdd(owners.map((ownerId, n) => ({ id: uid(), ownerId, slot: 'photo', createdAt: n === 4 ? T(1) : T(2), type: 'image/jpeg' })) as never);
  return id;
}

describe('v1.13: the board’s jobs read a table at a time', () => {
  beforeEach(async () => {
    setDb(new GarageDB(`bundles-${uid()}`));
    await ensureSeed('en');
  });

  it('gives every job exactly as its own read does', async () => {
    const mech = (await db.employees.toArray())[0];
    const ids = [await job(1, mech.id), await job(2), await job(3, 'gone')];
    // a job of nobody (its customer gone) — none, as its own read
    const lost = uid();
    await db.orders.add({ id: lost, number: 999, customerId: 'nobody', vehicleId: 'nothing', stage: 'diagnostics', createdAt: T(0) } as never);
    const orders = (await db.orders.bulkGet([...ids, lost])).filter((o) => !!o);
    const many = await loadOrderBundles(orders as never);
    const one = await Promise.all([...ids, lost].map((i) => loadOrderBundle(i)));
    expect(many).toEqual(one);
    expect(many[0]!.mechanic?.id).toBe(mech.id);
    expect(many[0]!.media).toHaveLength(5);
    expect(many[0]!.marks).toHaveLength(2);
    expect(many[0]!.intake?.locked).toBe(true);
    expect(many[3]).toBeUndefined();
    expect(await loadOrderBundles([])).toEqual([]);
  });
});
