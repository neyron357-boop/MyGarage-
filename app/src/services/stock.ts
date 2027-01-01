import { db, uid, whereAnyOf } from '../db/db';
import { nowIso } from '../domain/dates';
import { itemTitle, lineName } from '../domain/items';
import { cleanPn } from '../domain/partNumbers';
import { canMarkOwnStock, holdsStock, ownStockFit, stockBefore, stockFits, stockLeft, stockPatch, stockTaken, wantsPart, type StockFit, type StockNear } from '../domain/stock';
import type { Media, Order, OrderItem, StockPart, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { addMedia, deleteMedia, putBackMedia, takeMedia, type RemovedMedia } from './media';
import { updateItem } from './estimate';
import { syncStage } from './flow';
import { logEvent } from './orders';
import { getSettings } from './settings';
import { wholeTable } from './tableCache';

/*
 * The garage's own stock (v1.24, domain/stock.ts): the only writer of `stock` and of a line's `fromStock`. A part comes onto the
 * shelf by hand («Запчасти → Склад → ＋») or off a job's line that is here and not needed (refused, cancelled); it goes to a job
 * by a tap («Взять» under the line, or under the part on the shelf) — with «Отменить»; never by itself.
 */

export interface StockInput {
  name: string;
  partNumber?: string;
  brand?: string;
  kind?: StockPart['kind'];
  make?: string;
  model?: string;
  qty: number;
  costFils?: number;
  place?: string;
  supplierId?: string;
}

const tidy = (s?: string) => s?.trim() || undefined;

function fields(input: StockInput): Omit<StockPart, 'id' | 'createdAt'> {
  const name = lineName(input.name.trim().replace(/\s+/g, ' '));
  if (!name) throw new AppError('stock.noName');
  const qty = Math.max(1, Math.round(input.qty || 1));
  const make = tidy(input.make);
  return {
    name,
    qty,
    ...(cleanPn(input.partNumber) ? { partNumber: cleanPn(input.partNumber) } : {}),
    ...(tidy(input.brand) ? { brand: lineName(input.brand!.trim()) } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(make ? { make } : {}),
    ...(make && tidy(input.model) ? { model: tidy(input.model) } : {}),
    ...(input.costFils !== undefined && input.costFils >= 0 ? { costFils: input.costFils } : {}),
    ...(tidy(input.place) ? { place: tidy(input.place) } : {}),
    ...(input.supplierId ? { supplierId: input.supplierId } : {}),
  };
}

/** A part onto the shelf. */
export async function addStockPart(input: StockInput): Promise<StockPart> {
  const part: StockPart = { id: uid(), ...fields(input), createdAt: nowIso() };
  await db.stock.add(part);
  return part;
}

/** A part on the shelf changed (its pieces may not be fewer than its jobs took). What it was — for «Отменить». */
export async function updateStockPart(id: string, input: StockInput): Promise<StockPart> {
  const before = await db.stock.get(id);
  if (!before) throw new AppError('err.notFound');
  const next = fields(input);
  const taken = stockTaken(before, await takers([id]));
  if (next.qty < taken) throw new AppError('stock.qtyTaken', { n: taken });
  // the whole record, as typed: what was cleared goes
  await db.stock.put({ id, createdAt: before.createdAt, ...(before.fromItem ? { fromItem: before.fromItem } : {}), ...next, updatedAt: nowIso() });
  return before;
}

/** The part as it was («Отменить» after a change). */
export async function putStockPart(part: StockPart): Promise<void> {
  await db.stock.put({ ...part, updatedAt: nowIso() });
}

/** Off the list (sold elsewhere, thrown away): not offered any more; «Отменить» — `restoreStockPart`. */
export async function removeStockPart(id: string): Promise<void> {
  await db.stock.update(id, { goneAt: nowIso(), updatedAt: nowIso() });
}

export async function restoreStockPart(id: string): Promise<void> {
  await db.stock.update(id, { goneAt: undefined, updatedAt: nowIso() });
}

/** Where a stock part's photos are kept (v1.47.1): `media` of the owner `stock`. */
export const STOCK_PHOTO = 'photo';

/** A stock part's photos (their media ids), the first taken first. */
export async function stockPhotos(partId: string): Promise<string[]> {
  const list = await db.media.where('ownerId').equals(partId).toArray();
  return list
    .filter((m) => m.ownerType === 'stock' && m.kind === 'photo')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => m.id);
}

/** What a sheet's «Сохранить» did to the photos — for «Отменить» (`undoStockPhotos`). */
export interface StockPhotosDone {
  added: string[];
  removed: RemovedMedia[];
}

/**
 * The photos a stock part's sheet took (v1.47.1, note #41: the part, its box, its label) kept with it, and those taken off it
 * gone — with the part's «Сохранить»; a photo that cannot be kept is passed over (the part is saved all the same).
 */
export async function saveStockPhotos(partId: string, add: Blob[], remove: string[] = []): Promise<StockPhotosDone> {
  const added: string[] = [];
  for (const file of add) {
    try {
      added.push((await addMedia({ ownerType: 'stock', ownerId: partId, slot: STOCK_PHOTO, file })).id);
    } catch {
      // a picture the phone cannot keep: the rest still go
    }
  }
  const removed: RemovedMedia[] = [];
  for (const id of remove) {
    const r = await takeMedia(id).catch(() => undefined);
    if (r) removed.push(r);
  }
  return { added, removed };
}

/** «Отменить» after the sheet's «Сохранить»: the photos it added gone, those it took off back. */
export async function undoStockPhotos(done: StockPhotosDone): Promise<void> {
  for (const id of done.added) await deleteMedia(id).catch(() => undefined);
  for (const r of done.removed) await putBackMedia(r);
}

/** The jobs' lines that took pieces of these stock parts. */
async function takers(ids: string[]): Promise<OrderItem[]> {
  return ids.length ? whereAnyOf(db.items, 'fromStock.id', ids) : [];
}

/** Each stock part's pieces left. */
export async function stockLefts(parts: StockPart[]): Promise<Map<string, number>> {
  const lines = await takers(parts.map((p) => p.id));
  return new Map(parts.map((p) => [p.id, stockLeft(p, lines)]));
}

/** A job's lines that want a part the shelf has: the stock parts that fit each (the surest first). Nothing for a closed job. */
export async function stockForJob(orderId: string): Promise<Map<string, StockFit[]>> {
  const stock = (await wholeTable(db.stock)).filter((p) => !p.goneAt && !p.role);
  if (!stock.length) return new Map();
  const order = await db.orders.get(orderId);
  if (!order || order.stage === 'closed' || order.stage === 'cancelled') return new Map();
  const [items, vehicle, lefts] = await Promise.all([db.items.where('orderId').equals(orderId).toArray(), db.vehicles.get(order.vehicleId), stockLefts(stock)]);
  const car = { ...(vehicle?.make ? { make: vehicle.make } : {}), ...(vehicle?.model ? { model: vehicle.model } : {}) };
  return stockFits(
    items.filter(wantsPart).map((i) => ({ ...i, car })),
    stock,
    lefts,
  );
}

export interface StockJobLine {
  item: OrderItem;
  order: Order;
  vehicle?: Vehicle;
}

export interface StockRow {
  part: StockPart;
  left: number;
  /** The jobs' live lines that took it. */
  taken: StockJobLine[];
  /** The open jobs' lines that want it now (the surest first). */
  fits: (StockJobLine & { near: StockNear })[];
  /** Its first photo (v1.47.1): the media id. */
  photo?: string;
}

/** The shelf: each part with its pieces left, the jobs that took it and the open jobs that want it — those wanted first. */
export async function loadStock(): Promise<StockRow[]> {
  // v1.79: the one-off parts only — the standing stock (oils, fluids, filters) is services/shelf.ts `loadShelf`
  const stock = (await db.stock.toArray()).filter((p) => !p.goneAt && !p.role);
  if (!stock.length) return [];
  const taking = await takers(stock.map((p) => p.id));
  const lefts = new Map(stock.map((p) => [p.id, stockLeft(p, taking)]));
  const open = await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray();
  const openItems = open.length ? await whereAnyOf(db.items, 'orderId', open.map((o) => o.id)) : [];
  const live = taking.filter(holdsStock);
  const orderIds = [...new Set(live.map((i) => i.orderId))].filter((id) => !open.some((o) => o.id === id));
  const orders = new Map([...open, ...((await db.orders.bulkGet(orderIds)).filter(Boolean) as Order[])].map((o) => [o.id, o]));
  const vehicles = new Map(((await db.vehicles.bulkGet([...new Set([...orders.values()].map((o) => o.vehicleId))])).filter(Boolean) as Vehicle[]).map((v) => [v.id, v]));
  const carOf = (orderId: string) => {
    const v = vehicles.get(orders.get(orderId)?.vehicleId ?? '');
    return { ...(v?.make ? { make: v.make } : {}), ...(v?.model ? { model: v.model } : {}) };
  };
  const wanted = stockFits(
    openItems.filter(wantsPart).map((i) => ({ ...i, car: carOf(i.orderId) })),
    stock,
    lefts,
  );
  const byPart = new Map<string, (StockJobLine & { near: StockNear })[]>();
  for (const [itemId, fits] of wanted) {
    const item = openItems.find((i) => i.id === itemId)!;
    const order = orders.get(item.orderId)!;
    for (const f of fits) byPart.set(f.part.id, [...(byPart.get(f.part.id) ?? []), { item, order, vehicle: vehicles.get(order.vehicleId), near: f.near }]);
  }
  // v1.47.1: each part's first photo
  const photos = new Map<string, Media>();
  for (const m of await whereAnyOf(db.media, 'ownerId', stock.map((p) => p.id))) {
    if (m.ownerType !== 'stock' || m.kind !== 'photo') continue;
    const was = photos.get(m.ownerId);
    if (!was || m.createdAt < was.createdAt) photos.set(m.ownerId, m);
  }
  const rows: StockRow[] = stock.map((part) => ({
    part,
    ...(photos.has(part.id) ? { photo: photos.get(part.id)!.id } : {}),
    left: lefts.get(part.id) ?? 0,
    taken: live
      .filter((i) => i.fromStock!.id === part.id && orders.has(i.orderId))
      .map((item) => ({ item, order: orders.get(item.orderId)!, vehicle: vehicles.get(orders.get(item.orderId)!.vehicleId) }))
      .sort((a, b) => b.item.fromStock!.at.localeCompare(a.item.fromStock!.at)),
    fits: (byPart.get(part.id) ?? []).sort((a, b) => b.near - a.near || b.order.createdAt.localeCompare(a.order.createdAt)),
  }));
  // Wanted by a job first, then those with pieces (the newest on the shelf first), then those all taken.
  const rank = (r: StockRow) => (r.left > 0 ? (r.fits.length ? 0 : 1) : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || b.part.createdAt.localeCompare(a.part.createdAt));
}

/**
 * A stock part onto a job's line that wants it (a tap): as many pieces as it needs and the shelf has, its cost, the customer's price
 * by the markup on a draft without one, here when all are. What the line had — for «Отменить» (`undoTakeFromStock`).
 */
export async function takeFromStock(itemId: string, stockId: string): Promise<{ before: Partial<OrderItem>; took: number }> {
  const [item, part, settings] = await Promise.all([db.items.get(itemId), db.stock.get(stockId), getSettings()]);
  if (!item || !part || part.goneAt) throw new AppError('err.notFound');
  if (!wantsPart(item)) throw new AppError('stock.notWanted');
  const left = stockLeft(part, await takers([part.id]));
  if (left <= 0) throw new AppError('stock.noneLeft');
  const took = Math.min(item.qty, left);
  const before = stockBefore(item);
  await updateItem(item.id, stockPatch(item, part, took, nowIso(), settings));
  await logEvent(item.orderId, 'procurement', { itemId, status: 'stock', stockId, qty: took });
  await syncStage(item.orderId);
  return { before, took };
}

/**
 * «Нет» under «На складе» (v1.100.1, the owner's note #98: «добавить кнопку «Нет», чтобы оно исчезло… предложенный вариант не
 * подходит»): this stock part is not the line's — not offered to it again (under the line, on «Склад», in the stock's news). Only the
 * line's mark: the shelf and its other jobs are as they were. «Отменить» — `undoStockNo`.
 */
export async function stockNo(itemId: string, stockId: string): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  if (item.stockNo?.includes(stockId)) return;
  await db.items.update(itemId, { stockNo: [...(item.stockNo ?? []), stockId] });
}

/** «Отменить» after «Нет»: the stock part is offered to the line again. */
export async function undoStockNo(itemId: string, stockId: string): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item?.stockNo?.includes(stockId)) return;
  const rest = item.stockNo.filter((id) => id !== stockId);
  await db.items.update(itemId, { stockNo: rest.length ? rest : undefined });
}

/** «Отменить» after «Взять»: the line as it was — only while it still holds the stock's pieces. */
export async function undoTakeFromStock(itemId: string, before: Partial<OrderItem>): Promise<void> {
  const now = await db.items.get(itemId);
  if (!now?.fromStock) return;
  await updateItem(itemId, before);
  await syncStage(now.orderId);
}

/**
 * «Вернуть на склад»: the pieces back on the shelf, the line wants its part again (its cost goes when it was the stock's; the
 * customer's price stays — it may be said). What the line had — for «Отменить» (`undoTakeFromStock`'s other way: `retakeStock`).
 */
export async function returnToStock(itemId: string): Promise<Partial<OrderItem>> {
  const item = await db.items.get(itemId);
  if (!item?.fromStock) throw new AppError('err.notFound');
  const part = await db.stock.get(item.fromStock.id);
  const before = stockBefore(item);
  const costWasStock = part?.costFils !== undefined && item.costPriceFils === part.costFils;
  await updateItem(itemId, {
    fromStock: undefined,
    ...(item.procurementStatus === 'received' ? { procurementStatus: 'needed' as const, receivedAt: undefined } : {}),
    ...(costWasStock ? { costPriceFils: undefined, purchaseVatFils: undefined, supplierId: undefined } : {}),
  });
  await logEvent(item.orderId, 'procurement', { itemId, status: 'needed', stockId: item.fromStock.id, back: true });
  await syncStage(item.orderId);
  return before;
}

/** «Отменить» after «Вернуть на склад»: the line holds its pieces again (only while it wants nothing else). */
export async function retakeStock(itemId: string, before: Partial<OrderItem>): Promise<void> {
  const now = await db.items.get(itemId);
  if (!now || now.fromStock) return;
  await updateItem(itemId, before);
  await syncStage(now.orderId);
}

/** What «Со склада» did on a line — for «Отменить». */
export interface OwnStockDone {
  itemId: string;
  before: Partial<OrderItem>;
  partId: string;
  took: number;
  /** A shelf part made of the line (none of the shelf's list fit it). */
  made?: boolean;
}

/**
 * v1.98 (the owner's note #91: «добавить возможность отметить из нашего стока, то есть в гараже в наличии было его и использовали»):
 * «Со склада» in the part's sheet — the part came off the garage's own shelf. A shelf part that fits it is taken (as «Взять»); none
 * on the shelf's list — it was in the garage all the same: a shelf part is made of the line (its name, number, brand, the car, its
 * pieces, the cost — `costFils`, as typed in the sheet, else the line's) and taken whole, so the shelf says where it went.
 */
export async function takeOwnStock(itemId: string, costFils?: number): Promise<OwnStockDone> {
  const [item, settings] = await Promise.all([db.items.get(itemId), getSettings()]);
  if (!item) throw new AppError('err.notFound');
  if (!canMarkOwnStock(item)) throw new AppError('stock.notWanted');
  const order = await db.orders.get(item.orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const car = { ...(vehicle?.make ? { make: vehicle.make } : {}), ...(vehicle?.model ? { model: vehicle.model } : {}) };
  const stock = (await db.stock.toArray()).filter((p) => !p.goneAt && !p.role);
  const fit = ownStockFit({ ...item, car }, stock, await stockLefts(stock));
  let part = fit?.part;
  let left = fit?.left ?? 0;
  if (!part) {
    const cost = costFils ?? item.costPriceFils;
    const made = await addStockPart({ name: itemTitle(item, 'en'), partNumber: item.partNumber, brand: item.brand, make: vehicle?.make, model: vehicle?.model, qty: item.qty, ...(cost !== undefined ? { costFils: cost } : {}) });
    part = { ...made, madeFor: item.id };
    await db.stock.update(part.id, { madeFor: item.id });
    left = part.qty;
  }
  const took = Math.min(item.qty, left);
  const before = stockBefore(item);
  const patch = stockPatch(item, part, took, nowIso(), settings);
  // Off our own shelf: nobody to pay for it now — a supplier picked before is not its seller (a listed part keeps the one it came with)
  if (part.madeFor) patch.supplierId = undefined;
  await updateItem(item.id, patch);
  await logEvent(item.orderId, 'procurement', { itemId, status: 'stock', stockId: part.id, qty: took, ...(part.madeFor ? { own: true } : {}) });
  await syncStage(item.orderId);
  return { itemId, before, partId: part.id, took, ...(part.madeFor ? { made: true } : {}) };
}

/** «Отменить» after «Со склада»: the line as it was; a part made for it goes again (unless another line took it since). */
export async function undoOwnStock(done: OwnStockDone): Promise<void> {
  await undoTakeFromStock(done.itemId, done.before);
  if (done.made && !(await takers([done.partId])).some(holdsStock)) await db.stock.delete(done.partId);
}

/** What «Со склада» taken off a line did — for «Отменить». */
export interface OwnStockDropped {
  itemId: string;
  before: Partial<OrderItem>;
  /** The part made for the line — gone with the mark. */
  gone?: StockPart;
  /** Its description then: a shop saved over the stock brings its own («AFTERMARKET»). */
  words: Pick<OrderItem, 'detail' | 'autoDetail' | 'aiDetail'>;
}

/**
 * «Со склада» tapped off: the line is not the shelf's. A part made for it (it was never on the shelf's list) goes with the mark, the
 * line keeps its cost (it was the manager's); a listed one's pieces are back on the shelf (as «Вернуть на склад»).
 */
export async function dropOwnStock(itemId: string): Promise<OwnStockDropped> {
  const item = await db.items.get(itemId);
  if (!item?.fromStock) throw new AppError('err.notFound');
  const part = await db.stock.get(item.fromStock.id);
  const words = { detail: item.detail, autoDetail: item.autoDetail, aiDetail: item.aiDetail };
  if (part?.madeFor !== itemId) return { itemId, words, before: await returnToStock(itemId) };
  const before = stockBefore(item);
  await updateItem(itemId, { fromStock: undefined, ...(item.procurementStatus === 'received' ? { procurementStatus: 'needed' as const, receivedAt: undefined } : {}) });
  const others = (await takers([part.id])).filter((i) => i.id !== itemId && holdsStock(i));
  if (!others.length) await db.stock.delete(part.id);
  await logEvent(item.orderId, 'procurement', { itemId, status: 'needed', stockId: part.id, back: true });
  await syncStage(item.orderId);
  return { itemId, words, before, ...(others.length ? {} : { gone: part }) };
}

/**
 * «Отменить» after «Со склада» was tapped off: the part made for the line back, the line holds it again. `saved` (v1.164.1) — the
 * description a shop's card wrote with it: the one before comes back too, unless it was changed since.
 */
export async function undoDropOwnStock(d: OwnStockDropped, saved?: { detail?: string }): Promise<void> {
  const now = await db.items.get(d.itemId);
  if (saved && now && !now.fromStock && (now.detail ?? '') === (saved.detail ?? '') && (now.detail ?? '') !== (d.words.detail ?? '')) await updateItem(d.itemId, d.words);
  if (d.gone && !(await db.stock.get(d.gone.id))) await db.stock.put(d.gone);
  await retakeStock(d.itemId, d.before);
}

/**
 * A job's part that is here and not needed (refused by the customer, the line or the job cancelled) onto the shelf: its name,
 * number, brand, the job's car, its pieces, its cost and seller. Once a line.
 */
export async function putOnStock(itemId: string): Promise<StockPart> {
  const item = await db.items.get(itemId);
  if (!item || item.kind !== 'part') throw new AppError('err.notFound');
  if ((await db.stock.toArray()).some((p) => p.fromItem === itemId && !p.goneAt)) throw new AppError('stock.already');
  const order = await db.orders.get(item.orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const part = await addStockPart({
    name: itemTitle(item, 'en'),
    partNumber: item.partNumber,
    brand: item.brand,
    make: vehicle?.make,
    model: vehicle?.model,
    qty: item.receivedQty || item.qty,
    costFils: item.costPriceFils,
    supplierId: item.supplierId,
  });
  await db.stock.update(part.id, { fromItem: itemId });
  return { ...part, fromItem: itemId };
}
