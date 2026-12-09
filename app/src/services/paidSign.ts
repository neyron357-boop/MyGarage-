import { db } from '../db/db';
import type { Media } from '../domain/types';
import { AppError } from './errors';
import { addMedia } from './media';

/*
 * The signature of the one money was given to (v1.61, the owner: «кому отдаю деньги, у того надо взять подпись… подпись не
 * обязательно, просто как дополнение; иногда нужно брать подпись для подтверждения»): a debt paid back to a person — a payment
 * of what «Мы должны» keeps (`credit`) or an expense of «Долги» (`expense`). Never asked for: taken when the manager wants it,
 * right in the payment's sheet or later in the operation's sheet. A picture under the record (not locked): the record deleted
 * takes it with it, «Отменить» brings it back (services/entries.ts). One sum spread over several credits — each payment its copy.
 */

export type SignedOwner = 'credit' | 'expense';

const isSignature = (m: Media) => m.slot === 'signature' && m.kind === 'signature';

/** The signature under each of these records (made with the money — one picture, a copy each). */
export async function signPaid(owner: SignedOwner, ids: string[], signature: Blob): Promise<void> {
  for (const id of ids) await addMedia({ ownerType: owner, ownerId: id, slot: 'signature', file: signature, kind: 'signature', compress: false, locked: false });
}

/** The signature under a payment or an expense, if there is one. */
export async function paidSignatureOf(id: string): Promise<Media | undefined> {
  return (await db.media.where('ownerId').equals(id).toArray()).filter(isSignature).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

/** Signed later (once: a signed one stays as it was signed). */
export async function signPaidLater(owner: SignedOwner, id: string, signature: Blob): Promise<void> {
  const record = owner === 'credit' ? await db.creditPayments.get(id) : await db.expenses.get(id);
  if (!record) throw new AppError('err.notFound');
  if (await paidSignatureOf(id)) return;
  await signPaid(owner, [id], signature);
}
