import { db, uid, whereAnyOf } from '../db/db';
import {
  cardFill,
  cardRead,
  isBatteryLine,
  isSoldBattery,
  missingCards,
  plateOfCard,
  warrantiesWaiting,
  type AiWarrantyCard,
  type SoldBattery,
  type WarrantyRead,
  type WarrantyWho,
} from '../domain/batteryWarranty';
import { dubaiDate, nowIso } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { hasPlate, plateSearchKey } from '../domain/plates';
import type { BatteryWarranty, Customer, Order, OrderItem, Vehicle, WarrantyClaim, WarrantyField } from '../domain/types';
import { aiOn, askAi } from './ai';
import { aiTrust } from './aiTrust';
import { AppError } from './errors';
import { addMedia, putBackMedia, takeMedia, type RemovedMedia } from './media';
import { picture } from './receipts';

/*
 * The batteries' warranty cards (v1.75, the owner: «гарантийный талон на аккумуляторы… Один образец мы себе оставляем… прописываем
 * номер автомобиля, но хочется, чтобы хранение, нахождение в системе было продумано, чтобы не терять эти карточки и быстро
 * находить, когда придет время»; his answers: the cards lie on a shelf, the code is not given through the app, batteries only).
 *
 * The only place that writes `warranties`: a card kept for a job's battery line (the car, the customer, the seller and the day
 * known by the line), its photo (`media`, owner `warranty`, slot `card`) read by the garage's AI into the empty fields only, a
 * battery said to have no card, a warranty case, a card from before (its car found by the plate written on it). Nothing here goes
 * to the customer or to WhatsApp. Rules — domain/batteryWarranty.ts.
 */

/** A card's photo — a paper: its scan made as a receipt's is (services/paperScan.ts), a copy to print. */
export const CARD_SLOT = 'warrantyCard';
/** The work the app shows the AI busy with while it reads a card (`useAiWorking`). */
export const cardWork = (id: string) => `warranty:${id}`;

const live = (w: BatteryWarranty | undefined): w is BatteryWarranty => !!w && !w.goneAt;

/** The day a battery was fitted: its line done, else its job's day, else today. */
export function fittedDay(item: Pick<OrderItem, 'doneAt'>, order?: Pick<Order, 'arrivedAt' | 'createdAt'>): string {
  return dubaiDate(item.doneAt ?? order?.arrivedAt ?? order?.createdAt ?? nowIso());
}

/* ---------- Reading ---------- */

export async function warrantyById(id: string): Promise<BatteryWarranty | undefined> {
  const w = await db.warranties.get(id);
  return live(w) ? w : undefined;
}

/** A job's cards, by the line they are for. */
export async function jobWarranties(orderId: string): Promise<Map<string, BatteryWarranty>> {
  const list = (await db.warranties.where('orderId').equals(orderId).toArray()).filter(live);
  return new Map(list.filter((w) => w.itemId).map((w) => [w.itemId!, w]));
}

/** A car's cards (not this job's own): the battery under warranty when the car is back. */
export async function carWarranties(vehicleId: string, notOrder?: string): Promise<BatteryWarranty[]> {
  const list = (await db.warranties.where('vehicleId').equals(vehicleId).toArray()).filter(live);
  return list.filter((w) => !w.none && (!notOrder || w.orderId !== notOrder)).sort((a, b) => b.from.localeCompare(a.from));
}

/** A card's photos, oldest first. */
export async function cardPhotos(id: string): Promise<string[]> {
  const list = await db.media.where('ownerId').equals(id).toArray();
  return list
    .filter((m) => m.ownerType === 'warranty' && m.kind === 'photo')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => m.id);
}

/** A card with what it is searched and shown by: its car, its customer, its seller, its job, its first photo. */
export interface WarrantyRow {
  w: BatteryWarranty;
  vehicle?: Vehicle;
  customer?: Customer;
  order?: Pick<Order, 'id' | 'number'>;
  supplier?: string;
  photo?: string;
  who: WarrantyWho;
}

/** A battery sold with no card: its line, job, car and customer. */
export interface MissingRow extends SoldBattery {
  order: Order;
  vehicle?: Vehicle;
  customer?: Customer;
  who: WarrantyWho;
}

const whoOf = (vehicle?: Vehicle, customer?: Customer, supplier?: string): WarrantyWho => ({
  ...(vehicle && hasPlate(vehicle.plate) ? { plateKey: plateSearchKey(vehicle.plate) } : {}),
  ...(vehicle ? { car: [vehicle.make, vehicle.model].filter(Boolean).join(' ') } : {}),
  ...(customer ? { name: customer.name, company: customer.companyName, phones: [customer.phone, customer.whatsapp].filter((p): p is string => !!p) } : {}),
  ...(supplier ? { supplier } : {}),
});

/** Everything the «Гарантии» screen shows: the cards and the batteries sold with no card. */
export async function loadWarranties(today = dubaiDate()): Promise<{ cards: WarrantyRow[]; missing: MissingRow[] }> {
  const [all, items] = await Promise.all([db.warranties.toArray(), db.items.toArray()]);
  const cards = all.filter(live);
  const photos = (await whereAnyOf(db.media, 'ownerId', cards.map((w) => w.id))).filter((m) => m.ownerType === 'warranty');
  const batteries = items.filter(isSoldBattery);
  const orderIds = [...new Set([...batteries.map((i) => i.orderId), ...cards.flatMap((w) => (w.orderId ? [w.orderId] : []))])];
  const orders = new Map((await db.orders.bulkGet(orderIds)).filter((o): o is Order => !!o).map((o) => [o.id, o]));
  const sold: SoldBattery[] = batteries.flatMap((item) => {
    const o = orders.get(item.orderId);
    return o && o.stage !== 'cancelled' ? [{ item, day: fittedDay(item, o) }] : [];
  });
  const lost = missingCards(sold, all, today);
  const vehicleIds = [...new Set([...cards.flatMap((w) => (w.vehicleId ? [w.vehicleId] : [])), ...lost.map((s) => orders.get(s.item.orderId)!.vehicleId)])];
  const customerIds = [...new Set([...cards.flatMap((w) => (w.customerId ? [w.customerId] : [])), ...lost.map((s) => orders.get(s.item.orderId)!.customerId)])];
  const supplierIds = [...new Set(cards.flatMap((w) => (w.supplierId ? [w.supplierId] : [])))];
  const [vehicles, customers, suppliers] = await Promise.all([db.vehicles.bulkGet(vehicleIds), db.customers.bulkGet(customerIds), db.suppliers.bulkGet(supplierIds)]);
  const vById = new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  const cById = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const sById = new Map(suppliers.filter((s) => !!s).map((s) => [s!.id, s!.name]));
  const firstPhoto = new Map<string, string>();
  for (const m of [...photos].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) if (m.kind === 'photo' && !firstPhoto.has(m.ownerId)) firstPhoto.set(m.ownerId, m.id);
  return {
    cards: cards.map((w) => {
      const vehicle = w.vehicleId ? vById.get(w.vehicleId) : undefined;
      const customer = w.customerId ? cById.get(w.customerId) : undefined;
      const supplier = w.supplierId ? sById.get(w.supplierId) : undefined;
      const o = w.orderId ? orders.get(w.orderId) : undefined;
      return { w, vehicle, customer, supplier, photo: firstPhoto.get(w.id), ...(o ? { order: { id: o.id, number: o.number } } : {}), who: whoOf(vehicle, customer, supplier) };
    }),
    missing: lost.map((s) => {
      const order = orders.get(s.item.orderId)!;
      const vehicle = vById.get(order.vehicleId);
      const customer = cById.get(order.customerId);
      return { ...s, order, vehicle, customer, who: whoOf(vehicle, customer) };
    }),
  };
}

/** v1.156: how many of them wait for the garage — the number in the menu (only the cards are read). */
export const warrantiesToSee = async (today = dubaiDate()): Promise<number> => warrantiesWaiting((await db.warranties.toArray()).filter(live), today);

/* ---------- Writing ---------- */

/** A card for a job's battery line — the car, the customer, the seller and the day by the line (one a line: the one kept is given). */
export async function cardForLine(itemId: string, opts: { none?: boolean } = {}): Promise<BatteryWarranty> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  const kept = (await db.warranties.where('itemId').equals(itemId).toArray()).find(live);
  if (kept) return kept;
  const order = await db.orders.get(item.orderId);
  if (!order) throw new AppError('err.notFound');
  const w: BatteryWarranty = {
    id: uid(),
    orderId: order.id,
    itemId,
    vehicleId: order.vehicleId,
    customerId: order.customerId,
    ...(item.supplierId ? { supplierId: item.supplierId } : {}),
    from: fittedDay(item, order),
    ...(opts.none ? { none: true as const } : {}),
    createdAt: nowIso(),
  };
  await db.warranties.add(w);
  return w;
}

/** The fields typed in the card's sheet. A field typed over is the manager's: the AI's mark goes from it. Returns the card before. */
export async function saveWarranty(id: string, patch: Partial<Pick<BatteryWarranty, WarrantyField>> & { none?: boolean }): Promise<BatteryWarranty> {
  const cur = await db.warranties.get(id);
  if (!cur) throw new AppError('err.notFound');
  const next: BatteryWarranty = { ...cur, updatedAt: nowIso() };
  const edited: WarrantyField[] = [];
  const rec = next as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch) as [keyof typeof patch, unknown][]) {
    // the words as printed — in capitals (a day stays as it is)
    const clean = typeof v === 'string' ? (k === 'from' ? v.trim() : v.trim().replace(/\s+/g, ' ').toUpperCase()) : v;
    if (clean === undefined || clean === '' || clean === false || clean === 0) delete rec[k];
    else rec[k] = clean;
    if (k !== 'none' && cur.ai?.filled.includes(k) && next[k] !== cur[k]) edited.push(k);
  }
  if (edited.length && next.ai) {
    const filled = next.ai.filled.filter((k) => !edited.includes(k));
    next.ai = filled.length ? { ...next.ai, filled } : undefined;
    if (!next.ai) delete next.ai;
    aiTrust('warranty', 'edited');
  }
  // a card with no car: the plate typed finds it (a day read off the card or set here stays — the card's own day)
  if (!next.vehicleId && next.plate && next.plate !== cur.plate) {
    const ownDay = !!next.ai?.filled.includes('from') || next.from !== cur.from;
    Object.assign(next, await carByPlate(next.plate, next.from, ownDay));
  }
  await db.warranties.put(next);
  return cur;
}

/** The card as it was («Отменить» of a save, a case, a read). */
export async function putWarranty(w: BatteryWarranty): Promise<void> {
  await db.warranties.put(w);
}

/** A card taken off (with «Отменить» — `restoreWarranty`). */
export async function removeWarranty(id: string): Promise<void> {
  await db.warranties.update(id, { goneAt: nowIso() });
}
export async function restoreWarranty(id: string): Promise<void> {
  const cur = await db.warranties.get(id);
  if (!cur) return;
  const { goneAt: _gone, ...rest } = cur;
  await db.warranties.put(rest);
}

/** A battery said to have no card (sold without one): its line asks no more. «Отменить» — `removeWarranty`. */
export async function noCardFor(itemId: string): Promise<BatteryWarranty> {
  const w = await cardForLine(itemId, { none: true });
  if (!w.none) {
    await db.warranties.update(w.id, { none: true, updatedAt: nowIso() });
    return { ...w, none: true };
  }
  return w;
}

/** A warranty case: the battery handed to its seller, replaced, charged or refused. Returns the card before («Отменить»). */
export async function addClaim(id: string, result: WarrantyClaim['result'], note?: string): Promise<BatteryWarranty> {
  const cur = await db.warranties.get(id);
  if (!cur) throw new AppError('err.notFound');
  const claim: WarrantyClaim = { id: uid(), at: nowIso(), result, ...(note?.trim() ? { note: note.trim() } : {}) };
  await db.warranties.put({ ...cur, claims: [...(cur.claims ?? []), claim], updatedAt: nowIso() });
  return cur;
}

/* ---------- Photos ---------- */

/** The card's photos kept with it (a picture that cannot be kept is passed over). */
export async function addCardPhotos(id: string, files: Blob[]): Promise<string[]> {
  const added: string[] = [];
  for (const file of files) {
    try {
      added.push((await addMedia({ ownerType: 'warranty', ownerId: id, slot: CARD_SLOT, file })).id);
    } catch {
      // a picture the phone cannot keep: the rest still go
    }
  }
  return added;
}

/** A card's photo taken off (with «Отменить» — `putBackMedia`). */
export async function dropCardPhoto(mediaId: string): Promise<RemovedMedia | undefined> {
  return takeMedia(mediaId);
}
export { putBackMedia as putBackCardPhoto };

/* ---------- The garage's AI ---------- */

const asked = new WeakMap<Blob, Promise<WarrantyRead | undefined>>();

/** What a card's photo says — nothing when there is no AI, the photo is not a card, or it is not read surely. */
export function readCardPhoto(file: Blob, workKey = 'warranty'): Promise<WarrantyRead | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        // ~1600 px: a handwritten plate and a small printed code stay legible
        return cardRead(await askAi<AiWarrantyCard>('warranty', { image: await picture(file) }, workKey, 60_000), dubaiDate());
      } catch {
        return undefined;
      }
    })();
    asked.set(file, p);
  }
  return p;
}

/** What the read put on the card: the fields filled and the card before (for «Отменить» — `undoCardRead`). */
export interface CardReadDone {
  filled: WarrantyField[];
  before: BatteryWarranty;
}

/**
 * A card's photo read by the garage's AI into its empty fields (what the manager typed stays); a card with no car — its car by the
 * plate written on it. Nothing read, nothing filled — none.
 */
export async function fillFromPhoto(id: string, file: Blob): Promise<CardReadDone | undefined> {
  const read = await readCardPhoto(file, cardWork(id));
  if (!read) return undefined;
  const before = await db.warranties.get(id);
  if (!live(before)) return undefined;
  const { patch, filled } = cardFill(before, read);
  if (!filled.length) return undefined;
  const next: BatteryWarranty = { ...before, ...patch, ai: { at: nowIso(), filled: [...new Set([...(before.ai?.filled ?? []), ...filled])] }, updatedAt: nowIso() };
  // the day written on the card is the warranty's day: the job found by the plate does not move it
  if (!next.vehicleId && next.plate) Object.assign(next, await carByPlate(next.plate, next.from, next.ai!.filled.includes('from')));
  await db.warranties.put(next);
  aiTrust('warranty', 'taken');
  return { filled, before };
}

/** «Отменить» of a read: only the fields still as the AI put them go back. */
export async function undoCardRead(id: string, done: CardReadDone): Promise<void> {
  const cur = await db.warranties.get(id);
  if (!cur) return;
  const next: BatteryWarranty = { ...cur };
  const back = (k: string) => {
    const was = (done.before as unknown as Record<string, unknown>)[k];
    if (was === undefined) delete (next as unknown as Record<string, unknown>)[k];
    else (next as unknown as Record<string, unknown>)[k] = was;
  };
  // a field typed over since is the manager's: it stays
  const still = done.filled.filter((k) => cur.ai?.filled.includes(k));
  for (const k of still) back(k);
  // the car found by the plate goes with it
  if (still.includes('plate') && !done.before.vehicleId) for (const k of ['vehicleId', 'customerId', 'orderId', 'itemId', 'supplierId', 'from']) back(k);
  const filled = (cur.ai?.filled ?? []).filter((k) => !still.includes(k));
  if (filled.length) next.ai = { ...cur.ai!, filled };
  else delete next.ai;
  await db.warranties.put(next);
  aiTrust('warranty', 'undone');
}

/* ---------- Cards from before ---------- */

/**
 * The car a plate written on a card is (the garage's car with that plate; with the number alone — the only car with it), and the
 * battery it was sold with: of that car's sold batteries with no card, the one nearest the card's day. Nothing found — nothing.
 */
async function carByPlate(plate: string, day: string, ownDay = false): Promise<Partial<BatteryWarranty>> {
  const p = plateOfCard(plate);
  if (!p) return {};
  let cars = (await db.vehicles.where('plateSearch').equals(p.key).toArray()).filter((v) => !v.archivedAt);
  if (!cars.length && p.key === p.number) cars = (await db.vehicles.toArray()).filter((v) => !v.archivedAt && v.plate.number === p.number);
  if (cars.length !== 1) return {};
  const car = cars[0];
  const out: Partial<BatteryWarranty> = { vehicleId: car.id, customerId: car.customerId };
  const orders = await db.orders.where('vehicleId').equals(car.id).toArray();
  const taken = new Set((await db.warranties.toArray()).filter((w) => live(w) && w.itemId).map((w) => w.itemId!));
  let best: { item: OrderItem; order: Order; gap: number } | undefined;
  for (const o of orders) {
    if (o.stage === 'cancelled') continue;
    for (const item of await db.items.where('orderId').equals(o.id).toArray()) {
      if (!isSoldBattery(item) || taken.has(item.id)) continue;
      const gap = Math.abs(Date.parse(fittedDay(item, o)) - Date.parse(day));
      if (!best || gap < best.gap) best = { item, order: o, gap };
    }
  }
  if (best && best.gap <= 45 * 86_400_000) {
    Object.assign(out, { orderId: best.order.id, itemId: best.item.id, customerId: best.order.customerId, ...(ownDay ? {} : { from: fittedDay(best.item, best.order) }), ...(best.item.supplierId ? { supplierId: best.item.supplierId } : {}) });
  }
  return out;
}

/** A card from before (lying on the shelf): kept with its photo — its car, job and day found by what the AI reads off it. */
export async function cardFromPhoto(file: Blob): Promise<{ w: BatteryWarranty; read?: CardReadDone }> {
  const w: BatteryWarranty = { id: uid(), from: dubaiDate(), createdAt: nowIso() };
  await db.warranties.add(w);
  await addCardPhotos(w.id, [file]);
  const read = await fillFromPhoto(w.id, file).catch(() => undefined);
  return { w: (await db.warranties.get(w.id)) ?? w, read };
}

/* ---------- On a job ---------- */

/** A battery line's words on the card's sheet: «BATTERY 75AH». */
export async function lineWords(itemId: string | undefined, lang: 'ru' | 'en'): Promise<string | undefined> {
  if (!itemId) return undefined;
  const item = await db.items.get(itemId);
  return item ? itemTitle(item, lang) : undefined;
}

/** Is this line a battery (a card asked for). */
export const wantsCard = (i: OrderItem): boolean => isBatteryLine(i) && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !i.unconfirmed;

/* ---------- The card's sheet ---------- */

/** What the sheet keeps: the card's fields, its photos taken and taken off, the fields the AI filled (not typed over). */
export interface CardInput {
  /** The card (none — a new one for `itemId`). */
  id?: string;
  itemId?: string;
  fields: Partial<Pick<BatteryWarranty, WarrantyField>>;
  add: Blob[];
  drop: string[];
  aiFilled: WarrantyField[];
}

/** What a «Сохранить» did — for «Отменить» (`undoKeepCard`). */
export interface KeepDone {
  id: string;
  /** The card before (none — made by this save: «Отменить» takes it away). */
  before?: BatteryWarranty;
  added: string[];
  removed: RemovedMedia[];
}

/** The sheet's «Сохранить»: the card made for its line when there was none; its fields, photos and the AI's marks kept. */
export async function keepCard(input: CardInput): Promise<KeepDone> {
  let cur = input.id ? await db.warranties.get(input.id) : input.itemId ? (await db.warranties.where('itemId').equals(input.itemId).toArray()).find(live) : undefined;
  const made = !cur;
  if (!cur) {
    if (!input.itemId) throw new AppError('err.notFound');
    cur = await cardForLine(input.itemId);
  }
  const before = made ? undefined : { ...cur };
  await saveWarranty(cur.id, { ...input.fields, none: false });
  const after = (await db.warranties.get(cur.id))!;
  const ai = input.aiFilled.length ? { at: after.ai?.at ?? nowIso(), filled: input.aiFilled } : undefined;
  const { ai: _ai, ...rest } = after;
  await db.warranties.put(ai ? { ...rest, ai } : rest);
  const added = await addCardPhotos(cur.id, input.add);
  const removed: RemovedMedia[] = [];
  for (const id of input.drop) {
    const r = await takeMedia(id).catch(() => undefined);
    if (r) removed.push(r);
  }
  return { id: cur.id, before, added, removed };
}

/** «Отменить» after «Сохранить»: the card as it was (one made by it — gone), its photos as they were. */
export async function undoKeepCard(done: KeepDone): Promise<void> {
  for (const id of done.added) await takeMedia(id).catch(() => undefined);
  for (const r of done.removed) await putBackMedia(r);
  if (done.before) await db.warranties.put(done.before);
  else await db.warranties.delete(done.id);
}
