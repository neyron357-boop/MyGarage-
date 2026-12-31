import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { discountBase, discountGross, discountLines, discountPrice, discountTitles, fitPercent, grossOf, placeDiscount, splitDiscount, type DiscountPart, type DiscountSpec } from '../domain/discount';
import { activeInvoice } from '../domain/invoice';
import { isAwaitingClient } from '../domain/items';
import type { OrderItem } from '../domain/types';
import { AppError } from './errors';
import { withdrawItems } from './estimate';
import { settleGroups } from './groupFlags';
import { logEvent } from './orders';
import { assertUnlocked } from './orderLock';

/**
 * Put a discount on the job's lines (`null` — no discount) before the invoice: its discount lines are
 * replaced (one per VAT rate of the lines). A percentage is kept on the lines, so it follows them while
 * they are drafts (`syncDiscount`). Returns the ids of the draft discount lines.
 *
 * v1.151: a quote waiting for the customer's answer — its discount gives way to the new one (cancelled, never added to), the quote itself
 * stays as it went; changed by hand (not `quiet`), its lines waiting are drafts again, as a line's new price makes it (`repriceLine`): the
 * total he was told no longer holds, and it goes to him as the next version. `billed` — the invoice's: only the lines that go on it.
 * Once the invoice is out, see `discountIssuedInvoice` in `services/money.ts`.
 */
export async function setDiscount(orderId: string, spec: DiscountSpec | null, opts: { quiet?: boolean; billed?: boolean } = {}): Promise<string[]> {
  await assertUnlocked(orderId);
  await settleGroups(orderId);
  let asked = false;
  const made = await db.transaction('rw', [db.items, db.invoices, db.events, db.versions, db.decisions], async () => {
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
    const ids = spec ? await writeDiscount(orderId, free, spec, splitDiscount(base, off)) : [];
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

/** These parts as the job's draft discount lines (`free` — those it has: used again, the rest deleted). Inside a transaction. */
async function writeDiscount(orderId: string, free: OrderItem[], spec: DiscountSpec, parts: DiscountPart[]): Promise<string[]> {
  const { put, add, gone } = placeDiscount(free, parts);
  const patch = (p: DiscountPart) => ({ ...discountTitles(spec), ...discountPrice(p), qty: 1, discountPctBp: 'pctBp' in spec ? spec.pctBp : undefined });
  const ids: string[] = [];
  for (const x of put) {
    await db.items.update(x.id, patch(x.part));
    ids.push(x.id);
  }
  for (const p of add) {
    const id = uid();
    await db.items.add({ id, orderId, kind: 'discount', block: 'A', unit: 'pcs', approvalState: 'draft', done: false, createdAt: nowIso(), ...patch(p) });
    ids.push(id);
  }
  for (const id of gone) await db.items.delete(id);
  return ids;
}

/**
 * A percentage discount that is a draft, counted anew on the lines as they are — inside the transaction of what changed them (v1.154.1;
 * tables: items, versions, decisions, events). One told or agreed beside it (an older version left both) gives way to it.
 */
export async function fitDiscount(orderId: string, { billed }: { billed?: boolean } = {}): Promise<void> {
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const fit = fitPercent(items, discountBase(billed ? billedOnly(items) : items));
  if (!fit) return;
  const others = discountLines(items).filter((i) => i.approvalState !== 'draft');
  for (const i of others) if (i.approvalState === 'approved') await db.items.update(i.id, { approvalState: 'cancelled' });
  const told = others.filter((i) => i.approvalState === 'pending').map((i) => i.id);
  if (told.length) {
    await withdrawItems(told, { cancel: true, quiet: true });
    return fitDiscount(orderId, { billed });
  }
  await writeDiscount(orderId, items.filter((i) => i.kind === 'discount' && i.approvalState === 'draft'), { pctBp: fit.pctBp }, fit.parts);
}

/** A percentage discount follows the lines while it is a draft: lines added, changed or removed. `billed` — as on the invoice (`setDiscount`). */
export async function syncDiscount(orderId: string, { billed }: { billed?: boolean } = {}): Promise<void> {
  // (the lines that count, first: one put back among the lines of a group aside is aside again — not in the discount's base)
  await settleGroups(orderId);
  const [items, invoices] = await Promise.all([db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (activeInvoice(invoices) || !fitPercent(items, discountBase(billed ? billedOnly(items) : items))) return;
  await assertUnlocked(orderId);
  await db.transaction('rw', [db.items, db.versions, db.decisions, db.events], () => fitDiscount(orderId, { billed }));
}
