import { canonicalMake } from './carCatalog';
import { lineName } from './items';
import { withMarkup } from './money';
import { carOfLine, partWithoutCar } from './papers';
import { carWordsOf, partName, partSimilarity } from './partMatch';
import { pnKeys, samePn } from './partNumbers';
import { catalogueCar } from './stockCars';
import type { OrderItem, StockPart } from './types';
import { enteredPrice, priceFromEntered, vatModeOf } from './vat';

/*
 * The garage's own stock (v1.24, the owner: «у нас в наличии есть несколько готовых автозапчастей и их нужно продавать. Мне нужно
 * чтобы система показывала, если подходящий заказ будет и ему нужно такие же детали, которые у нас уже есть, чтобы не заказывать.
 * Система должна подсказывать»). Pure, no AI:
 *   - how many pieces of a stock part are left — what came onto the shelf less what the jobs' live lines took (`stockLeft`);
 *     a line refused, cancelled, deleted gives its pieces back by itself;
 *   - which job's line wants a part (to find, not bought, not from the customer — `wantsPart`);
 *   - whether a stock part is that very part for that car (`stockFit`): its number — the very part, whatever its name; else the
 *     same part by its name (0.9, as the history's prices — «TAIL LIGHT COVER» is not «TAIL LIGHT») and not another car: another
 *     make, another model — never; for the same model — sure, for its make or a car not said — «проверьте, подходит ли»;
 *   - what taking it writes on the line (`stockPatch`): the pieces taken, its cost, the customer's price by the garage's markup
 *     on a draft without one (as «+ Цена» counts it), here — when all are.
 */

/** How sure a stock part is the line's: 3 — the same number; 2 — the same part for the same model; 1 — the same part, its car or the job's not said (or only the make). */
export type StockNear = 1 | 2 | 3;

export interface StockFit {
  part: StockPart;
  near: StockNear;
  /** Pieces left on the shelf. */
  left: number;
}

/** A job's line that holds pieces of the stock: taken and still live (not refused, cancelled, gone back to a seller). */
export function holdsStock(i: Pick<OrderItem, 'fromStock' | 'approvalState' | 'procurementStatus'>): boolean {
  return !!i.fromStock && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && i.procurementStatus !== 'returned' && i.procurementStatus !== 'cancelled';
}

/** Pieces of a stock part its live lines took. */
export function stockTaken(part: Pick<StockPart, 'id'>, lines: Pick<OrderItem, 'fromStock' | 'approvalState' | 'procurementStatus'>[]): number {
  return lines.reduce((n, i) => n + (holdsStock(i) && i.fromStock!.id === part.id ? i.fromStock!.qty : 0), 0);
}

/** Pieces of a stock part left: those that came onto the shelf less those its live lines took. */
export function stockLeft(part: Pick<StockPart, 'id' | 'qty' | 'goneAt'>, lines: Pick<OrderItem, 'fromStock' | 'approvalState' | 'procurementStatus'>[]): number {
  if (part.goneAt) return 0;
  return Math.max(0, part.qty - stockTaken(part, lines));
}

/** A job's line that still wants its part: a part to find (not ordered, not here), not the customer's own, not taken off the stock. */
export function wantsPart(i: OrderItem): boolean {
  return (
    i.kind === 'part' &&
    !i.customerSupplied &&
    !i.fromStock &&
    !i.done &&
    (i.procurementStatus ?? 'needed') === 'needed' &&
    i.approvalState !== 'declined' &&
    i.approvalState !== 'cancelled'
  );
}

/**
 * v1.98 (the owner's note #91: «добавить возможность отметить из нашего стока, то есть в гараже в наличии было его и использовали»):
 * a part's line the manager may say came off the garage's own shelf — a part of ours (not the customer's), not refused, cancelled or
 * sent back, not the shelf's already; ordered, here or done — all the same (it was used).
 */
export function canMarkOwnStock(i: Pick<OrderItem, 'kind' | 'customerSupplied' | 'fromStock' | 'approvalState' | 'procurementStatus'>): boolean {
  return (
    i.kind === 'part' &&
    !i.customerSupplied &&
    !i.fromStock &&
    i.approvalState !== 'declined' &&
    i.approvalState !== 'cancelled' &&
    i.procurementStatus !== 'returned' &&
    i.procurementStatus !== 'cancelled'
  );
}

/**
 * The shelf part such a line takes: the surest that fits it with pieces left (as «Взять» finds them); none — it was there all the
 * same, not on the shelf's list (a part is made of the line, `services/stock.ts` `takeOwnStock`).
 */
export function ownStockFit(i: OrderItem & { car?: { make?: string; model?: string } }, stock: StockPart[], lefts: Map<string, number>): StockFit | undefined {
  return stockFits([{ ...i, procurementStatus: 'needed', done: false, fromStock: undefined }], stock, lefts).get(i.id)?.[0];
}

/** A stock part's car: as picked, else as its name says («CAMRY FRONT BUMPER» — Toyota Camry). */
export function stockCar(p: Pick<StockPart, 'name' | 'make' | 'model'>): { make?: string; model?: string } {
  if (p.make) return { make: p.make, ...(p.model ? { model: p.model } : {}) };
  const c = carOfLine(p.name);
  return { ...(c.make ? { make: c.make } : {}), ...(c.model ? { model: c.model } : {}) };
}

/** What the stock part is, without its car («CAMRY FRONT BUMPER» → «FRONT BUMPER»). */
export function stockPartName(p: Pick<StockPart, 'name' | 'make'>): string {
  const name = lineName(p.name.trim());
  if (p.make) return name;
  return partWithoutCar(name).trim() || name;
}

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const makeKey = (make: string | undefined) => (make ? flat(canonicalMake(make)) : '');

/** One model: the catalogue's same model (both known to it), else the same words — or one the other's longer name («Land Cruiser 200»). */
function sameModel(make: string, a: string, b: string): boolean {
  const ca = catalogueCar(make, a);
  const cb = catalogueCar(make, b);
  if (ca && cb) return ca.model === cb.model;
  const x = flat(a);
  const y = flat(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 2 && (x.startsWith(y) || y.startsWith(x)));
}

/** The line a stock part is matched against: the part as named on the job, its number, the job's car. */
export interface StockLine {
  part: string;
  partNumber?: string;
  make?: string;
  model?: string;
}

type Shelved = Pick<StockPart, 'name' | 'make' | 'model' | 'partNumber'>;
/** One side of a match, read once (v1.108: every line is matched with every part of the shelf): its number, car and part's name. */
interface Side {
  partNumber?: string;
  numbered: boolean;
  make?: string;
  model?: string;
  makeKey: string;
  /** What the part is, without its car. */
  name: string;
  carWords: string[];
}
const sideOf = (x: { make?: string; model?: string; partNumber?: string }, name: string): Side => ({
  ...(x.partNumber ? { partNumber: x.partNumber } : {}),
  numbered: pnKeys(x.partNumber).length > 0,
  ...(x.make ? { make: x.make } : {}),
  ...(x.model ? { model: x.model } : {}),
  makeKey: makeKey(x.make),
  name,
  carWords: carWordsOf(x.make, x.model),
});
const partSide = (p: Shelved): Side => sideOf({ ...stockCar(p), partNumber: p.partNumber }, stockPartName(p));
const lineSide = (l: StockLine): Side => sideOf(l, partWithoutCar(lineName(l.part.trim())).trim() || l.part);

function fitOf(p: Side, line: Side): 0 | StockNear {
  // Both numbers known: the number says it — another number is another part, whatever the name.
  if (p.numbered && line.numbered) return samePn(p.partNumber, line.partNumber) ? 3 : 0;
  // Another make's part is another part; another model's — too.
  if (p.make && line.make && p.makeKey !== line.makeKey) return 0;
  if (p.make && p.model && line.model && !sameModel(line.make ?? p.make, p.model, line.model)) return 0;
  const cars = new Set([...line.carWords, ...p.carWords]);
  if (partSimilarity(partName(line.name, cars), partName(p.name, cars)) < 0.9) return 0;
  return p.model && line.model ? 2 : 1;
}

/** Whether a stock part is the line's part for the line's car, and how sure (0 — not it). */
export const stockFit = (p: Shelved, line: StockLine): 0 | StockNear => fitOf(partSide(p), lineSide(line));

/**
 * The stock parts that fit each line that wants its part: those with pieces left, the surest first, then the most pieces. `lefts` —
 * each stock part's pieces left (`stockLeft`).
 */
export function stockFits(lines: (OrderItem & { car?: { make?: string; model?: string } })[], stock: StockPart[], lefts: Map<string, number>): Map<string, StockFit[]> {
  const out = new Map<string, StockFit[]>();
  // v1.79: not the standing stock (oils, fluids, filters — domain/shelf.ts): a line uses those at «Готово», never by «Взять»
  let shelf: { part: StockPart; side: Side }[] | undefined;
  for (const i of lines) {
    if (!wantsPart(i)) continue;
    const part = (i.titleEn || i.titleRu || '').trim();
    if (!part) continue;
    // (read for the first line that wants a part: most jobs have none)
    shelf ??= stock.filter((p) => !p.goneAt && !p.role && (lefts.get(p.id) ?? 0) > 0).map((p) => ({ part: p, side: partSide(p) }));
    if (!shelf.length) return out;
    const line = lineSide({ part, partNumber: i.partNumber, make: i.car?.make, model: i.car?.model });
    const fits: StockFit[] = [];
    for (const p of shelf) {
      // v1.100.1 (note #98): «Нет» — the manager said this one is not the line's part
      if (i.stockNo?.includes(p.part.id)) continue;
      const near = fitOf(p.side, line);
      if (near) fits.push({ part: p.part, near, left: lefts.get(p.part.id)! });
    }
    if (fits.length) out.set(i.id, fits.sort((a, b) => b.near - a.near || b.left - a.left || a.part.createdAt.localeCompare(b.part.createdAt)));
  }
  return out;
}

/**
 * What taking `take` pieces of a stock part writes on the line: the pieces, the part's cost (its marks of the AI, an answer, the
 * history go), its number and brand where the line has none; on a draft without a customer's price (or with the one an answer or
 * the history put) — the price by the garage's markup in the line's VAT mode; here — when all its pieces are.
 */
export function stockPatch(
  item: Pick<OrderItem, 'qty' | 'approvalState' | 'unitPriceFils' | 'unitGrossFils' | 'vatRateBp' | 'costFrom' | 'costBy' | 'partNumber' | 'brand'>,
  part: Pick<StockPart, 'id' | 'costFils' | 'supplierId' | 'partNumber' | 'brand'>,
  take: number,
  at: string,
  s: { defaultMarkupBp: number; vatRateBp: number; pricesIncludeVat: boolean },
): Partial<OrderItem> {
  const patch: Partial<OrderItem> = { fromStock: { id: part.id, qty: take, at }, costAi: undefined, costBy: undefined, costFrom: undefined };
  if (part.costFils !== undefined) {
    patch.costPriceFils = part.costFils;
    patch.purchaseVatFils = undefined;
    patch.supplierId = part.supplierId;
    const byApp = (item.costFrom?.price !== undefined && item.unitPriceFils === item.costFrom.price) || (item.costBy?.price !== undefined && item.unitPriceFils === item.costBy.price);
    if (item.approvalState === 'draft' && (!item.unitPriceFils || byApp)) {
      const rate = item.vatRateBp || s.vatRateBp;
      const mode = vatModeOf(item, s.pricesIncludeVat);
      Object.assign(patch, priceFromEntered(enteredPrice({ unitPriceFils: withMarkup(part.costFils, s.defaultMarkupBp) }, rate, mode), rate, mode));
    }
  }
  if (!item.partNumber?.trim() && part.partNumber) patch.partNumber = part.partNumber;
  if (!item.brand?.trim() && part.brand) patch.brand = part.brand;
  if (take >= item.qty) {
    patch.procurementStatus = 'received';
    patch.receivedAt = at;
  }
  return patch;
}

/** What a line had of what `stockPatch` writes — put back by «Отменить» and «Вернуть на склад». */
export const stockBefore = (i: OrderItem): Partial<OrderItem> => ({
  fromStock: i.fromStock,
  costPriceFils: i.costPriceFils,
  purchaseVatFils: i.purchaseVatFils,
  supplierId: i.supplierId,
  unitPriceFils: i.unitPriceFils,
  unitGrossFils: i.unitGrossFils,
  costAi: i.costAi,
  costBy: i.costBy,
  costFrom: i.costFrom,
  partNumber: i.partNumber,
  brand: i.brand,
  procurementStatus: i.procurementStatus,
  receivedAt: i.receivedAt,
});

/*
 * The phone told (v1.24, the owner: «да, добавь» — a notification when a job needs a part the stock has): only the sure ones (the
 * same number, or the same part for the same model — `near` ≥ 2: a part with no car would fit every job), only new — the line or
 * the part on the shelf came within `STOCK_NEWS_DAYS` (an old job and an old shelf part were seen on the job long ago), one piece of
 * news a job with its parts; its key changes when another part of it fits (said again, with all of them).
 */
export const STOCK_NEWS_DAYS = 2;

export interface StockNews {
  orderId: string;
  key: string;
  parts: { itemId: string; part: StockPart; left: number }[];
}

/** A short stable mark of the job's lines told (the server keeps a key to 120 letters). */
function mark(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** The jobs to tell: each open job's lines that a sure stock part fits, new ones only. */
export function stockNewsOf(
  jobs: { orderId: string; car?: { make?: string; model?: string }; items: OrderItem[] }[],
  stock: StockPart[],
  lefts: Map<string, number>,
  now: string,
): StockNews[] {
  const since = Date.parse(now) - STOCK_NEWS_DAYS * 86_400_000;
  const isNew = (x: { createdAt: string }) => Date.parse(x.createdAt) >= since;
  const cameLately = stock.filter(isNew);
  const out: StockNews[] = [];
  for (const j of jobs) {
    // v1.108: only what can be news is matched — a new line with the whole shelf, an old one when something that came to the shelf
    // lately fits it (every line of every open job was matched with every part, a tenth of a second in the middle of a scroll).
    const lines = j.items.map((i) => ({ ...i, ...(j.car ? { car: j.car } : {}) }));
    const again = cameLately.length ? stockFits(lines.filter((i) => !isNew(i)), cameLately, lefts) : undefined;
    const fits = stockFits(lines.filter((i) => isNew(i) || again?.has(i.id)), stock, lefts);
    const parts: StockNews['parts'] = [];
    for (const [itemId, list] of fits) {
      const item = j.items.find((i) => i.id === itemId)!;
      const best = list.find((f) => f.near >= 2);
      if (!best) continue;
      if (Math.max(Date.parse(item.createdAt), Date.parse(best.part.createdAt)) < since) continue;
      parts.push({ itemId, part: best.part, left: best.left });
    }
    if (parts.length) out.push({ orderId: j.orderId, key: `stock:${j.orderId}:${mark(parts.map((p) => `${p.itemId}>${p.part.id}`).sort().join('|'))}`, parts });
  }
  return out;
}
