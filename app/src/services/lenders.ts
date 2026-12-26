import { db, uid } from '../db/db';
import { nowIso } from '../domain/dates';
import { owedIndex, owedSupplierIds, owedToOf, payerAsShop, sellerOwed, type OwedTo } from '../domain/debts';
import { findOwed, recentOwed, sameLender, type OwedPick } from '../domain/lenders';
import { normalizePhone } from '../domain/phone';
import { sellerKey } from '../domain/suppliers';
import type { Expense, Lender } from '../domain/types';
import { AppError } from './errors';

/*
 * Whom the garage owes for an expense on credit (v0.61): a person who paid for it (the list `lenders`), a supplier of
 * the base, or the seller as written (domain/lenders.ts). The expense keeps it: `lenderId` for a person, `owedSupplierId` for
 * another supplier who paid for the shop; the seller himself — nothing more.
 * v1.111 (the owner's note №127: «привозит один магазин, а за него платить другой человек… приложение думает, что покупка была у
 * этого человека, а не у магазина»): picking whom the garage owes never writes the seller — before it, a supplier picked here became
 * the shop, and every report said the parts were bought from him.
 */

/** The name and phone as kept: the name without extra spaces (one is needed), the phone in E.164 ('' — none). */
function clean(input: { name: string; phone?: string }): { name: string; phone: string } {
  const name = input.name.replace(/\s+/g, ' ').trim();
  if (!name) throw new AppError('err.lenderEmpty');
  let phone = '';
  if (input.phone?.trim()) {
    const p = normalizePhone(input.phone);
    if (!p) throw new AppError('err.phoneInvalid');
    phone = p;
  }
  return { name, phone };
}

/**
 * The person for a pick of one — never the same man twice: one of the list is him; a new one typed is the one with this
 * phone or (without one) this name, else a new record. Runs inside the caller's transaction when there is one.
 */
async function lenderFor(p: Extract<OwedPick, { kind: 'lender' | 'new' }>): Promise<Lender> {
  if (p.kind === 'lender') {
    const had = await db.lenders.get(p.id);
    if (!had) throw new AppError('err.notFound');
    return had;
  }
  const { name, phone } = clean(p);
  const same = sameLender(await db.lenders.toArray(), { name, phone });
  if (same) {
    // Known by his name only so far: the phone typed now is his.
    if (phone && !same.phone) await db.lenders.update(same.id, { phone, updatedAt: nowIso() });
    return same;
  }
  const l: Lender = { id: uid(), name, phone, createdAt: nowIso() };
  await db.lenders.add(l);
  return l;
}

type OwedFields = Pick<Expense, 'lenderId' | 'owedSupplierId' | 'owedName'>;

/**
 * What an expense on credit keeps for whom it is owed to (v1.111: the seller is never touched here): a person — his `lenderId`; the
 * seller himself — nothing; another supplier, or one known by name — `owedSupplierId`, `owedName`.
 */
export async function owedFields(pick: OwedPick, seller: Pick<Expense, 'vendor' | 'supplierId'>): Promise<OwedFields> {
  const none: OwedFields = { lenderId: undefined, owedSupplierId: undefined, owedName: undefined };
  if (pick.kind === 'lender' || pick.kind === 'new') return { ...none, lenderId: (await lenderFor(pick)).id };
  const name = pick.name.trim();
  const same = pick.kind === 'supplier' && seller.supplierId ? pick.id === seller.supplierId : !!sellerKey(name) && sellerKey(seller.vendor ?? '') === sellerKey(name);
  if (same) return none;
  return pick.kind === 'supplier' ? { ...none, owedSupplierId: pick.id, owedName: name } : { ...none, owedName: name };
}

/** What an expense of «Долги» keeps for whom the money went to (v1.61): a person — his `lenderId`, no shop; a supplier or a name — the seller. */
export async function paidFields(pick: OwedPick): Promise<Pick<Expense, 'lenderId' | 'supplierId' | 'vendor'>> {
  if (pick.kind === 'lender' || pick.kind === 'new') return { lenderId: (await lenderFor(pick)).id, supplierId: undefined, vendor: undefined };
  return { lenderId: undefined, supplierId: pick.kind === 'supplier' ? pick.id : undefined, vendor: pick.name.trim() };
}

/**
 * Whom an expense on credit is owed to now (`to`; none — nobody: an old one typed with no seller), and its seller (who
 * is owed when no person is picked) — the sheet offers it first.
 */
export async function owedOf(expenseId: string): Promise<{ to?: OwedTo; seller?: OwedTo } | undefined> {
  const e = await db.expenses.get(expenseId);
  if (!e) return undefined;
  const [lender, suppliers] = await Promise.all([e.lenderId ? db.lenders.get(e.lenderId) : undefined, db.suppliers.bulkGet(owedSupplierIds([e]))]);
  const idx = owedIndex(suppliers.filter((s) => !!s), lender ? [lender] : []);
  return { to: owedToOf(e, idx), seller: sellerOwed(e, idx) };
}

/** v1.127: paid from a shop's voucher — its money is that shop's: another shop or another one owed only after the voucher is taken off it. */
export async function notFromVoucher(expenseId: string): Promise<void> {
  if ((await db.creditPayments.where('expenseId').equals(expenseId).toArray()).some((p) => p.voucherId && !p.voidedAt)) throw new AppError('err.voucherShop');
}

/** Whom an expense was owed to before (`setOwedTo`), for «Отменить»: what it kept, and what was written over it. */
export interface OwedBack {
  expenseId: string;
  was: Pick<Expense, 'lenderId' | 'owedSupplierId' | 'owedName' | 'supplierId' | 'vendor'>;
  now: OwedBack['was'];
}

const keptOwed = (e: Expense): OwedBack['was'] => ({ lenderId: e.lenderId, owedSupplierId: e.owedSupplierId, owedName: e.owedName, supplierId: e.supplierId, vendor: e.vendor });

/**
 * Another one owed for an expense on credit (picked in its sheet): only this expense changes — a part of a split, only it; its shop
 * stays (v1.111). A debt given back («Долги») — paid to that one: he is its seller, as when it was recorded.
 */
export async function setOwedTo(expenseId: string, pick: OwedPick): Promise<OwedBack> {
  return db.transaction('rw', db.expenses, db.lenders, db.suppliers, db.creditPayments, async () => {
    const e = await db.expenses.get(expenseId);
    if (!e || e.voidedAt) throw new AppError('err.notFound');
    await notFromVoucher(expenseId);
    // (written before v1.111 with the payer in the shop's place: the shop is the name on the paper — it is that name from now on)
    const apart = payerAsShop(e, e.supplierId ? await db.suppliers.get(e.supplierId) : undefined);
    const f = e.method === 'credit' ? await owedFields(pick, apart ? { vendor: e.vendor } : e) : await paidFields(pick);
    const patch = 'vendor' in f ? { ...f, supplierId: f.supplierId || undefined, vendor: f.vendor || undefined } : apart ? { ...f, supplierId: undefined } : f;
    await db.expenses.update(expenseId, patch);
    return { expenseId, was: keptOwed(e), now: { ...keptOwed(e), ...patch } };
  });
}

/** «Отменить»: whom it was owed to before — unless it was changed again since. */
export async function undoOwedTo(back: OwedBack): Promise<void> {
  await db.transaction('rw', db.expenses, async () => {
    const e = await db.expenses.get(back.expenseId);
    if (!e || e.voidedAt) return;
    const same = (Object.keys(back.was) as (keyof OwedBack['was'])[]).every((k) => (e[k] ?? undefined) === (back.now[k] ?? undefined));
    if (same) await db.expenses.update(back.expenseId, back.was);
  });
}

/**
 * Whom these expenses are owed (or, a debt given back, paid) to, when it is not the seller — the person or the other supplier (v1.111),
 * by the expense's id: the lists name him beside the shop.
 */
export async function owedNames(list: Expense[]): Promise<Map<string, string>> {
  const others = list.filter((e) => e.lenderId || (e.method === 'credit' && (e.owedSupplierId || e.owedName || (e.supplierId && e.vendor))));
  if (!others.length) return new Map();
  const [lenders, suppliers] = await Promise.all([db.lenders.toArray(), db.suppliers.bulkGet(owedSupplierIds(others))]);
  const idx = owedIndex(suppliers.filter((s) => !!s), lenders);
  return new Map(
    others.flatMap((e) => {
      const to = owedToOf(e, idx);
      return to && to.key !== sellerOwed(e, idx)?.key ? [[e.id, to.name] as const] : [];
    }),
  );
}

/** The seller of an expense as it is said to the boss: by his name in the base now, else as written on the paper. */
export async function sellerName(e: Expense): Promise<string | undefined> {
  return (await owedOf(e.id))?.seller?.name ?? (e.vendor?.trim() || undefined);
}

/** The chips under «Кому должны»: whom the garage owed lately, the latest first, one each. */
export async function owedChoices(limit = 8): Promise<OwedPick[]> {
  const [credits, lenders] = await Promise.all([db.expenses.filter((e) => e.method === 'credit' && !e.voidedAt).toArray(), db.lenders.toArray()]);
  const suppliers = (await db.suppliers.bulkGet(owedSupplierIds(credits))).filter((s) => !!s);
  return recentOwed(credits, owedIndex(suppliers, lenders), lenders, limit);
}

/** Whom typing finds: the people, then the suppliers of the base. */
export async function searchOwed(q: string, limit = 8): Promise<OwedPick[]> {
  if (!q.trim()) return [];
  const [lenders, suppliers] = await Promise.all([db.lenders.toArray(), db.suppliers.toArray()]);
  return findOwed(q, lenders, suppliers, limit);
}

/** A person's name or phone changed: «Мы должны», the book and the money sheet name him so from now on. */
export async function updateLender(id: string, input: { name: string; phone: string }): Promise<void> {
  await db.transaction('rw', db.lenders, async () => {
    const l = await db.lenders.get(id);
    if (!l) throw new AppError('err.notFound');
    const { name, phone } = clean(input);
    if (phone && (await db.lenders.where('phone').equals(phone).toArray()).some((x) => x.id !== id)) throw new AppError('err.lenderTaken');
    await db.lenders.update(id, { name, phone, updatedAt: nowIso() });
  });
}
