import { db, uid } from '../db/db';
import { dubaiDate, nowIso } from '../domain/dates';
import { doneByOf, handOverPatch, type DoneBy } from '../domain/doneBy';
import { itemCostPaid } from '../domain/items';
import { lineChangeOf } from '../domain/jobHistory';
import { normalizePhone } from '../domain/phone';
import type { OrderItem, Outsource, PayMethod, ProcurementStatus, Supplier, SupplierReturn } from '../domain/types';
import { readFirstSheet } from '../domain/moneySheet';
import { parseCsv, sameSupplier, suppliersFromRows, type SupplierRow } from '../domain/supplierSheet';
import { AppError } from './errors';
import { addMedia, deleteMedia } from './media';
import { addExpense } from './money';
import { logEvent } from './orders';
import { importSupplierBook } from './supplierBook';
import { stillGuessed } from './supplierTidy';

/** Off the lists (v0.99, audit Ч20) — or back on them; its record, its lines and its money stay as they are. */
export async function archiveSupplier(id: string, off: boolean): Promise<void> {
  await db.suppliers.update(id, { archivedAt: off ? nowIso() : undefined });
}

export async function saveSupplier(given: Partial<Supplier> & { name: string }): Promise<Supplier> {
  if (!given.name.trim()) throw new AppError('err.nameRequired');
  // The number as the app keeps numbers (E.164): typed «050 123 4567», its WhatsApp opens (v0.24).
  const input = 'phone' in given ? { ...given, phone: given.phone?.trim() ? normalizePhone(given.phone) ?? given.phone.trim() : undefined } : given;
  if (input.id) {
    // A field guessed from the name (v0.60) and now set by hand is no longer a guess.
    const was = await db.suppliers.get(input.id);
    const left = was ? stillGuessed(was, input) : undefined;
    await db.suppliers.update(input.id, left ? { ...input, guessed: left.length ? left : undefined } : input);
    return (await db.suppliers.get(input.id))!;
  }
  const s: Supplier = { ...input, name: input.name.trim(), id: uid(), createdAt: nowIso() };
  await db.suppliers.add(s);
  return s;
}

/**
 * A supplier list of one's own (Excel or CSV, any columns): new ones are added, those already here
 * (same phone, or same name) are left as they are.
 */
export async function importSuppliers(file: Blob): Promise<{ added: number; skipped: number; updated?: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  // The garage's own supplier base workbook (UAE_Contacts.xlsx): brought up to it, kept for the next export.
  if (zip) {
    const book = await importSupplierBook(bytes, (file as File).name || undefined);
    if (book) return { added: book.added, updated: book.updated, skipped: book.same };
  }
  let rows: string[][];
  try {
    rows = zip ? await readFirstSheet(bytes) : parseCsv(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError('err.notSupplierList');
  }
  const found = suppliersFromRows(rows);
  if (!found.length) throw new AppError('err.notSupplierList');
  const have = await db.suppliers.toArray();
  let added = 0;
  const now = nowIso();
  const fresh: Supplier[] = [];
  for (const s of found) {
    if ([...have, ...fresh].some((h) => sameSupplier(h, s))) continue;
    const clean = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '')) as SupplierRow;
    fresh.push({ ...clean, id: uid(), createdAt: now });
    added++;
  }
  if (fresh.length) await db.suppliers.bulkAdd(fresh);
  return { added, skipped: found.length - added };
}

/** A supplier's business card, front and back. */
export async function setSupplierCard(supplierId: string, keep: string[], files: Blob[]): Promise<void> {
  const s = await db.suppliers.get(supplierId);
  if (!s) throw new AppError('err.notFound');
  const added: string[] = [];
  for (const file of files) added.push((await addMedia({ ownerType: 'supplier', ownerId: supplierId, slot: 'card', file })).id);
  const before = s.cardMediaIds ?? [];
  const next = [...keep.filter((id) => before.includes(id)), ...added];
  await db.suppliers.update(supplierId, { cardMediaIds: next.length ? next : undefined });
  for (const id of before.filter((x) => !next.includes(x))) await deleteMedia(id).catch(() => undefined);
}

export interface ProcurementUpdate {
  status: ProcurementStatus;
  supplierId?: string;
  costPriceFils?: number;
  purchaseVatFils?: number;
  expectedAt?: string;
  /** v1.113: ordered a second time — from now, by this shop's words. */
  again?: boolean;
  receipt?: Blob;
  paidCash?: boolean;
}

export async function setProcurement(itemId: string, u: ProcurementUpdate): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item || item.kind !== 'part') throw new AppError('err.notFound');
  const now = nowIso();
  const patch: Partial<OrderItem> = { procurementStatus: u.status };
  if (u.supplierId !== undefined) patch.supplierId = u.supplierId || undefined;
  if (u.costPriceFils !== undefined) patch.costPriceFils = u.costPriceFils;
  if (u.purchaseVatFils !== undefined) patch.purchaseVatFils = u.purchaseVatFils;
  if (u.expectedAt !== undefined) patch.expectedAt = u.expectedAt || undefined;
  if (u.status === 'ordered' && (!item.orderedAt || u.again)) patch.orderedAt = now;
  // v1.113: ordered from another shop than the one that answered — its days of return and its time are not this one's
  const told = item.shopSaid;
  if ((u.status === 'ordered' || u.status === 'needed') && u.supplierId && item.supplierId && item.supplierId !== u.supplierId && item.purchaseVatFils === 0 && u.purchaseVatFils === undefined) patch.purchaseVatFils = undefined;
  if (u.status === 'ordered' && told && (u.again || (told.by && u.supplierId && told.by !== u.supplierId))) {
    if (told.back && !told.back.hand) Object.assign(patch, { returnBy: undefined, noReturn: undefined });
    if (told.when && u.expectedAt === undefined) patch.expectedAt = undefined;
    patch.shopSaid = u.again && told.back?.hand ? { by: told.by, back: told.back } : undefined;
  }
  // (the time of the first order, that never came)
  if (u.status === 'ordered' && u.again && u.expectedAt === undefined) patch.expectedAt = undefined;
  if (u.status === 'received') patch.receivedAt = now;
  if (u.receipt) {
    const m = await addMedia({ ownerType: 'item', ownerId: itemId, slot: 'receipt', file: u.receipt });
    patch.receiptMediaId = m.id;
  }
  await db.transaction('rw', db.items, db.cashMovements, db.events, async () => {
    await db.items.update(itemId, patch);
    if (u.status === 'received' && u.paidCash) {
      const cost = itemCostPaid({ ...item, costPriceFils: u.costPriceFils ?? item.costPriceFils, purchaseVatFils: u.purchaseVatFils ?? item.purchaseVatFils });
      if (cost > 0) {
        await db.cashMovements.add({
          id: uid(),
          at: now,
          direction: 'out',
          amountFils: cost,
          reason: 'parts_purchase',
          orderId: item.orderId,
          note: item.titleRu || item.titleEn,
        });
      }
    }
    await logEvent(item.orderId, 'procurement', { itemId, status: u.status });
  });
}

/** The seller's return terms, said when the part is bought: until which day it can go back, or no returns. */
export async function setReturnTerms(itemId: string, terms: { returnBy?: string; noReturn?: boolean }): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  await db.transaction('rw', db.items, db.events, async () => {
    // (v1.113: by hand — the shop's later words do not move it)
    await db.items.update(itemId, { returnBy: terms.returnBy || undefined, noReturn: terms.noReturn || undefined, shopSaid: { ...item.shopSaid, by: item.supplierId, back: { at: nowIso(), hand: true } } });
    await logEvent(item.orderId, 'return_terms', { itemId, returnBy: terms.returnBy, noReturn: !!terms.noReturn });
  });
}

/** Several ordered, some came: how many are here. All of them — the part is here. */
export async function setReceivedQty(itemId: string, n: number): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item || item.kind !== 'part') throw new AppError('err.notFound');
  const qty = Math.max(0, Math.min(n, item.qty));
  if (qty >= item.qty) {
    await db.items.update(itemId, { receivedQty: undefined });
    await setProcurement(itemId, { status: 'received' });
    return;
  }
  await db.items.update(itemId, { receivedQty: qty || undefined });
  if (item.procurementStatus === 'received' || !item.procurementStatus || item.procurementStatus === 'needed') await setProcurement(itemId, { status: 'ordered' });
}

/** Proof of what the seller agreed to (a photo of the receipt, a screenshot of the chat). */
export async function addDealProof(itemId: string, files: Blob[]): Promise<void> {
  for (const file of files) await addMedia({ ownerType: 'item', ownerId: itemId, slot: 'deal', file });
}

/**
 * Work done outside (a paint shop, machining, alignment, a mobile electrician): who has it, when it is
 * due back, where it stands. The price agreed with them is the line's cost — v1.154.1: it goes with them (`handOverPatch`): taken back
 * by the garage or given to another, the line is not at the old contractor's price. Paid already — it is not taken back.
 * Returns what the line was, for «Отменить» (`putDoneBy`).
 */
export async function setOutsource(itemId: string, o: Outsource | undefined): Promise<DoneBy> {
  const now = nowIso();
  return db.transaction('rw', db.items, db.events, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new AppError('err.notFound');
    const was = doneByOf(item);
    if (item.outsource?.expenseId && !o) return was;
    const next: Outsource | undefined = o && {
      ...o,
      sentAt: o.state !== 'todo' ? o.sentAt ?? item.outsource?.sentAt ?? now : undefined,
      backAt: o.state === 'back' ? o.backAt ?? item.outsource?.backAt ?? now : undefined,
    };
    await writeDoneBy(item, handOverPatch(item, next));
    return was;
  });
}

/** «Отменить» of `setOutsource`: who does it and the money, as they were. Paid meanwhile — it stays with the one paid. */
export async function putDoneBy(itemId: string, was: DoneBy): Promise<void> {
  await db.transaction('rw', db.items, db.events, async () => {
    const item = await db.items.get(itemId);
    if (!item || (item.outsource?.expenseId && item.outsource.expenseId !== was.outsource?.expenseId)) return;
    await writeDoneBy(item, was);
  });
}

/** Who does the line, written with what the journal says of it (inside a transaction of `items` and `events`). */
async function writeDoneBy(item: OrderItem, patch: Partial<DoneBy>): Promise<void> {
  await db.items.update(item.id, patch);
  if (patch.outsource?.state !== item.outsource?.state) await logEvent(item.orderId, 'outsource', { itemId: item.id, state: patch.outsource?.state ?? 'none', supplierId: patch.outsource?.supplierId });
  const change = lineChangeOf(item, { ...item, ...patch });
  if (change) await logEvent(item.orderId, 'line_changed', { ...change });
}

/** Pay the contractor for the work done outside: an expense of the job in the money book. */
export async function payOutsource(itemId: string, method: PayMethod): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item?.outsource) throw new AppError('err.notFound');
  if (item.outsource.expenseId) return;
  // What they charge and their VAT on it (v1.87: typed without VAT, as a part's cost; «без VAT» on the line — none).
  const qty = item.qty || 1;
  const amount = itemCostPaid({ ...item, qty });
  if (!(amount > 0)) throw new AppError('err.amountRequired');
  const vatFils = amount - Math.round((item.costPriceFils ?? 0) * qty);
  const cat = await subcontractCategory();
  const who = item.outsource.supplierId ? (await db.suppliers.get(item.outsource.supplierId))?.name : undefined;
  const e = await addExpense({ date: dubaiDate(), categoryId: cat, amountFils: amount, vatFils, vendor: who, method, orderId: item.orderId, note: item.titleEn || item.titleRu });
  await db.items.update(itemId, { outsource: { ...item.outsource, expenseId: e.id } });
}

/** The money book's category for contractors (added on installs from before it existed). */
export async function subcontractCategory(): Promise<string> {
  const had = await db.expenseCategories.where('code').equals('subcontract').first();
  if (had) return had.id;
  const id = uid();
  await db.expenseCategories.add({ id, code: 'subcontract', nameRu: 'Подрядчики', nameEn: 'Subcontractors', monthlyLimitFils: 0, active: true });
  return id;
}

export async function createReturn(itemId: string, input: Pick<SupplierReturn, 'reason' | 'expectedRefundFils' | 'refundType'>): Promise<SupplierReturn> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  const r: SupplierReturn = { ...input, id: uid(), itemId, orderId: item.orderId, supplierId: item.supplierId, status: 'open', createdAt: nowIso() };
  await db.transaction('rw', db.supplierReturns, db.items, db.events, async () => {
    await db.supplierReturns.add(r);
    await db.items.update(itemId, { procurementStatus: 'returned' });
    await logEvent(item.orderId, 'supplier_return', { itemId, reason: input.reason });
  });
  return r;
}

export async function closeReturn(id: string, cashRefund: boolean): Promise<void> {
  const r = await db.supplierReturns.get(id);
  if (!r || r.status === 'closed') return;
  const now = nowIso();
  await db.transaction('rw', db.supplierReturns, db.cashMovements, async () => {
    await db.supplierReturns.update(id, { status: 'closed', closedAt: now });
    if (cashRefund && r.refundType === 'money' && r.expectedRefundFils > 0) {
      await db.cashMovements.add({ id: uid(), at: now, direction: 'in', amountFils: r.expectedRefundFils, reason: 'supplier_refund', orderId: r.orderId });
    }
  });
}

/** Money a supplier gave back for this job's parts, into the cash (v1.116: taken off what the car cost, on the job as in the report). */
export async function supplierRefunds(orderId: string): Promise<number> {
  const back = await db.supplierReturns.where('orderId').equals(orderId).toArray();
  if (!back.some((r) => r.status === 'closed' && r.refundType === 'money')) return 0;
  const moved = await db.cashMovements.filter((m) => m.orderId === orderId && m.reason === 'supplier_refund').toArray();
  return moved.reduce((s, m) => s + (m.direction === 'in' ? m.amountFils : -m.amountFils), 0);
}

/**
 * Several parts at once (v0.29 — picked on the job): one supplier for all of them, and/or where they stand (to find,
 * ordered, here). Lines that are no part, or the customer's own, are left as they are. Returns how many took it.
 */
export async function setPartsBatch(ids: string[], u: { supplierId?: string; status?: ProcurementStatus }): Promise<number> {
  let n = 0;
  for (const id of ids) {
    const item = await db.items.get(id);
    if (!item || item.kind !== 'part' || item.customerSupplied) continue;
    if (u.supplierId !== undefined && u.supplierId !== item.supplierId) await db.items.update(id, { supplierId: u.supplierId || undefined });
    if (u.status && u.status !== item.procurementStatus) await setProcurement(id, { status: u.status });
    n++;
  }
  return n;
}
