import { db } from '../db/db';
import { STAMP } from '../db/syncHooks';
import { untouched as untouchedFollow } from '../domain/followUps';
import { activeInvoice } from '../domain/invoice';
import { detailInName } from '../domain/lineDetail';
import type { JobNote, Order, OrderItem } from '../domain/types';
import type { UndoLeft } from './ai';
import { updateCustomer } from './customers';
import { AppError } from './errors';
import { removeLines, restoreLines, setBoardStatus, syncStage } from './flow';
import { isCharge } from './labourLine';
import { assertJobOpen } from './monthLock';
import { removeNote } from './notes';
import { assertUnlocked } from './orderLock';
import { deleteJob, updateOrder } from './orders';
import { oneAtATime } from './serial';

/*
 * «Отменить» on the AI's cards about jobs made from WhatsApp (v1.110, the calm-decisions audit, D1 and Н1: until then it was
 * `deleteJob(…, { withRecords: true })` — also when the request had gone onto the car's job already open: one tap took the whole
 * old job with its invoices, payments and debts, no way back). Now:
 * — a request added to an open job (`undoMerged`): only what that request put goes, and only while nobody has worked on it;
 * — a job made by the AI (`undoMade`): it goes whole while it is as it was made; money, a document or anybody's work on it since —
 *   nothing is deleted, the sheet «Удалить заказ» (it lists what would go) asks.
 * What was put is remembered with the card, in memory: the card lives a few seconds.
 */

/** A line's fields the app changes by itself — a change of these is nobody's work. Its name and description — `sameWords`. */
const BY_ITSELF = new Set<string>([STAMP, 'position', 'titleEn', 'titleRu', 'detail', 'aiName', 'aiDetail', 'autoDetail', 'autoKind', 'followAi', 'labourAi', 'labourSaid', 'labourTime', 'qtyByName']);
/** A service the parts brought: its count, causes and price are the app's (domain/followUps.ts `untouched` looks at them). */
const FOLLOW = new Set<string>(['qty', 'follow', 'unitPriceFils', 'unitGrossFils', 'histPrice', 'group', 'unconfirmed']);
const PRICE = new Set<string>(['unitPriceFils', 'unitGrossFils', 'labourGuess']);

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const nameOf = (i: OrderItem) => i.titleEn || i.titleRu || '';

/** The line's words as they were put, or as the app itself put them right (a typo; «ORIGINAL» moved into the description). */
function sameWords(was: OrderItem, now: OrderItem): boolean {
  const names = [nameOf(was), ...(now.aiName?.from === nameOf(was) && now.aiName.to ? [now.aiName.to] : [])];
  if (now.autoDetail?.from === 'name') names.push(...names.map((n) => detailInName(n)?.name ?? n));
  return names.includes(nameOf(now)) && (same(was.detail, now.detail) || now.detail === now.autoDetail?.text || (!!now.fromPhoto && now.detail === now.fromPhoto.detail));
}

/** Nobody has worked on the line since it was put: not told, agreed, asked of a supplier, priced, bought, typed on. */
function asPut(was: OrderItem, now: OrderItem, order: Order): boolean {
  if (now.approvalState !== 'draft' || order.asks?.some((a) => a.items.includes(now.id))) return false;
  // A service the parts brought follows them by itself (its count, its causes).
  if (now.follow && !untouchedFollow(now)) return false;
  const charge = isCharge(now);
  if (charge) {
    // The labour charge: named by the parts and priced by the list — while its price is the app's.
    if (now.ownName || now.zeroByHand || (now.unitPriceFils && now.unitPriceFils !== now.labourGuess?.fils)) return false;
  } else if (!sameWords(was, now)) return false;
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (BY_ITSELF.has(k) || (charge && PRICE.has(k)) || (now.follow && FOLLOW.has(k)) || (now.fromPhoto && k === 'fromPhoto')) continue;
    if (!same(was[k as keyof OrderItem], now[k as keyof OrderItem])) return false;
  }
  return !charge || same(was.detail, now.detail);
}

const linesOf = (orderId: string) => db.items.where('orderId').equals(orderId).toArray();
const sameNote = (a: JobNote, b: JobNote) => a.text === b.text && a.title === b.title;

/* ---------- a request added to the car's open job ---------- */

/** What a request put on a job that was open already (services/waRequest.ts). */
export interface MergedPut {
  orderId: string;
  /** The job's lines before it. */
  before: OrderItem[];
  /** The lines of the request, and what they brought by themselves (the labour charge, the services) — as they were put. */
  lines: OrderItem[];
  brought: OrderItem[];
  notes: JobNote[];
  /** Written because it was empty: what it was, what the request wrote. */
  complaint?: { was: string; to: string };
  booking?: { was?: string; to: string; tab?: Order['boardTab'] };
  name?: { customerId: string; was: string; to: string };
  /** The chat and message the job was said to be from, before and after the request. */
  from: { was: Order['fromChat']; to: Order['fromChat'] };
}

/** The job and its lines right after the request: what of them came with it (`added` — the ids of its own lines). */
export async function mergedPut(put: Omit<MergedPut, 'lines' | 'brought'>, added: string[]): Promise<MergedPut> {
  const had = new Set(put.before.map((i) => i.id));
  const fresh = (await linesOf(put.orderId)).filter((i) => !had.has(i.id));
  return { ...put, lines: fresh.filter((i) => added.includes(i.id)), brought: fresh.filter((i) => !added.includes(i.id) && (i.autoLabour || i.follow)) };
}

/** Something to take back: anything but the message's mark and the car's papers. */
export const putAnything = (p: MergedPut): boolean => !!(p.lines.length || p.notes.length || p.complaint || p.booking || p.name);

export function undoMerged(put: MergedPut): Promise<UndoLeft | void> {
  // (one at a time with the requests being put on the jobs)
  return oneAtATime('wa-request', () => takeBackMerged(put));
}

async function takeBackMerged(put: MergedPut): Promise<UndoLeft | void> {
  const id = put.orderId;
  const order = await db.orders.get(id);
  if (!order) return;
  await assertJobOpen(id);
  await assertUnlocked(id);

  // The words, the booking, the name — while they are still the request's.
  for (const n of put.notes) {
    const now = await db.notes.get(n.id);
    if (now && sameNote(n, now)) await removeNote(n.id);
  }
  if (put.complaint && order.complaint === put.complaint.to) await updateOrder(id, { complaint: put.complaint.was });
  if (put.booking && !order.arrivedAt && order.bookedFor === put.booking.to) {
    await updateOrder(id, { bookedFor: put.booking.was });
    if (put.booking.tab === 'request' && !order.boardTab) await setBoardStatus([id], 'request');
  }
  if (put.name) {
    const c = await db.customers.get(put.name.customerId);
    if (c?.name === put.name.to) await updateCustomer(c.id, { name: put.name.was });
  }

  // Made by hand before the request — so again: no autopilot, no customer's prices by the markup out of the suppliers' answers.
  // (The message is not taken twice: its claim on the server, services/claim.ts.)
  if (same(order.fromChat, put.from.to)) await db.orders.update(id, { fromChat: put.from.was });

  const has = async (list: OrderItem[]) => {
    const now = new Map((await linesOf(id)).map((i) => [i.id, i]));
    return list.flatMap((was) => {
      const i = now.get(was.id);
      return i && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' ? [{ was, now: i }] : [];
    });
  };
  // The lines: not on a job closed or invoiced — they are its documents'.
  const invoiced = !!activeInvoice(await db.invoices.where('orderId').equals(id).toArray());
  if (!invoiced && order.stage !== 'closed' && order.stage !== 'cancelled') {
    const own = (await has(put.lines)).filter((x) => asPut(x.was, x.now, order));
    if (own.length) {
      await removeLines(own.map((x) => x.now.id));
      // The app's own line a work of the request took off (it carried the labour) — back, unless taken off by hand since.
      const kept = new Set((await linesOf(id)).map((i) => i.id));
      const gone = put.before.filter((i) => (i.autoLabour || i.follow) && i.approvalState === 'draft' && !kept.has(i.id) && !(isCharge(i) ? order.labourOff : order.followOff?.includes(i.follow!.id)));
      if (gone.length) await restoreLines(gone);
      // What the request brought for the job's own older parts (a labour charge there was none of): nothing new on the job — it goes too.
      const had = new Set([...put.before, ...put.brought].map((i) => i.id));
      const now = await linesOf(id);
      if (!now.some((i) => !had.has(i.id) && !i.autoLabour && !i.follow)) {
        const extra = (await has(put.brought)).filter((x) => asPut(x.was, x.now, order)).map((x) => x.now.id);
        if (extra.length) await removeLines(extra);
      }
      // Not «taken off by hand»: a part added later brings its labour and services again.
      await db.orders.update(id, { labourOff: order.labourOff, followOff: order.followOff });
      await syncStage(id);
    }
  }
  // What stays: its lines somebody works on, with the labour they need; a labour charge priced by hand.
  const lines = await has(put.lines);
  const brought = (await has(put.brought)).filter((x) => lines.length || !asPut(x.was, x.now, order));
  const stayed = lines.length + brought.length;
  return stayed ? { stayed } : undefined;
}

/* ---------- a job made by the AI ---------- */

/** What of a job says a person has worked on it since it was made. */
const WORK: (keyof Order)[] = ['arrivedAt', 'bookedFor', 'complaint', 'customerId', 'vehicleId', 'mechanicId', 'mechanicIds', 'driver', 'hold', 'promisedReadyAt', 'mileageKm', 'asks'];

export interface MadeJob {
  order: Order;
  items: OrderItem[];
  notes: JobNote[];
  media: string[];
  /** The points of the Job card. */
  marks: string;
}

const ownMedia = async (orderId: string): Promise<string[]> => (await db.media.where('ownerId').equals(orderId).toArray()).map((m) => m.id);

/** The Job card's points on the job's acts, with their photos: somebody put them. */
async function marksOf(orderId: string): Promise<string> {
  const acts = (await db.inspections.where('orderId').equals(orderId).primaryKeys()) as string[];
  if (!acts.length) return '';
  const marks = await db.damageMarks.where('inspectionId').anyOf(acts).toArray();
  return marks.map((m) => [m.id, m.type, m.mediaId, m.more?.join(), m.note].join(':')).sort().join('|');
}

/** The job as the AI has just made it. */
export async function madeJob(orderId: string): Promise<MadeJob | undefined> {
  const [order, items, notes, media, marks] = await Promise.all([db.orders.get(orderId), linesOf(orderId), db.notes.where('orderId').equals(orderId).toArray(), ownMedia(orderId), marksOf(orderId)]);
  return order && { order, items, notes, media, marks };
}

/** Somebody's work is on the job: a line, a note, a photo of theirs, the car here, a message sent, money linked to it. */
async function workedOn(made: MadeJob, order: Order): Promise<boolean> {
  if (WORK.some((k) => !same(made.order[k], order[k]))) return true;
  const [items, notes, media, ...others] = await Promise.all([
    linesOf(order.id),
    db.notes.where('orderId').equals(order.id).toArray(),
    ownMedia(order.id),
    ...[db.messages, db.incidents, db.expenses, db.incomes].map((t) => t.where('orderId').equals(order.id).count()),
  ]);
  if ((await marksOf(order.id)) !== made.marks) return true;
  // The owner was asked about its purchase, or confirmed it (v1.111, №128) — kept in the journal, not on the lines.
  if ((await db.events.where('orderId').equals(order.id).toArray()).some((e) => e.type.startsWith('buy_'))) return true;
  if (others.some((n) => n > 0) || media.some((m) => !made.media.includes(m))) return true;
  const was = new Map(made.items.map((i) => [i.id, i]));
  for (const i of items) {
    const w = was.get(i.id);
    if (w ? !asPut(w, i, order) : !(i.autoLabour || i.follow) || !asPut(i, i, order)) return true;
  }
  // (a note the AI wrote out of a chat is nobody's work)
  return notes.some((n) => {
    const w = made.notes.find((x) => x.id === n.id);
    return w ? !sameNote(w, n) : !n.ai;
  });
}

export async function undoMade(made: MadeJob | undefined): Promise<UndoLeft | void> {
  const order = made && (await db.orders.get(made.order.id));
  if (!order) return;
  await assertUnlocked(order.id);
  const ask = { ask: { id: order.id, number: order.number } };
  if (await workedOn(made, order)) return ask;
  try {
    await deleteJob(order.id);
  } catch (e) {
    // It holds records (an invoice, a payment, a quote sent…): nothing deleted.
    if (e instanceof AppError && e.code.startsWith('order.deleteBlock.')) return ask;
    throw e;
  }
}
