import { db } from '../db/db';
import { STAMP } from '../db/syncHooks';
import { nowIso } from '../domain/dates';
import { activeInvoice } from '../domain/invoice';
import type { EstimateVersion, Order, OrderItem } from '../domain/types';
import { DISCOUNT_TABLES, fitDiscount } from './discount';
import { AppError } from './errors';
import { syncStage } from './flow';
import { settleGroups } from './groupFlags';
import { logEvent } from './orders';

/*
 * «Отменить» by what was there (v1.110, Н5 — a recorded answer; v1.154.1 — every change of a line, a draft off or moved too): the job, its
 * lines and its quotes as they were before the tap and as it left them. Undone — each field the tap changed and nobody has changed since
 * goes back as it was: the line waits for him again or is agreed again, its discount with the same sum and state, the labour charge named as
 * it was. Nothing is counted anew, and only what the tap did is taken back.
 */

export interface JobShot {
  order: Order;
  items: OrderItem[];
  versions: EstimateVersion[];
  /** The customer's answers recorded (their ids). */
  said: string[];
}
/** `at` — when it was done. */
export interface JobUndo {
  orderId: string;
  at: string;
  was: JobShot;
  now: JobShot;
}

export async function shot(orderId: string): Promise<JobShot> {
  const [order, items, versions, said] = await Promise.all([
    db.orders.get(orderId),
    db.items.where('orderId').equals(orderId).toArray(),
    db.versions.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).primaryKeys(),
  ]);
  if (!order) throw new AppError('err.notFound');
  return { order, items, versions, said };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Not of the change: the step is put back apart, the message seen — `unseeAnswer`, the rest is the record's own. */
const NOT_ITS = new Set<string>([STAMP, 'updatedAt', 'answerSeen', 'stage', 'stageChangedAt']);
/** The fields the change made that are still as it left them, as they were before it. */
function backTo<T extends object>(was: T, left: T, now: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of new Set([...Object.keys(was), ...Object.keys(left)]) as Set<keyof T & string>) if (!NOT_ITS.has(k) && !same(was[k], left[k]) && same(now[k], left[k])) out[k] = was[k];
  return out;
}

/** The answers this change recorded: a record is never changed — the journal says which are taken back (`undoneAnswers`, domain/wholeQuote.ts). */
export const saidBy = (j: JobUndo): string[] => j.now.said.filter((id) => !j.was.said.includes(id));

/** An invoice out meanwhile — nothing is taken back: the lines are the invoice's. */
export async function assertNoInvoice(orderId: string): Promise<void> {
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
}

/** The change taken back, in one write; `log` — what the journal says of it, inside the same write. False — the job is gone. */
export async function putBack(j: JobUndo, log?: () => Promise<unknown>): Promise<boolean> {
  await assertNoInvoice(j.orderId);
  const done = await db.transaction('rw', DISCOUNT_TABLES(), async () => {
    const order = await db.orders.get(j.orderId);
    if (!order) return false;
    const items = new Map((await db.items.where('orderId').equals(j.orderId).toArray()).map((i) => [i.id, i]));
    const left = new Map(j.now.items.map((i) => [i.id, i]));
    const had = new Set(j.was.items.map((i) => i.id));
    for (const i of j.was.items) {
      const l = left.get(i.id);
      const now = items.get(i.id);
      // A line the change itself took off the job is back; one taken off since stays off.
      if (!l) {
        if (!now) await db.items.add(i);
        continue;
      }
      // (brought back from the job's bin since: it stands there as a new line already)
      if (!now || (now.restoredAt && !l.restoredAt)) continue;
      const back = backTo(i, l, now);
      // (agreed by this answer and marked done since: not agreed — not done)
      if ('approvalState' in back && i.approvalState !== 'approved' && now.done) Object.assign(back, { done: i.done, doneAt: i.doneAt });
      if (Object.keys(back).length) await db.items.update(i.id, back);
    }
    // A line the change brought (a labour charge of the group chosen) goes, while it is as it came.
    for (const l of j.now.items) if (!had.has(l.id) && items.has(l.id) && !Object.keys(l).some((k) => k !== STAMP && !same(l[k as keyof OrderItem], items.get(l.id)![k as keyof OrderItem]))) await db.items.delete(l.id);
    const were = new Map(j.was.versions.map((v) => [v.id, v]));
    for (const v of j.now.versions) {
      const old = were.get(v.id);
      // The version written for it (a chosen group's lines, a new price) no longer says anything; the quotes sent wait again.
      if (!old) await db.versions.update(v.id, { status: 'withdrawn' });
      else if (old.status !== v.status) await db.versions.update(v.id, { status: old.status, answeredAt: old.answeredAt });
    }
    // (the lines were changed since too: the discount is of what they are now)
    await fitDiscount(j.orderId);
    const back = backTo(j.was.order, j.now.order, order);
    // The step it moved to, while nothing moved it since.
    const step = order.stage === j.now.order.stage && order.stage !== j.was.order.stage ? { stage: j.was.order.stage, stageChangedAt: j.was.order.stageChangedAt } : {};
    await db.orders.update(j.orderId, { ...back, ...step, updatedAt: nowIso() });
    // (another group chosen since: a line back aside, or the job's, by it)
    await settleGroups(j.orderId);
    await log?.();
    return true;
  });
  if (done) await syncStage(j.orderId);
  return done;
}

/** A change of the job's lines with what its «Отменить» needs: `done` — what it returned, `undo` — the job as it was before it. */
export async function withUndo<T>(orderId: string, change: () => Promise<T>): Promise<{ done: T; undo: () => Promise<void> }> {
  const at = nowIso();
  const was = await shot(orderId);
  const done = await change();
  const now = await shot(orderId);
  const u: JobUndo = { orderId, at, was, now };
  const decisions = saidBy(u);
  return {
    done,
    undo: async () => {
      if (!(await putBack(u, decisions.length ? () => logEvent(orderId, 'answer_undone', { since: at, decisions }) : undefined))) return;
      // («Agreed — to do» prepared for the mechanics and not sent yet goes too)
      if (decisions.length) await import('./waAuto').then((m) => m.agreementUndone(orderId));
    },
  };
}
