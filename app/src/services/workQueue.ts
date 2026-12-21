import { db, uid } from '../db/db';
import { queueText } from '../domain/waAuto';
import { queuePlaces } from '../domain/workQueue';
import { AppError } from './errors';
import { queueWa } from './waOutbox';
import { waAutoSettings } from './waAuto';

/*
 * The garage's queue of cars to finish (v1.106, the owner's note №107): the places written — only here. A place is the job's own
 * (`Order.queue`, synced as the job is); the board, the cards and the sheet read it by domain/workQueue.ts. Setting it is not a
 * change of the job's work: its moment (`updatedAt`) stays — the board does not reorder by it.
 */

/** What a change of the queue overwrote — «Отменить» puts it back. */
export type QueueUndo = { id: string; queue?: number }[];

/** The queue in this order (ids, first first): their places 1, 2, 3…; every other job that had one — out of it. */
export async function setQueue(ids: string[]): Promise<QueueUndo> {
  return db.transaction('rw', db.orders, async () => {
    const had = await db.orders.filter((o) => o.queue != null).toArray();
    const changes = queuePlaces(ids, had);
    const undo: QueueUndo = [];
    for (const c of changes) {
      const o = had.find((x) => x.id === c.id) ?? (await db.orders.get(c.id));
      if (!o) continue;
      undo.push({ id: c.id, queue: o.queue });
      await db.orders.update(c.id, { queue: c.queue });
    }
    return undo;
  });
}

/** A car to the queue's end (the card's menu): after every place there is now. */
export async function addToQueue(orderId: string): Promise<QueueUndo> {
  return db.transaction('rw', db.orders, async () => {
    const o = await db.orders.get(orderId);
    if (!o || o.queue != null) return [];
    const last = Math.max(0, ...(await db.orders.filter((x) => x.queue != null).toArray()).map((x) => x.queue ?? 0));
    await db.orders.update(orderId, { queue: last + 1 });
    return [{ id: orderId, queue: undefined }];
  });
}

/** A car out of the queue (the card's menu, the sheet's ×): the ones after it move up by themselves (their rank is counted). */
export async function takeFromQueue(orderId: string): Promise<QueueUndo> {
  const o = await db.orders.get(orderId);
  if (!o || o.queue == null) return [];
  await db.orders.update(orderId, { queue: undefined });
  return [{ id: orderId, queue: o.queue }];
}

/** The queue as it was before a change. */
export async function undoQueue(undo: QueueUndo): Promise<void> {
  await db.transaction('rw', db.orders, async () => {
    for (const u of undo) if (await db.orders.get(u.id)) await db.orders.update(u.id, { queue: u.queue });
  });
}

/**
 * The queue to the work group (the mechanics read WhatsApp, not the app): each car in its place — through «Проверить и отправить»,
 * seen before it goes (v0.84.4).
 */
export async function sendQueueToWork(ids: string[]): Promise<void> {
  const s = await waAutoSettings();
  const to = s.work.to;
  if (!to) throw new AppError('wa.err.noGroup');
  const orders = (await db.orders.bulkGet(ids)).filter((o): o is NonNullable<typeof o> => !!o);
  const vehicles = await db.vehicles.bulkGet(orders.map((o) => o.vehicleId));
  const cars = orders.map((o, i) => ({ number: o.number, car: { make: vehicles[i]?.make, model: vehicles[i]?.model, plate: vehicles[i]?.plate } }));
  if (!cars.length) return;
  await queueWa([{ key: `work:queue:${uid().slice(0, 8)}`, chat: to.chat, parts: [{ text: queueText(cars, s.work.lang) }], title: to.name }]);
}
