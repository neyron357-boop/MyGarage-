import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { lineName } from '../domain/items';
import { bookMakes, boughtLinePoint, groupPrices, historyBefore, historyBest, historyOffers, historyPatch, pointsOf, priceHints, purchaseHints, samePoint, searchBought, searchByNumber, type BoughtHit, type PriceGroup, type PriceHint, type PurchaseHint } from '../domain/priceBook';
import type { MarkupSettings } from '../domain/markup';
import { readyPrice } from '../domain/readyPrice';
import { waAutoOf } from '../domain/waAuto';
import { roughPrice, roughSale, soldPoint, wantsRough, type RoughSale } from '../domain/roughPrice';
import type { Order, OrderItem, PricePoint, Supplier, SupplierPaper, Vehicle } from '../domain/types';
import { updateItem } from './estimate';
import { carsOfLine } from '../domain/papers';
import { tokenize } from '../domain/search';
import { looksLikePn } from '../domain/partNumbers';
import { garageSigner, signed, type SignFrom } from '../domain/signature';
import { queueWa } from './waOutbox';
import { resolveSupplierWa } from './supplierWa';
import { getSettings } from './settings';
import { wholeTable } from './tableCache';

/*
 * The price book (v0.91.7, the owner: «автосбор цен и автоформирование прайс-листов исходя из ответов поставщиков… записывать
 * цены каждой детали с маркой и моделью авто и с VIN и так наращивать знания»): every offer of a job's line — read off a
 * supplier's WhatsApp answer (services/waAsk.ts, by the rules or the AI) or typed on the line — kept as a record of its own
 * (\`priceBook\`, synced as any table), with the car it was for. A line or a job deleted later — its prices stay.
 */

/** A line's offers into the book (each record once; a price said again the same — not written again). */
export async function notePrices(itemId: string): Promise<number> {
  const item = await db.items.get(itemId);
  if (!item?.offers?.length || item.kind !== 'part') return 0;
  const order = await db.orders.get(item.orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const now = nowIso();
  const points = pointsOf(item, order, vehicle, now);
  if (!points.length) return 0;
  return db.transaction('rw', db.priceBook, async () => {
    const had = await db.priceBook.bulkGet(points.map((p) => p.id));
    const put: PricePoint[] = [];
    points.forEach((p, k) => {
      const was = had[k];
      // Said before: its moment stays (the record is what was said then).
      if (was && samePoint(was, p)) return;
      put.push(was ? { ...p, at: was.at } : p);
    });
    if (put.length) await db.priceBook.bulkPut(put);
    return put.length;
  });
}

const FILLED = 'mygarage.priceBook.filled';
let filling: Promise<number> | undefined;

/**
 * Once on each device (v0.91.7): the offers already on the jobs' lines put into the book — what the suppliers said before
 * the book was there. Records written by two devices are the same records (the offer's id).
 */
export function fillPriceBook(): Promise<number> {
  if (globalThis.localStorage?.getItem(FILLED) === '1') return Promise.resolve(0);
  filling ??= (async () => {
    const items = await db.items.filter((i) => i.kind === 'part' && !!i.offers?.some((o) => !!o.supplierId)).toArray();
    let n = 0;
    for (const i of items) n += await notePrices(i.id);
    globalThis.localStorage?.setItem(FILLED, '1');
    return n;
  })().finally(() => (filling = undefined));
  return filling;
}

export interface PriceBook {
  groups: PriceGroup[];
  makes: { make: string; n: number }[];
  suppliers: Map<string, Supplier>;
  total: number;
}

/** The book as the screen shows it: by part, the makes it has, the suppliers by id. */
export async function loadPriceBook(opts: { query?: string; make?: string } = {}): Promise<PriceBook> {
  // v1.65: kept in memory until they change (services/tableCache.ts) — read whole after every part added, thousands of records
  const [points, sups] = await Promise.all([wholeTable(db.priceBook), wholeTable(db.suppliers)]);
  return { groups: groupPrices(points, opts), makes: bookMakes(points), suppliers: new Map(sups.map((s) => [s.id, s])), total: points.length };
}

/** The prices said before for this line (its «+ Цена»): the same part — this car, its model, its make first. */
export async function priceHintsFor(itemId: string): Promise<{ hints: PriceHint[]; suppliers: Map<string, Supplier> }> {
  const item = await db.items.get(itemId);
  if (!item || item.kind !== 'part') return { hints: [], suppliers: new Map() };
  const order = await db.orders.get(item.orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const part = lineName((item.titleEn || item.titleRu || '').trim());
  if (!part) return { hints: [], suppliers: new Map() };
  const [points, sups] = await Promise.all([wholeTable(db.priceBook), wholeTable(db.suppliers)]);
  // The very part (v1.06.1: 0.9 — «BRACKET ASSY-ENGINE MTG» is a piece of a mount, not one), no work's price; six at most.
  const hints = priceHints(points.filter((p) => !p.service), { part, make: vehicle?.make, model: vehicle?.model, vin: vehicle?.vin, itemId, partNumber: item.partNumber }, 6, 0.9);
  return { hints, suppliers: new Map(sups.map((s) => [s.id, s])) };
}

/** A purchase of the part before (v1.98, note #87): the price, and where it is from — a supplier's paper invoice or a job. */
export interface Purchase {
  hint: PurchaseHint;
  /** Bought on a paper invoice of the supplier: its photo and number. */
  paper?: { id: string; mediaId: string; no?: string; date?: string };
  /** Bought for a job: its number. */
  job?: { id: string; number: number };
}

/**
 * v1.98 (the owner's note #87: «другой вариант — из всех историй покупок, цены на такой же товар для такого же авто, раньше покупалось
 * у какого поставщика»): the line's part as the garage bought it before — its suppliers' paper invoices and the other jobs' lines
 * bought from a supplier — one row a supplier and kind, this car first (domain/priceBook.ts `purchaseHints`). Read when its tab opens.
 */
export async function purchasesFor(itemId: string): Promise<{ list: Purchase[]; suppliers: Map<string, Supplier> }> {
  const item = await db.items.get(itemId);
  const none = { list: [], suppliers: new Map<string, Supplier>() };
  if (!item || item.kind !== 'part') return none;
  const part = lineName((item.titleEn || item.titleRu || '').trim());
  if (!part) return none;
  const order = await db.orders.get(item.orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const [points, sups, lines] = await Promise.all([wholeTable(db.priceBook), wholeTable(db.suppliers), db.items.where('supplierId').above('').toArray()]);
  // the other jobs' bought lines, each with its car
  const theirs = lines.filter((i) => i.orderId !== item.orderId && i.kind === 'part');
  const orders = (await db.orders.bulkGet([...new Set(theirs.map((i) => i.orderId))])).filter((o): o is Order => !!o);
  const cars = new Map((await db.vehicles.bulkGet([...new Set(orders.map((o) => o.vehicleId))])).filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  const jobOf = new Map(orders.map((o) => [o.id, o]));
  const bought = theirs.flatMap((i) => {
    const o = jobOf.get(i.orderId);
    if (!o) return [];
    const v = cars.get(o.vehicleId);
    const p = boughtLinePoint(i, v ? { make: v.make, model: v.model, vin: v.vin } : undefined);
    return p ? [p] : [];
  });
  const hints = purchaseHints([...points.filter((p) => p.via === 'paper'), ...bought], { part, make: vehicle?.make, model: vehicle?.model, vin: vehicle?.vin, itemId, partNumber: item.partNumber });
  const paperIds = [...new Set(hints.map((h) => h.point.paper).filter((x): x is string => !!x))];
  const papers = new Map((await db.papers.bulkGet(paperIds)).filter((p): p is SupplierPaper => !!p).map((p) => [p.id, p]));
  const list = hints.map((hint): Purchase => {
    const paper = hint.point.paper ? papers.get(hint.point.paper) : undefined;
    const job = hint.point.orderId ? jobOf.get(hint.point.orderId) : undefined;
    return {
      hint,
      ...(paper ? { paper: { id: paper.id, mediaId: paper.mediaId, ...(paper.invoiceNo ?? hint.point.invoiceNo ? { no: paper.invoiceNo ?? hint.point.invoiceNo } : {}), ...(paper.date ? { date: paper.date } : {}) } } : {}),
      ...(job ? { job: { id: job.id, number: job.number } } : {}),
    };
  });
  return { list, suppliers: new Map(sups.map((s) => [s.id, s])) };
}

/**
 * v1.05.1 (the owner: «если тот же автомобиль, та же деталь — подсказывать: ты покупал у этого поставщика за такую цену»): the
 * job's parts with no cost yet that the garage bought before for this very car's model (or this VIN) — a supplier's paper
 * invoice's price, the latest: who, for how much, when. Shown under the line.
 */
export async function boughtBeforeFor(orderId: string): Promise<Map<string, { supplier: string; supplierId: string; fils: number; at: string }>> {
  const out = new Map<string, { supplier: string; supplierId: string; fils: number; at: string }>();
  const order = await db.orders.get(orderId);
  if (!order) return out;
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter(
    (i) => i.kind === 'part' && i.costPriceFils === undefined && (!i.procurementStatus || i.procurementStatus === 'needed') && !i.customerSupplied,
  );
  if (!items.length) return out;
  const points = await db.priceBook.where('id').startsWith('paper:').toArray();
  if (!points.length) return out;
  const [vehicle, sups] = await Promise.all([db.vehicles.get(order.vehicleId), db.suppliers.toArray()]);
  if (!vehicle?.model && !vehicle?.vin) return out;
  const names = new Map(sups.map((s) => [s.id, s.name]));
  for (const i of items) {
    const part = lineName((i.titleEn || i.titleRu || '').trim());
    if (!part) continue;
    const near = priceHints(points, { part, make: vehicle.make, model: vehicle.model, vin: vehicle.vin, itemId: i.id }, 5).filter((h) => h.near >= 2 && h.point.supplierId);
    const best = near.sort((a, b) => b.point.at.localeCompare(a.point.at))[0];
    if (best) out.set(i.id, { supplier: names.get(best.point.supplierId!) ?? '', supplierId: best.point.supplierId!, fils: best.point.costFils!, at: best.point.at });
  }
  return out;
}

/* ---------- Prices from the history on a job (v1.06) ---------- */

/** A price of the history offered on a job's line: who, for how much (one piece, without VAT), when, how near its car is. */
export interface HistoryOffer {
  id: string;
  supplierId: string;
  supplier: string;
  fils: number;
  at: string;
  /** 3 — this VIN, 2 — the same model, 1 — the same make. */
  near: number;
  /** Bought (a paper invoice) — else a supplier's word on another job. */
  bought: boolean;
  /** The line as the invoice printed it. */
  name?: string;
  /** The car it was bought for («Toyota Hiace»), as said. */
  car?: string;
  /** v1.07: its part number; `byNumber` — found by the line's own number. */
  pn?: string;
  byNumber?: true;
  kind: PricePoint['kind'];
  brand?: string;
}

/** The job's lines a history price may go on: parts drafts still to buy, without a cost of their own. */
const open = (i: OrderItem) => i.kind === 'part' && i.approvalState === 'draft' && !i.customerSupplied && (!i.procurementStatus || i.procurementStatus === 'needed');

/**
 * Each part of the job still to price (no cost, or the one the history put) and what the garage paid or was told for it for
 * this car before — at most three, this model first, bought before told (domain/priceBook.ts `historyOffers`); `best` — the one
 * «Цены из истории» takes (this very car's model).
 */
export async function historyOffersFor(orderId: string): Promise<Map<string, { offers: HistoryOffer[]; best?: string }>> {
  const out = new Map<string, { offers: HistoryOffer[]; best?: string }>();
  const order = await db.orders.get(orderId);
  if (!order) return out;
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => open(i) && (i.costPriceFils === undefined || !!i.costFrom));
  if (!items.length) return out;
  const vehicle = await db.vehicles.get(order.vehicleId);
  const numbered = items.some((i) => !!i.partNumber?.trim());
  if (!vehicle?.make && !vehicle?.vin && !numbered) return out;
  const [points, sups] = await Promise.all([wholeTable(db.priceBook), wholeTable(db.suppliers)]);
  if (!points.length) return out;
  const names = new Map(sups.map((s) => [s.id, s.name]));
  for (const i of items) {
    const part = lineName((i.titleEn || i.titleRu || '').trim());
    if (!part) continue;
    const hints = historyOffers(points, { part, make: vehicle?.make, model: vehicle?.model, vin: vehicle?.vin, itemId: i.id, partNumber: i.partNumber }, 3);
    if (!hints.length) continue;
    const best = historyBest(hints);
    out.set(i.id, {
      offers: hints.map(({ point: p, near }) => ({ id: p.id, supplierId: p.supplierId!, supplier: names.get(p.supplierId!) ?? '', fils: p.costFils!, at: p.at, near, bought: p.via === 'paper', ...(p.name ? { name: p.name } : {}), ...(p.make ? { car: [p.make, p.model].filter(Boolean).join(' ') } : {}), ...(p.partNumber ? { pn: p.partNumber } : {}), ...(near === 4 ? { byNumber: true as const } : {}), kind: p.kind, ...(p.brand ? { brand: p.brand } : {}) })),
      ...(best ? { best: best.point.id } : {}),
    });
  }
  return out;
}

/** A line's cost from one price of the history (a tap on it): what the line had, for «Отменить». */
export async function takeHistoryPrice(itemId: string, pointId: string): Promise<Partial<OrderItem> | undefined> {
  const [item, point, settings] = await Promise.all([db.items.get(itemId), db.priceBook.get(pointId), getSettings()]);
  if (!item || !point || point.costFils === undefined || !open(item)) return undefined;
  const before = historyBefore(item);
  await updateItem(itemId, historyPatch(item, point, settings));
  return before;
}

/**
 * v1.138: a draft part's ready price taken (a tap on its row, domain/readyPrice.ts) — and, made of a shop's offer, its cost and the shop.
 * What the line had, for «Отменить».
 */
export async function takeReadyPrice(itemId: string): Promise<Partial<OrderItem> | undefined> {
  const [item, settings] = await Promise.all([db.items.get(itemId), getSettings()]);
  const ready = item && readyPrice(item, settings, waAutoOf(settings.waAuto).ask.prefer);
  if (!item || !ready) return undefined;
  const o = ready.offer;
  const who = o?.supplierId ? (await db.suppliers.get(o.supplierId))?.name : undefined;
  const { unitPriceFils } = ready.price;
  await updateItem(itemId, {
    ...ready.price,
    ...(o ? { costPriceFils: ready.costFils, supplierId: o.supplierId, costAi: o.ai ? true : undefined, costBy: { offer: o.id, fils: ready.costFils, price: unitPriceFils, kind: o.kind, ...(who ? { who } : {}) } } : {}),
    // the cost put by a shop's answer or the history keeps saying whose it is — the price is by it now
    ...(!o && item.costBy?.fils === ready.costFils ? { costBy: { ...item.costBy, price: unitPriceFils } } : {}),
    ...(!o && item.costFrom?.fils === ready.costFils ? { costFrom: { ...item.costFrom, price: unitPriceFils } } : {}),
  });
  return historyBefore(item);
}

/**
 * «Цены из истории» (the owner's dream: the parts written down after the diagnosis, their prices from what the garage paid
 * for the same part for the same car — the quote to the customer without waiting for the suppliers): every part of the job
 * without a cost that has one bought (or told) for this very car — its newest. What each line had, for «Отменить».
 */
export async function priceFromHistory(orderId: string): Promise<Map<string, Partial<OrderItem>>> {
  const offers = await historyOffersFor(orderId);
  const before = new Map<string, Partial<OrderItem>>();
  for (const [itemId, o] of offers) {
    const item = await db.items.get(itemId);
    if (!o.best || !item || item.costPriceFils !== undefined) continue;
    const had = await takeHistoryPrice(itemId, o.best);
    if (had) before.set(itemId, had);
  }
  return before;
}

/** «Отменить»: the lines as they were (only those the history's price is still on). */
export async function undoHistoryPrices(before: Map<string, Partial<OrderItem>>): Promise<void> {
  for (const [id, had] of before) {
    const now = await db.items.get(id);
    if (!now?.costFrom) continue;
    await updateItem(id, had);
  }
}

let sales: { key: string; at: number; points: PricePoint[] } | undefined;
/** How long the other jobs' prices are kept when no line or job was added or taken off (as the labour's history). */
const SALES_MS = 5 * 60_000;

/**
 * What the garage bought and sold on its other jobs, as prices (v1.134). Kept as the labour's history is (services/labourLine.ts): this
 * job's own lines do not count in what «changed» — each part added to it would read every line, job and car of the garage again.
 */
async function otherJobsPrices(orderId: string, s: MarkupSettings): Promise<PricePoint[]> {
  const [allLines, allJobs, own] = await Promise.all([db.items.count(), db.orders.count(), db.items.where('orderId').equals(orderId).count()]);
  const key = `${db.name}|${orderId}|${allLines - own}|${allJobs}|${s.partMarkup ?? ''}`;
  if (sales && sales.key === key && Date.now() - sales.at < SALES_MS) return sales.points;
  const [lines, orders, vehicles] = await Promise.all([wholeTable(db.items), wholeTable(db.orders), wholeTable(db.vehicles)]);
  const jobs = new Map(orders.map((o) => [o.id, o]));
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const points: PricePoint[] = [];
  for (const i of lines) {
    if (i.kind !== 'part' || i.orderId === orderId) continue;
    const o = jobs.get(i.orderId);
    if (!o || o.stage === 'cancelled') continue;
    const v = cars.get(o.vehicleId);
    // Bought — its cost; else what the customer agreed to: one line, one price.
    const p = boughtLinePoint(i, v) ?? soldPoint(i, v, o.arrivedAt ?? o.createdAt, s);
    if (p) points.push(p);
  }
  sales = { key, at: Date.now(), points };
  return points;
}

/**
 * v1.134 (the owner: «чтобы цены деталей предварительно вставились примерные, но из тщательного анализа историй цен»): the job's parts
 * without a price — about what each will be to the customer, by everything the garage bought, was told and sold of it (domain/roughPrice.ts).
 * Read for the screen only: nothing is written.
 */
export async function roughPricesFor(orderId: string): Promise<Map<string, RoughSale>> {
  const out = new Map<string, RoughSale>();
  const order = await db.orders.get(orderId);
  if (!order) return out;
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter(wantsRough);
  if (!items.length) return out;
  const [car, settings, book] = await Promise.all([db.vehicles.get(order.vehicleId), getSettings(), wholeTable(db.priceBook)]);
  const points = [...book.filter((p) => !!p.supplierId && !p.service && p.orderId !== orderId), ...(await otherJobsPrices(orderId, settings))];
  const now = Date.now();
  for (const i of items) {
    const part = lineName((i.titleEn || i.titleRu || '').trim());
    const rough = part ? roughPrice(points, { part, make: car?.make, model: car?.model, vin: car?.vin, itemId: i.id, partNumber: i.partNumber }, now) : undefined;
    if (rough) out.set(i.id, roughSale(i, rough, settings));
  }
  return out;
}

/* ---------- The parts bought, searched (v1.06) ---------- */

/**
 * «Поставщики» searched by a part and a car (the owner: «передний бампер Toyota Land Cruiser… у этого поставщика уже куплена
 * была вот эта деталь для такого-то автомобиля… и заново могу запрос дать ему»): the car read off the words (domain/papers.ts
 * `carsOfLine`), the rest — the part, in either language; the invoices' lines that fit (domain/priceBook.ts `searchBought`).
 */
export async function searchBoughtParts(query: string): Promise<{ hits: BoughtHit[]; suppliers: Map<string, Supplier>; papers: Map<string, BoughtPaper>; car?: { make?: string; model?: string }; byNumber?: boolean }> {
  const q = query.trim();
  if (q.length < 3) return { hits: [], suppliers: new Map(), papers: new Map() };
  // v1.07: a part number (copied from a catalogue) — every price kept with it, the invoices' first
  if (looksLikePn(q)) {
    const all = await db.priceBook.filter((p) => !!p.partNumber).toArray();
    const hits = searchByNumber(all, q);
    const [sups, papers] = await Promise.all([hits.length ? db.suppliers.bulkGet([...new Set(hits.map((h) => h.point.supplierId!))]) : ([] as (Supplier | undefined)[]), papersOf(hits)]);
    return { hits, suppliers: new Map(sups.filter((s): s is Supplier => !!s).map((s) => [s.id, s])), papers, byNumber: true };
  }
  const car = carsOfLine(q);
  const carWords = new Set(q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).filter((_, k) => car.words.includes(k)));
  const tokens = tokenize(q).filter((tk) => !carWords.has(tk) && !/^\d{4}$/.test(tk));
  const points = await db.priceBook.where('id').startsWith('paper:').toArray();
  const hits = searchBought(points, { tokens, car: car.make ? { make: car.make, model: car.model } : undefined });
  if (!hits.length) return { hits, suppliers: new Map(), papers: new Map() };
  const [sups, papers] = await Promise.all([db.suppliers.bulkGet([...new Set(hits.map((h) => h.point.supplierId!))]), papersOf(hits)]);
  return { hits, suppliers: new Map(sups.filter((s): s is Supplier => !!s).map((s) => [s.id, s])), papers, ...(car.make ? { car: { make: car.make, model: car.model } } : {}) };
}

/** The paper invoice a price was read off (v1.77: its photo — a tap on the line found opens it). */
export interface BoughtPaper {
  id: string;
  mediaId: string;
  date?: string;
}

/** The paper of a price of the book (`paper:<id>:<n>`, its `paper`). */
export const paperIdOf = (p: Pick<PricePoint, 'id' | 'via' | 'paper'>): string | undefined => (p.via === 'paper' ? (p.paper ?? (p.id.startsWith('paper:') ? p.id.split(':')[1] : undefined)) : undefined);

/** The papers the hits were read off, by id — those still kept with their photo. */
async function papersOf(hits: BoughtHit[]): Promise<Map<string, BoughtPaper>> {
  const ids = [...new Set(hits.map((h) => paperIdOf(h.point)).filter((x): x is string => !!x))];
  const papers = ids.length ? await db.papers.bulkGet(ids) : [];
  return new Map(papers.filter((p) => !!p?.mediaId).map((p) => [p!.id, { id: p!.id, mediaId: p!.mediaId, ...(p!.date ? { date: p!.date } : {}) }]));
}

/** The question to a supplier about a part bought from it before — its words as on the invoice, its number, the car. */
export function askAgainText(p: PricePoint, car?: { make?: string; model?: string }, from?: SignFrom): string {
  const forCar = [car?.make ?? p.make, car?.model ?? p.model].filter(Boolean).join(' ');
  const said = [p.invoiceNo ? `invoice ${p.invoiceNo}` : '', `${p.at.slice(5, 7)}/${p.at.slice(0, 4)}`, p.partNumber ? `part no. ${p.partNumber}` : ''].filter(Boolean).join(', ');
  return signed(`Salam! Do you have *${p.part}*${forCar ? ` for ${forCar}` : ''}?\nWe bought it from you before (${said}${p.name && p.name !== p.part ? `: ${p.name}` : ''}).\nPrice please.`, from);
}

/** Asked again through «Проверить и отправить» (seen and sent by the manager's tap — services/waConfirm.ts). */
export async function askAgain(p: PricePoint, car?: { make?: string; model?: string }): Promise<boolean> {
  const s = p.supplierId ? await db.suppliers.get(p.supplierId) : undefined;
  if (!s) return false;
  // v1.08: to its working WhatsApp (asked now when not known); none on it — not sent
  const t = await resolveSupplierWa(s.id);
  const to = t.to ?? (t.state === 'unknown' ? s.phone : undefined);
  if (!to) return false;
  const [r] = await queueWa([{ key: `askpart:${p.id}:${nowIso().slice(0, 10)}`, phone: to.replace(/\D/g, ''), parts: [{ text: askAgainText(p, car, garageSigner(await getSettings())) }], title: s.name }]);
  return !!r && r.state !== 'none';
}
