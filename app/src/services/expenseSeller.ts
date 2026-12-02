import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { knowsPaper, paperMarks } from '../domain/receipt';
import type { Expense, Supplier } from '../domain/types';
import { AppError } from './errors';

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
 */

/** A supplier added off this expense's paper: made with it (the scan writes both within its few seconds). */
const ADDED_WITH_MS = 2 * 60_000;

export interface SellerBack {
  expenseId: string;
  was: Pick<Expense, 'supplierId' | 'vendor'>;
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

/** Nothing of the garage's but this expense has the supplier: no other expense, no job's line, no paper invoice. */
async function onlyThis(supplierId: string, expenseId: string): Promise<boolean> {
  const [lines, papers, expenses] = await Promise.all([
    db.items.where('supplierId').equals(supplierId).count(),
    db.papers.where('supplierId').equals(supplierId).count(),
    db.expenses.filter((x) => x.supplierId === supplierId && x.id !== expenseId && !x.voidedAt).count(),
  ]);
  return !lines && !papers && !expenses;
}

/**
 * The expense's seller is this supplier (`undefined` — none): his id and his name. The same as now — nothing
 * (`undefined` back). What it changed comes back for «Отменить».
 */
export async function setExpenseSeller(expenseId: string, supplierId: string | undefined): Promise<SellerBack | undefined> {
  return db.transaction('rw', [db.expenses, db.suppliers, db.items, db.papers], async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) throw new AppError('err.notFound');
    if ((e.supplierId ?? undefined) === supplierId) return undefined;
    const to = supplierId ? await db.suppliers.get(supplierId) : undefined;
    if (supplierId && !to) throw new AppError('err.notFound');
    const back: SellerBack = { expenseId, was: { supplierId: e.supplierId, vendor: e.vendor }, now: to && { id: to.id, name: to.name }, notes: [] };
    const from = e.supplierId ? await db.suppliers.get(e.supplierId) : undefined;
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
      if (!from.archivedAt && (await onlyThis(from.id, e.id))) {
        await db.suppliers.update(from.id, { archivedAt: nowIso() });
        back.archived = from.id;
      }
    }
    await db.expenses.update(expenseId, { supplierId: to?.id, vendor: to?.name });
    return back;
  });
}

/** «Отменить»: the expense's seller as it was; the notes and the supplier taken off — back, unless changed since. */
export async function undoExpenseSeller(back: SellerBack): Promise<void> {
  await db.transaction('rw', db.expenses, db.suppliers, async () => {
    const e = await db.expenses.get(back.expenseId);
    if (e && !e.voidedAt && (e.supplierId ?? undefined) === back.now?.id) await db.expenses.update(back.expenseId, { supplierId: back.was.supplierId, vendor: back.was.vendor });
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
