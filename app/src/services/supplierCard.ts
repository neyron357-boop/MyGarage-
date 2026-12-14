import { db } from '../db/db';
import { cardRead, type AiSupplierCard, type CardRead } from '../domain/supplierCard';
import { cardName, phonesInText } from '../domain/suppliers';
import type { Supplier } from '../domain/types';
import { aiOn, askAi } from './ai';
import { aiTrust } from './aiTrust';
import { deleteMedia } from './media';
import { archiveSupplier, saveSupplier, setSupplierCard } from './parts';
import { picture } from './receipts';

/*
 * A supplier off its business card (v1.74, the owner: «камеру с искусственным интеллектом, которая по фото визитки добавляет
 * поставщика… снял переднюю часть визитки и заднюю часть, и ИИ автоматически создал карточку поставщика»): both sides go to the
 * garage's server in one question, its AI reads them (server/src/ai.mjs `card`); what the app takes of it — domain/supplierCard.ts.
 * No server, no key, no network, or the AI not sure — the phone reads the card itself, as before (v0.24: its numbers and its
 * name). Asked only by the manager's own photos; the same photos once on this device (and once ever on the server).
 */

/** The work the app shows the AI busy with while it reads a card (`useAiWorking`). */
export const CARD_WORK = 'card';

/** Who read the card: the garage's AI, or the phone itself (its numbers and its name only). */
export type CardBy = 'ai' | 'phone';

const asked = new WeakMap<Blob, Map<Blob | undefined, Promise<{ read?: CardRead; by: CardBy }>>>();

/** The card's front (and back) read: what it says of the supplier — nothing when neither the AI nor the phone could read it. */
export function readSupplierCard(files: Blob[]): Promise<{ read?: CardRead; by: CardBy }> {
  const sides = files.filter((f) => f.type.startsWith('image/')).slice(0, 2);
  const [front, back] = sides;
  if (!front) return Promise.resolve({ by: 'phone' });
  let byFront = asked.get(front);
  if (!byFront) asked.set(front, (byFront = new Map()));
  let p = byFront.get(back);
  if (!p) {
    p = (async () => {
      if (aiOn()) {
        try {
          // ~1800 px a side: a card's small print (its numbers, its e-mail) stays legible, a few hundred kilobytes each
          const images = await Promise.all(sides.map((f) => picture(f, 1800)));
          const read = cardRead(await askAi<AiSupplierCard>('card', { images }, CARD_WORK, 90_000));
          if (read) return { read, by: 'ai' as const };
        } catch {
          // the phone reads it
        }
      }
      return { read: await phoneRead(sides), by: 'phone' as const };
    })();
    byFront.set(back, p);
    // a reading that failed is not kept: the next photo of the same card asks again
    p.then((r) => !r.read && byFront!.delete(back)).catch(() => byFront!.delete(back));
  }
  return p;
}

/** The phone reads the card itself (v0.24): its numbers — each side's — and its name off the front (the largest letters). */
async function phoneRead(sides: Blob[]): Promise<CardRead | undefined> {
  try {
    const { readCardLines } = await import('./vinReader');
    const phones: string[] = [];
    let name: string | undefined;
    for (const [i, side] of sides.entries()) {
      const lines = await readCardLines(side);
      for (const p of phonesInText(lines.map((l) => l.text).join('\n'))) if (!phones.includes(p)) phones.push(p);
      if (i === 0) name = cardName(lines);
    }
    return name || phones.length ? { name, phones } : undefined;
  } catch {
    // no engine here (an old phone, a test): nothing read
    return undefined;
  }
}

/**
 * The supplier made from its card at once (v1.74): saved with the card's photos — the manager sees it, puts right what is wrong,
 * or takes it back (`forgetCardSupplier`). Counted as the AI's work taken.
 */
export async function addCardSupplier(input: Partial<Supplier> & { name: string }, sides: Blob[], by: CardBy): Promise<Supplier> {
  const s = await saveSupplier(input);
  if (sides.length) await setSupplierCard(s.id, [], sides);
  if (by === 'ai') aiTrust('card', 'taken');
  return (await db.suppliers.get(s.id)) ?? s;
}

/**
 * «Отменить» of a supplier made from its card: gone with its card's photos — or, when something holds it by now (a line, a paper,
 * a price, a return), only taken off the lists.
 */
export async function forgetCardSupplier(id: string, by: CardBy): Promise<void> {
  if (by === 'ai') aiTrust('card', 'undone');
  const held = (await Promise.all([db.items.where('supplierId').equals(id).count(), db.papers.where('supplierId').equals(id).count(), db.priceBook.where('supplierId').equals(id).count(), db.supplierReturns.where('supplierId').equals(id).count()])).some((n) => n > 0);
  if (held) return archiveSupplier(id, true);
  const s = await db.suppliers.get(id);
  if (!s) return;
  await db.suppliers.delete(id);
  for (const m of s.cardMediaIds ?? []) await deleteMedia(m).catch(() => undefined);
}
