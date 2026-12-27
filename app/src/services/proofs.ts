import { db, whereAnyOf } from '../db/db';
import type { LedgerEntry, LedgerSource } from '../domain/ledger';
import type { Media, MediaOwner } from '../domain/types';
import { AppError } from './errors';
import { addMedia, deleteMedia } from './media';

/*
 * Proofs of money: photos of a receipt, a supplier's invoice, a card slip or a transfer screenshot, kept with
 * the book entry. They are media of their own — the entry itself (immutable once written) never changes:
 * proofs can be added to any money in or out at any time (from the book or the cash box), and a wrong one
 * taken off.
 */

const OWNER: Partial<Record<LedgerSource, MediaOwner>> = { expense: 'expense', movement: 'movement', payment: 'payment', income: 'income', credit: 'credit' };

type EntryRef = Pick<LedgerEntry, 'id' | 'source'>;

/**
 * Every money of the book takes proofs, in or out: a job's payment, an income, an expense, a cash movement, a
 * refund. Not a day closing — it is the count itself.
 */
export const takesProofs = (e: Pick<LedgerEntry, 'source'>): boolean => !!OWNER[e.source];

/** The receipt taken with the expense and the proofs added later. */
const isProof = (m: Media) => m.kind === 'photo' && (m.slot === 'proof' || m.slot === 'receipt');
/** The receipt first, then the proofs in the order they were added. */
const byOrder = (a: Media, b: Media) => Number(b.slot === 'receipt') - Number(a.slot === 'receipt') || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export async function addProofs(entry: EntryRef, files: Blob[]): Promise<Media[]> {
  const ownerType = OWNER[entry.source];
  if (!ownerType) throw new AppError('err.notFound');
  const added: Media[] = [];
  for (const file of files) added.push(await addMedia({ ownerType, ownerId: entry.id, slot: 'proof', file }));
  return added;
}

export async function proofsOf(entryId: string): Promise<Media[]> {
  return (await db.media.where('ownerId').equals(entryId).toArray()).filter(isProof).sort(byOrder);
}

/**
 * The invoice of what a payment of a credit pays for (v1.130, note №151): the purchase's own photos; none — those of another part of the
 * same purchase (paid partly at the shop: the paper is kept with one of them).
 */
export async function purchaseProofs(expenseId: string): Promise<Media[]> {
  const own = await proofsOf(expenseId);
  const splitId = own.length ? undefined : (await db.expenses.get(expenseId))?.splitId;
  if (!splitId) return own;
  const parts = await db.expenses.filter((e) => e.splitId === splitId && e.id !== expenseId && !e.voidedAt).toArray();
  for (const e of parts) {
    const list = await proofsOf(e.id);
    if (list.length) return list;
  }
  return own;
}

/** The photos an operation's sheet shows and shares: a credit's payment — its purchase's invoice first, then its own (one paper — once). */
export async function entryProofs(e: Pick<LedgerEntry, 'id' | 'credit'>): Promise<Media[]> {
  const [own, invoice] = await Promise.all([proofsOf(e.id), e.credit ? purchaseProofs(e.credit.expenseId) : []]);
  return [...invoice.filter((m) => !own.some((x) => !!m.sha256 && x.sha256 === m.sha256)), ...own];
}

/** For lists of entries: the entries that have photos, each with its first one. */
export async function proofIndex(entryIds: string[]): Promise<Map<string, string>> {
  const index = new Map<string, string>();
  if (!entryIds.length) return index;
  const list = (await db.media.where('ownerId').anyOf(entryIds).toArray()).filter(isProof).sort(byOrder);
  for (const m of list) if (!index.has(m.ownerId)) index.set(m.ownerId, m.id);
  return index;
}

/** For lists of entries: every photo of each (the receipt first, then the proofs) — a job's «Расходы» tab (v1.100). */
export async function proofsByEntry(entryIds: string[]): Promise<Map<string, Media[]>> {
  const out = new Map<string, Media[]>();
  if (!entryIds.length) return out;
  // a query a key (an entry has a photo or two): not a cursor over all of them
  const list = (await whereAnyOf(db.media, 'ownerId', entryIds)).filter(isProof).sort(byOrder);
  for (const m of list) {
    const has = out.get(m.ownerId);
    if (has) has.push(m);
    else out.set(m.ownerId, [m]);
  }
  return out;
}

/** A proof added by mistake. The receipt taken with the expense stays (the expense points to it). */
export async function removeProof(mediaId: string): Promise<void> {
  const m = await db.media.get(mediaId);
  if (!m || m.slot !== 'proof') throw new AppError('err.notFound');
  await deleteMedia(mediaId);
}
