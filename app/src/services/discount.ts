import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { discountBase, discountGross, discountLines, discountPrice, discountTitles, grossOf, isOldDiscount, placeDiscount, settledDiscount, splitDiscount, type DiscountPart, type DiscountSpec } from '../domain/discount';
import { activeInvoice } from '../domain/invoice';
import { isAwaitingClient, itemAmounts } from '../domain/items';
import { besideLines } from '../domain/lineGroups';
import { oldDiscount } from '../domain/oldDiscount';
import type { ItemDecision, OrderItem } from '../domain/types';
import { AppError } from './errors';
import { settleVersion, withdrawItems } from './estimate';
import { settleGroups } from './groupFlags';
import { logEvent } from './orders';
import { assertUnlocked } from './orderLock';

/**
 * Put a discount on the job's lines (`null` — no discount) before the invoice: its discount lines are
 * replaced (one per VAT rate of the lines). A percentage is kept on the lines, so it follows them (`fitDiscount`): given by hand it is of
 * all the job's lines, those added after it was told before too. Returns the ids of the draft discount lines.
 *
 * v1.151: a quote waiting for the customer's answer — its discount gives way to the new one (cancelled, never added to), the quote itself
 * stays as it went; changed by hand (not `quiet`), its lines waiting are drafts again, as a line's new price makes it (`repriceLine`): the
 * total he was told no longer holds, and it goes to him as the next version. `billed` — the invoice's: only of the lines that go on it.
 * Once the invoice is out, see `discountIssuedInvoice` in `services/money.ts`.
 */
export async function setDiscount(orderId: string, spec: DiscountSpec | null, opts: { quiet?: boolean; billed?: boolean } = {}): Promise<string[]> {
  await assertUnlocked(orderId);
  await settleGroups(orderId);
  let asked = false;
  const made = await db.transaction('rw', DISCOUNT_TABLES(), async () => {
    const invoices = await db.invoices.where('orderId').equals(orderId).toArray();
    if (activeInvoice(invoices)) throw new AppError('err.invoiceExists');
    const items = await db.items.where('orderId').equals(orderId).toArray();
    const base = discountBase(opts.billed ? billedOnly(items) : items);
    const before = grossOf(base);
    const off = spec ? discountGross(spec, before) : 0;
    if (spec && !(off > 0)) throw new AppError('err.amountRequired');
    if (off > before) throw new AppError('err.discountTooBig');
    const current = discountLines(items);
    // A discount agreed on an invoice that was cancelled since gives way to the new one.
    for (const i of current) if (i.approvalState === 'approved') await db.items.update(i.id, { approvalState: 'cancelled' });
    const waiting = opts.quiet ? [] : base.filter(isAwaitingClient);
    const told = current.filter((i) => i.approvalState === 'pending');
    if (told.length) await withdrawItems(told.map((i) => i.id), { cancel: true, quiet: true });
    if (waiting.length) asked = (await withdrawItems(waiting.map((i) => i.id))) > 0;
    // (read again: lines taken back carry a percentage with them)
    const free = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.kind === 'discount' && i.approvalState === 'draft');
    const pct = spec && 'pctBp' in spec ? spec.pctBp : undefined;
    const ids = spec ? await writeDiscount(orderId, free, spec, splitDiscount(base, off), opts.billed ? base.map((i) => i.id) : undefined) : [];
    if (!spec) for (const d of free) await db.items.delete(d.id);
    if (!opts.quiet) await logEvent(orderId, 'discount', { amount: off, pct });
    return ids;
  });
  // (the job is back on «Цена»: a new quote to send)
  if (asked) await (await import('./flow')).syncStage(orderId);
  return made;
}

/** The lines an invoice made now would have (`quickInvoice`): one still waiting for the customer's answer is not on it. */
export const billedOnly = (items: OrderItem[]): OrderItem[] => items.filter((i) => i.approvalState !== 'pending');

/** What a discount line of this part says. */
const discountPatch = (spec: DiscountSpec, p: DiscountPart) => ({ ...discountTitles(spec), ...discountPrice(p), qty: 1, discountPctBp: 'pctBp' in spec ? spec.pctBp : undefined });

async function addDiscountLine(orderId: string, more: Partial<OrderItem>): Promise<string> {
  const id = uid();
  await db.items.add({ kind: 'discount', block: 'A', unit: 'pcs', qty: 1, unitPriceFils: 0, vatRateBp: 0, approvalState: 'draft', done: false, ...more, id, orderId, createdAt: nowIso() });
  return id;
}

/** These parts as the job's draft discount lines (`free` — those it has: used again, the rest deleted). Inside a transaction. */
async function writeDiscount(orderId: string, free: OrderItem[], spec: DiscountSpec, parts: DiscountPart[], of?: string[]): Promise<string[]> {
  const { put, add, gone } = placeDiscount(free, parts);
  for (const x of put) await db.items.update(x.id, { ...discountPatch(spec, x.part), discountOf: of, introducedInVersionId: undefined });
  const ids = put.map((x) => x.id);
  for (const p of add) ids.push(await addDiscountLine(orderId, { ...discountPatch(spec, p), ...(of ? { discountOf: of } : {}) }));
  for (const id of gone) await db.items.delete(id);
  return ids;
}

/** The tables `fitDiscount` reads and writes: those of any transaction that changes a job's lines. */
export const DISCOUNT_TABLES = () => [db.orders, db.items, db.invoices, db.versions, db.decisions, db.events];

export interface FitDiscount {
  /** The lines just changed (refused, taken back or off, at a new price): a discount told before v1.154.1 is counted anew when it is of one of them. */
  changed?: readonly string[];
  /** What is made of the lines now, for the same one (`oldDiscount`). None — the job is only looked at: it stays as it is. */
  why?: 'quote' | 'answer' | 'invoice';
  /** The customer's answer it goes with, in his words. */
  how?: Pick<ItemDecision, 'via' | 'note' | 'atInvoice' | 'decidedAt'>;
  /** Going on the invoice now: of the lines he agreed to — the rest of a percentage stays with the lines that still wait. */
  billed?: boolean;
  /** Only whether something of it is off: nothing is written. */
  look?: boolean;
}

/**
 * The job's discount put right by its own lines as they are now (domain/discount.ts: one rule) — its sum and where it stands; inside the
 * transaction of what changed them (`DISCOUNT_TABLES`). The same lines — the same discount: nothing is written. Not while an invoice is in
 * force: the discount is the invoice's, whatever he answers on the lines beside it. True — something of it changed.
 */
export async function fitDiscount(orderId: string, { changed, why, how, billed, look }: FitDiscount = {}): Promise<boolean> {
  let items = await db.items.where('orderId').equals(orderId).toArray();
  let off = discountLines(items);
  if (!off.length || activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) return false;
  let kept: string[] | undefined;
  if (isOldDiscount(off)) {
    const [versions, decisions, order] = await Promise.all([db.versions.where('orderId').equals(orderId).toArray(), db.decisions.where('orderId').equals(orderId).toArray(), db.orders.get(orderId)]);
    const old = oldDiscount(items, { order, versions, decisions }, why, changed);
    if (!old) return false;
    const now = old.items.filter((i, k) => i !== items[k]);
    if (look && now.length) return true;
    for (const i of now) await db.items.update(i.id, { approvalState: i.approvalState, ...(i.discountOf ? { discountOf: i.discountOf } : {}) });
    items = old.items;
    off = discountLines(items);
    kept = old.kept;
  }
  const was = off[0].approvalState;
  let of = off.find((i) => i.discountOf)?.discountOf;
  // (an amount is off the whole job: none of the lines it was told with left — it is off the others he was told of, else as given anew)
  if (of && !off[0].discountPctBp && !discountBase(items).some((i) => of!.includes(i.id))) {
    const others = discountBase(items).filter((i) => i.approvalState !== 'draft').map((i) => i.id);
    of = others.length ? others : undefined;
  }
  const mine = kept ?? of;
  // (an amount that waits for his answer is not on an invoice made meanwhile)
  const part = billed && !(was === 'pending' && !off[0].discountPctBp);
  const own = discountBase(items).filter((i) => (!mine || mine.includes(i.id)) && (!part || i.approvalState !== 'pending'));
  // (given for the invoice, `setDiscount` `billed`: of its lines already, told with it)
  const told = !!mine && (was !== 'draft' || off.some((i) => i.introducedInVersionId));
  const { state, parts: sums } = settledDiscount(items, own, told);
  const parts = kept ? undefined : sums;
  const waits = state === 'pending' ? own.find(isAwaitingClient)?.lastVersionId : undefined;
  const at: Partial<OrderItem> =
    state === 'approved'
      ? { approvalState: state, lastVersionId: off[0].lastVersionId ?? own.find((i) => i.lastVersionId)?.lastVersionId }
      : { approvalState: state, lastVersionId: waits, done: false, doneAt: undefined };
  // A rate with nothing left of it stays at nothing: its line comes back — so does its discount, the same line.
  const spec = { pctBp: off[0].discountPctBp ?? 0 };
  const left = [...(parts ?? [])];
  let wrote = false;
  for (const i of off) {
    const k = left.findIndex((p) => p.rateBp === i.vatRateBp);
    const part = k >= 0 ? left.splice(k, 1)[0] : { rateBp: i.vatRateBp, grossFils: 0 };
    const patch: Partial<OrderItem> = { ...at, discountOf: of, ...(parts && itemAmounts(i).gross !== -part.grossFils ? discountPrice(part) : {}) };
    if (!(Object.keys(patch) as (keyof OrderItem)[]).some((f) => JSON.stringify(patch[f]) !== JSON.stringify(i[f]))) continue;
    if (look) return true;
    await db.items.update(i.id, patch);
    wrote = true;
  }
  if (look) return left.length > 0;
  for (const p of left) {
    await addDiscountLine(orderId, { ...discountPatch(spec, p), ...at, ...(of ? { discountOf: of } : {}), introducedInVersionId: off[0].introducedInVersionId });
    wrote = true;
  }
  if (state === 'approved' && was !== 'approved' && (how || was === 'pending')) await agreeDiscount(orderId, at.lastVersionId, how);
  for (const id of new Set(off.map((i) => i.lastVersionId))) if (id && id !== at.lastVersionId) await settleVersion(id);
  if (state === 'approved' && at.lastVersionId) await settleVersion(at.lastVersionId);
  return wrote;
}

/**
 * Said to the customer: from now on the discount is of the lines there are now — the job's, and those of the groups and options beside them
 * (`besideLines`), not one added after. Inside a transaction; with a quote of its own (`versionId`) — told in it.
 */
export async function tellDiscount(orderId: string, versionId?: string): Promise<void> {
  const [order, items] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
  if (!order) return;
  const all = [...discountBase(items).map((i) => i.id), ...besideLines(order, items)];
  for (const i of discountLines(items))
    if (i.approvalState === 'draft' && (versionId || !i.discountOf))
      await db.items.update(i.id, { discountOf: i.discountOf ?? all, ...(versionId ? { lastVersionId: versionId, introducedInVersionId: i.introducedInVersionId ?? versionId } : {}) });
}

/** The answer on its lines is the answer on the discount: written as his, with their quote — in the words of this one, else of the last on it. */
async function agreeDiscount(orderId: string, versionId: string | undefined, how: FitDiscount['how']): Promise<void> {
  if (!versionId) return;
  const yes = how ?? (await db.decisions.where('versionId').equals(versionId).toArray()).filter((d) => d.decision === 'approve').sort((a, b) => a.decidedAt.localeCompare(b.decidedAt)).at(-1);
  for (const i of discountLines(await db.items.where('orderId').equals(orderId).toArray()))
    if (itemAmounts(i).gross) await db.decisions.add({ id: uid(), versionId, itemId: i.id, orderId, decision: 'approve', via: yes?.via ?? 'in_person', decidedAt: how?.decidedAt ?? nowIso(), note: yes?.note, ...(how?.atInvoice ? { atInvoice: true as const } : {}) });
}

/**
 * A change of a job's lines — added, taken off or back, at another price, quantity or discount of their own, another group's — and the job's
 * discount put right by them, in one transaction: every write of `db.items` that changes what the lines come to goes through this (or calls
 * `fitDiscount` in its own). Never left to a screen: written by the job's page, «Клиенту · 1,995.00» stood where 1,890.00 went (v1.154.1).
 */
export function changeLines<T>(orderId: string, change: () => Promise<T>): Promise<T> {
  return db.transaction('rw', DISCOUNT_TABLES(), async () => {
    const done = await change();
    // (the lines that count, first: one put back among the lines of a group aside is aside again — not in the discount's base)
    await settleGroups(orderId);
    await fitDiscount(orderId);
    return done;
  });
}

/**
 * The discount put right by itself (`fitDiscount`, in a transaction of its own — written only when it is off): before a quote or an invoice,
 * and on a job whose lines came changed from elsewhere (another device, an older version).
 */
export async function syncDiscount(orderId: string, how: FitDiscount = {}): Promise<boolean> {
  await settleGroups(orderId);
  if (!(await fitDiscount(orderId, { ...how, look: true }))) return false;
  await assertUnlocked(orderId);
  return db.transaction('rw', DISCOUNT_TABLES(), () => fitDiscount(orderId, how));
}
