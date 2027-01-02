import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { canMarkDone } from '../domain/items';
import { mayGoBack, nextWorkStep, workShut } from '../domain/mechanicWork';
import type { Order, Stage } from '../domain/types';
import { AppError } from './errors';

/*
 * What a mechanic's device writes (features/mechanic) — the few fields the server takes from him (server/src/cloud/mechanic.mjs) and no
 * other: what it does not take would come back to him undone. Notes and photos — services/notes.ts, services/media.ts.
 */
const event = (orderId: string, type: string, payload: Record<string, unknown>, at: string) => db.events.add({ id: uid(), orderId, at, type, payload } as never);

async function open(orderId: string): Promise<Order> {
  const o = await db.orders.get(orderId);
  if (!o) throw new AppError('err.notFound');
  if (workShut(o)) throw new AppError('stageErr.notAllowed');
  return o;
}

/** To the next step, or back into work (`back`); undone — `undo`. */
export async function moveWork(orderId: string, back = false): Promise<{ to: Stage; undo: () => Promise<void> }> {
  return db.transaction('rw', db.orders, db.items, db.events, async () => {
    const was = await open(orderId);
    const step: ReturnType<typeof nextWorkStep> = back ? (mayGoBack(was) ? { to: 'in_progress' } : undefined) : nextWorkStep(was, await db.items.where('orderId').equals(orderId).toArray());
    if (!step) throw new AppError('stageErr.notAllowed');
    if (step.waits) throw new AppError(step.waits);
    const at = nowIso();
    await db.orders.update(orderId, { stage: step.to, stageChangedAt: at, updatedAt: at, ...(step.to === 'ready' ? { readyAt: at, qcDoneAt: was.qcDoneAt ?? at } : back ? { readyAt: undefined, qcDoneAt: undefined } : {}) });
    await event(orderId, 'stage', { from: was.stage, to: step.to, backward: back }, at);
    const undo = () =>
      db.transaction('rw', db.orders, db.events, async () => {
        const now = await db.orders.get(orderId);
        // (moved on by somebody meanwhile: left)
        if (now?.stage !== step.to) return;
        const again = nowIso();
        await db.orders.update(orderId, { stage: was.stage, stageChangedAt: again, updatedAt: again, ...(back || step.to === 'ready' ? { readyAt: was.readyAt, qcDoneAt: was.qcDoneAt } : {}) });
        await event(orderId, 'stage', { from: step.to, to: was.stage, backward: !back }, again);
      });
    return { to: step.to, undo };
  });
}

export async function markWork(itemId: string, done: boolean): Promise<void> {
  await db.transaction('rw', db.orders, db.items, db.events, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new AppError('err.notFound');
    await open(item.orderId);
    if (done && !canMarkDone(item)) throw new AppError('err.notApproved');
    const at = nowIso();
    await db.items.update(itemId, { done, doneAt: done ? at : undefined });
    await event(item.orderId, done ? 'done' : 'undone', { itemId, title: item.titleRu || item.titleEn }, at);
  });
}
