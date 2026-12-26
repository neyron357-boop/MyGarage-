import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { APART_SINCE, owedIndex, sellerOwed } from '../domain/debts';
import { knowsPaper, paperMarks } from '../domain/receipt';
import { sellerKey } from '../domain/suppliers';
import type { Expense, Supplier } from '../domain/types';
import { AppError } from './errors';
import { notFromVoucher } from './lenders';

/*
 * The seller of an expense put right by hand (v1.26.1, the owner's note, ZIP 02/12 #32: «иногда ИИ неправильно узнаёт
 * поставщика, нужно возможность, чтобы я мог менять потом вручную»). The expense's sheet picks a supplier of the base
 * (or a new one): the expense is his from then on — `supplierId` and his name as the seller, as a receipt writes it.
 *
 * A supplier the receipt added a moment before the expense (`addedWith`) was the paper's reading, and it was wrong:
 * the paper's marks it got (its TRN, its e-mail — `paperMarks`) go to the right one, when he has none of his own, so the
 * next paper of that seller finds him; left with nothing else of the garage's (no other expense, no line, no paper),
 * it goes off the lists (`archivedAt`: nothing is deleted). «Отменить» (`undoExpenseSeller`) puts it all back — a
 * supplier's notes only if no one changed them since.
 *
 * On credit (v1.111, the owner's note №127: «привозит один магазин, а за него платить другой человек, а мы должны этому человеку»): the
 * shop put right does not move the debt — the one it was owed to stays owed (`owedSupplierId`, `owedName`), also when he had been
 * written as the seller. Only a seller the paper misread takes the debt with him: the garage never owed that reading.
 */

/** A supplier added off this expense's paper: made with it (the scan writes both within its few seconds). */
const ADDED_WITH_MS = 2 * 60_000;

type Kept = Pick<Expense, 'supplierId' | 'vendor' | 'owedSupplierId' | 'owedName'>;

export interface SellerBack {
  expenseId: string;
  was: Kept;
  /** The supplier picked (none — the seller was taken off). */
  now?: Pick<Supplier, 'id' | 'name'>;
  /** Notes changed: each supplier's notes before and as written. */
  notes: { id: string; before?: string; after?: string }[];
  /** The wrong supplier taken off the lists. */
  archived?: string;
}

function addedWith(s: Supplier, e: Expense): boolean {
  const a = Date.parse(s.createdAt);
  const b = Date.parse(e.createdAt);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= ADDED_WITH_MS;
}

/** Nothing of the garage's but this expense has the supplier: no other expense (nor a debt to him — v1.111), no job's line, no paper invoice. */
async function onlyThis(supplierId: string, expenseId: string): Promise<boolean> {
  const [lines, papers, expenses] = await Promise.all([
    db.items.where('supplierId').equals(supplierId).count(),
    db.papers.where('supplierId').equals(supplierId).count(),
    db.expenses.filter((x) => (x.supplierId === supplierId || x.owedSupplierId === supplierId) && x.id !== expenseId && !x.voidedAt).count(),
  ]);
  return !lines && !papers && !expenses;
}

/**
 * The paper of this expense misread its seller: a scan's supplier, added off it or taken for another of the base. (Since v1.111 a payer
 * is kept apart — `owedSupplierId`; in an older scan he may be the one standing there.) Not one the manager put there by hand.
 */
const misread = (s: Supplier, e: Expense) => !!e.scanned && (addedWith(s, e) || e.createdAt >= APART_SINCE);

/** Whom a credit is owed to once its shop is another (v1.111): as before it — see the head of this file. */
function owedAfter(e: Expense, from: Supplier | undefined, to: Supplier | undefined): Pick<Expense, 'owedSupplierId' | 'owedName'> {
  if (e.method !== 'credit' || e.lenderId) return {};
  const none = { owedSupplierId: undefined, owedName: undefined };
  // Owed to another already: he stays — unless the shop picked is he himself.
  if (e.owedSupplierId || e.owedName) return to && (e.owedSupplierId ? e.owedSupplierId === to.id : sellerKey(e.owedName!) === sellerKey(to.name)) ? none : {};
  if (from ? misread(from, e) || from.id === to?.id : !e.vendor?.trim()) return none;
  if (!from && to && sellerKey(e.vendor!) === sellerKey(to.name)) return none;
  return { owedSupplierId: from?.id, owedName: from?.name ?? e.vendor!.trim() };
}

/**
 * The expense's seller is this supplier (`undefined` — none): his id and his name. The same as now — nothing
 * (`undefined` back). What it changed comes back for «Отменить».
 */
export async function setExpenseSeller(expenseId: string, supplierId: string | undefined): Promise<SellerBack | undefined> {
  return db.transaction('rw', [db.expenses, db.suppliers, db.items, db.papers, db.creditPayments], async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) throw new AppError('err.notFound');
    await notFromVoucher(expenseId);
    // (no supplier picked while the seller is only a name written — the name goes)
    const from = e.supplierId ? await db.suppliers.get(e.supplierId) : undefined;
    // (written before v1.111 with another shop's name on the paper, he may be picked as the shop now — domain/debts.ts `payerAsShop`)
    const isShop = !from || !!sellerOwed(e, owedIndex([from]))?.supplier;
    if ((e.supplierId ?? undefined) === supplierId && (supplierId ? isShop : !e.vendor)) return undefined;
    const to = supplierId ? await db.suppliers.get(supplierId) : undefined;
    if (supplierId && !to) throw new AppError('err.notFound');
    const back: SellerBack = { expenseId, was: { supplierId: e.supplierId, vendor: e.vendor, owedSupplierId: e.owedSupplierId, owedName: e.owedName }, now: to && { id: to.id, name: to.name }, notes: [] };
    const owed = owedAfter(e, from, to);
    if (from && to && from.id !== to.id && addedWith(from, e)) {
      // The paper's marks to the right one (he has none of his own).
      const { marks, rest } = paperMarks(from.notes);
      if (marks.length && !knowsPaper(to.notes)) {
        const toNotes = [to.notes?.trim(), marks.join(' · ')].filter(Boolean).join('\n');
        const fromNotes = rest || undefined;
        await db.suppliers.update(to.id, { notes: toNotes });
        await db.suppliers.update(from.id, { notes: fromNotes });
        back.notes.push({ id: to.id, before: to.notes, after: toNotes }, { id: from.id, before: from.notes, after: fromNotes });
      }
      // (never the one the garage owes for it from now on)
      if (!from.archivedAt && owed.owedSupplierId !== from.id && (await onlyThis(from.id, e.id))) {
        await db.suppliers.update(from.id, { archivedAt: nowIso() });
        back.archived = from.id;
      }
    }
    await db.expenses.update(expenseId, { supplierId: to?.id, vendor: to?.name, ...owed });
    return back;
  });
}

/** «Отменить»: the expense's seller as it was; the notes and the supplier taken off — back, unless changed since. */
export async function undoExpenseSeller(back: SellerBack): Promise<void> {
  await db.transaction('rw', db.expenses, db.suppliers, async () => {
    const e = await db.expenses.get(back.expenseId);
    if (e && !e.voidedAt && (e.supplierId ?? undefined) === back.now?.id) await db.expenses.update(back.expenseId, back.was);
    for (const n of back.notes) {
      const s = await db.suppliers.get(n.id);
      if (s && (s.notes ?? undefined) === (n.after ?? undefined)) await db.suppliers.update(n.id, { notes: n.before });
    }
    if (back.archived) {
      const s = await db.suppliers.get(back.archived);
      if (s?.archivedAt) await db.suppliers.update(back.archived, { archivedAt: undefined });
    }
  });
}
