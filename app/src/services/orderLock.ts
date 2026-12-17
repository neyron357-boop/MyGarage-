import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { orderLocked } from '../domain/orderLock';
import { AppError } from './errors';

/*
 * The job's lock (v1.93, domain/orderLock.ts): set and taken off by the manager's tap only — locking at once, unlocking after a
 * question (a deliberate act). Both said in the job's «История». The services that change a job's lines by the manager's hand ask
 * `assertUnlocked` first.
 */

export async function lockOrder(orderId: string): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order || orderLocked(order)) return;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { locked: { at: nowIso() } });
    await db.events.add({ id: uid(), orderId, at: nowIso(), type: 'locked' });
  });
}

export async function unlockOrder(orderId: string): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order || !orderLocked(order)) return;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { locked: undefined });
    await db.events.add({ id: uid(), orderId, at: nowIso(), type: 'unlocked' });
  });
}

/** A change by hand to a locked job — refused, said so. */
export async function assertUnlocked(orderId: string): Promise<void> {
  if (orderLocked(await db.orders.get(orderId))) throw new AppError('lock.on');
}
