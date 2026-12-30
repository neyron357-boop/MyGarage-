import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { copyableDraft, copyableLines, lineCopy } from '../domain/jobCopy';
import { jobDay } from '../domain/jobDay';
import type { Order, OrderItem } from '../domain/types';
import { setDiscount } from './discount';
import { AppError } from './errors';
import { syncStage } from './flow';
import { isCharge } from './labourLine';
import { syncLabourNames } from './labourName';
import { assertDayOpen } from './monthLock';
import { deleteJob, logEvent, nextOrderNumber } from './orders';
import { jobMadeHere } from './sync/numbers';

/*
 * A job's copy (v1.17, the owner: «очень не хватает дублирования заказа… один заказ, в котором мы дали одну смету и один инвойс,
 * и для этого же заказа нужно разделить на два инвойса… кнопка, которая создаёт дубликат, и потом перехожу на этот дубликат,
 * убираю или добавляю, что-то меняю, и получается два заказа одного клиента разных»). What a line keeps — domain/jobCopy.ts.
 */

/**
 * A new job of the same customer and car, of the same visit (its day; typed in after the fact — so is the copy), with the lines
 * picked (`itemIds` — of the job's draft too, v1.132; none given — all but the draft's) as drafts in the same order: their names, prices, costs and suppliers; the
 * job's percentage discount on them; its mechanics, driver, mileage and complaint. Nothing of what was sent, agreed, invoiced
 * or paid — the copy goes its own way («Готово» issues its own invoice). The original is not touched.
 */
export async function duplicateJob(orderId: string, itemIds?: string[]): Promise<Order> {
  const from = await db.orders.get(orderId);
  if (!from) throw new AppError('err.notFound');
  const customer = await db.customers.get(from.customerId);
  // Not into a month closed for this customer (v0.69).
  assertDayOpen(customer, jobDay(from));
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const work = copyableLines(from, items);
  const draft = copyableDraft(from, items);
  const lines = itemIds ? [...work, ...draft].filter((i) => itemIds.includes(i.id)) : work;
  // Whose labour charge was left behind: the tabs' the lines were picked from (none picked — the job's).
  const left = [...(!lines.length || lines.some((i) => work.includes(i)) ? work : []), ...(lines.some((i) => draft.includes(i)) ? draft : [])];
  const now = nowIso();
  const copy = await db.transaction('rw', [db.orders, db.items, db.counters, db.events], async () => {
    const order: Order = {
      id: uid(),
      number: await nextOrderNumber(),
      customerId: from.customerId,
      vehicleId: from.vehicleId,
      // A car here — looked at; a booking — still a booking.
      stage: from.arrivedAt ? 'diagnostics' : 'booked',
      outcome: 'in_progress',
      complaint: from.complaint,
      docLanguage: from.docLanguage,
      ...(from.bookedFor ? { bookedFor: from.bookedFor } : {}),
      // the same visit: the day the car came (its invoice — on that day when the job was typed in after the fact)
      ...(from.arrivedAt ? { arrivedAt: from.arrivedAt } : {}),
      ...(from.backdated ? { backdated: true } : {}),
      ...(from.mechanicIds?.length ? { mechanicIds: [...from.mechanicIds] } : {}),
      ...(from.mechanicId ? { mechanicId: from.mechanicId } : {}),
      ...(from.driver ? { driver: { ...from.driver } } : {}),
      ...(from.mileageKm ? { mileageKm: from.mileageKm } : {}),
      ...(from.promisedReadyAt && from.promisedReadyAt > now ? { promisedReadyAt: from.promisedReadyAt } : {}),
      ...(from.boardTab && from.boardTab !== 'here' ? { boardTab: from.boardTab } : {}),
      ...(from.notifyOff ? { notifyOff: true } : {}),
      // its labour charge left on the original (or taken off by hand there) — the app does not add one to the copy
      ...(from.labourOff || (left.some(isCharge) && !lines.some(isCharge)) ? { labourOff: true as const } : {}),
      copyOf: { id: from.id, number: from.number, itemIds: lines.map((i) => i.id) },
      stageChangedAt: now,
      // typed in after the fact: made on its day, as the original (the board and «Был N д назад» read the day it came)
      createdAt: from.backdated ? (from.arrivedAt ?? from.createdAt) : now,
      updatedAt: now,
    };
    await db.orders.add(order);
    const copied: OrderItem[] = lines.map((i, n) => lineCopy(i, { orderId: order.id, id: uid(), at: now, position: n }));
    if (copied.length) await db.items.bulkAdd(copied);
    await logEvent(order.id, 'created', { stage: order.stage, copyOf: from.id });
    await logEvent(from.id, 'copied', { to: order.id, number: order.number, lines: copied.length });
    return order;
  });
  // Its number is this device's guess until the garage's server has the job (v0.84.2).
  jobMadeHere(copy.id);
  // The job's percentage discount on the copy's lines too (an amount off was the original's).
  const pctBp = items.find((i) => i.kind === 'discount' && i.discountPctBp && i.approvalState !== 'cancelled' && i.approvalState !== 'declined')?.discountPctBp;
  if (pctBp && lines.length) await setDiscount(copy.id, { pctBp }, { quiet: true });
  // The labour charge named and priced by the copy's own parts.
  await syncLabourNames(copy.id);
  await syncStage(copy.id);
  return (await db.orders.get(copy.id)) ?? copy;
}

/** «Отменить» right after: the copy goes as it came — nothing was done on it yet. */
export async function undoDuplicate(copyId: string): Promise<void> {
  const copy = await db.orders.get(copyId);
  if (!copy?.copyOf) return;
  await deleteJob(copyId);
}

