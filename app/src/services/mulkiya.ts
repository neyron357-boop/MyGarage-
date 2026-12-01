import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { mulkiyaExpiry, mulkiyaOwner } from '../domain/mulkiya';
import { paperRows } from '../domain/receiptText';
import { mulkiyaOf } from './cover';
import { updateCustomer } from './customers';
import { mediaBlob } from './media';

/*
 * The Mulkiya's expiry on the car (audit 27/11): read off the card's front on the phone (never the AI — the card carries
 * the owner's name and nationality), each photo once; or set by hand in the Mulkiya's view, and then never read over.
 * «Сегодня» reminds the customer two weeks before it (domain/today.ts, kind `mulkiya`).
 *
 * v1.22 (the owner: «если не указал имя клиента, оно должно браться из Mulkiya, если есть»): the same reading gives the owner's
 * name (domain/mulkiya.ts `mulkiyaOwner`) — into the car's customer only while they have no name (nor a company's), each photo
 * once (`Vehicle.ownerReadOf`); the screen says so with «Отменить» (`forgetMulkiyaName`).
 */

export interface MulkiyaRead {
  /** The expiry written, if any. */
  expiry?: string;
  /** The customer named off the card: who, and the name. */
  named?: { customerId: string; name: string };
}

/** The card's front read on the phone: its text, rows top to bottom. */
async function frontText(front: string | Blob): Promise<string | undefined> {
  const blob = typeof front === 'string' ? await mediaBlob(front) : front;
  if (!blob) return undefined;
  const { readDocument } = await import('./vinReader');
  const page = await readDocument(blob, { prep: 'grey', max: 2000 });
  return paperRows(page.words, page.skew)
    .map((r) => r.text)
    .join('\n');
}

const nameless = (c?: { name: string; companyName?: string }) => !!c && !c.name.trim() && !c.companyName?.trim();

/**
 * The front read for what it is still needed for — its expiry (a day set by hand is never read over), the owner's name for a
 * customer without one — once a photo. `forName` — read only when a name is wanted (after «Принять»: no reading for the expiry
 * alone as the job opens). Returns what was written.
 */
export async function readMulkiya(vehicleId: string, { forName = false }: { forName?: boolean } = {}): Promise<MulkiyaRead> {
  const v = await db.vehicles.get(vehicleId);
  if (!v) return {};
  const { mulkiya: front } = await mulkiyaOf(vehicleId);
  if (!front) return {};
  const wantExpiry = v.regFrom !== 'hand' && v.regReadOf !== front;
  const wantName = v.ownerReadOf !== front && nameless(await db.customers.get(v.customerId));
  if ((!wantExpiry && !wantName) || (forName && !wantName)) return {};
  const text = await frontText(front);
  if (text === undefined) return {};
  const out: MulkiyaRead = {};
  // Read again since: the hand may have set the day, or typed a name, meanwhile.
  const now = await db.vehicles.get(vehicleId);
  if (!now) return {};
  const found = wantExpiry && now.regFrom !== 'hand' ? mulkiyaExpiry(text, dubaiDate()) : undefined;
  await db.vehicles.update(vehicleId, {
    ...(wantExpiry && now.regFrom !== 'hand' ? { regReadOf: front, ...(found ? { regExpires: found.date, regFrom: 'read' as const } : {}) } : {}),
    ...(wantName ? { ownerReadOf: front } : {}),
  });
  if (found) out.expiry = found.date;
  const owner = wantName ? mulkiyaOwner(text) : undefined;
  const customer = owner ? await db.customers.get(now.customerId) : undefined;
  if (owner && customer && nameless(customer)) {
    await updateCustomer(customer.id, { name: owner });
    out.named = { customerId: customer.id, name: owner };
  }
  return out;
}

/**
 * The card photographed for its VIN at check-in (v1.22: «Сканировать VIN» of «Новый заказ» takes the Mulkiya as often as the
 * plate on the car): its owner's name, for the car's customer while they have none. Nothing that is not a Mulkiya says «Owner».
 */
export async function nameOffCard(vehicleId: string, card: Blob): Promise<MulkiyaRead['named']> {
  const v = await db.vehicles.get(vehicleId);
  if (!v || !nameless(await db.customers.get(v.customerId))) return undefined;
  const text = await frontText(card);
  const owner = text ? mulkiyaOwner(text) : undefined;
  const c = owner ? await db.customers.get(v.customerId) : undefined;
  if (!owner || !c || !nameless(c)) return undefined;
  await updateCustomer(c.id, { name: owner });
  return { customerId: c.id, name: owner };
}

/** The expiry alone, as before (v0.95 callers): the same reading. */
export async function readMulkiyaExpiry(vehicleId: string): Promise<string | undefined> {
  return (await readMulkiya(vehicleId)).expiry;
}

/** «Отменить» of a name taken off the card: back to no name — only while it is still that name (not typed over since). */
export async function forgetMulkiyaName(customerId: string, name: string): Promise<void> {
  const c = await db.customers.get(customerId);
  if (c && c.name === name) await updateCustomer(customerId, { name: '' });
}

/** Set by hand (or taken away): the manager's word stands — no reading puts another day over it. */
export async function setMulkiyaExpiry(vehicleId: string, day: string | undefined): Promise<void> {
  await db.vehicles.update(vehicleId, day ? { regExpires: day, regFrom: 'hand' } : { regExpires: undefined, regFrom: 'hand' });
}
