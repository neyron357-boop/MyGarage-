import { lineName } from './items';
import { expandToken, indexText, matchToken } from './search';
import { salePrice, type SaleSettings } from './markup';
import { pnKeys, pnMatch, samePn } from './partNumbers';
import { carWordsOf, partName, partSimilarity } from './partMatch';
import { orderKind } from './supplierOrder';
import type { Order, OrderItem, PricePoint, Vehicle } from './types';
import { catalogueMake } from './stockCars';

/*
 * The price book (v0.91.7, the owner: «автосбор цен и автоформирование прайс-листов исходя из ответов поставщиков — ИИ должен
 * мониторить ответы и записывать цены каждой детали с маркой и моделью авто и с VIN и так наращивать знания»). Pure: what a
 * line's offers are as records, the book by part, and the prices that fit a line of a job.
 */

/** A line's offers (those with a supplier) as the book's records — the car of its job with each. */
export function pointsOf(item: OrderItem, order: Pick<Order, 'id' | 'asks'> | undefined, vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'vin'> | undefined, now: string): PricePoint[] {
  const title = lineName((item.titleEn || item.titleRu || '').trim());
  if (!title || item.kind !== 'part') return [];
  // When each message was said (the request keeps its replies).
  const said = new Map<string, string>();
  for (const a of order?.asks ?? []) for (const r of a.replies ?? []) said.set(r.id, r.at);
  return (item.offers ?? [])
    .filter((o) => !!o.supplierId && (o.costFils !== undefined || o.na))
    .map((o) => ({
      id: o.id,
      part: title,
      ...(item.titleRu && item.titleEn ? { partRu: lineName(item.titleRu.trim()) } : {}),
      ...(vehicle?.make ? { make: vehicle.make } : {}),
      ...(vehicle?.model ? { model: vehicle.model } : {}),
      ...(vehicle?.year ? { year: vehicle.year } : {}),
      ...(vehicle?.vin ? { vin: vehicle.vin } : {}),
      supplierId: o.supplierId,
      ...(o.costFils !== undefined && !o.na ? { costFils: o.costFils } : {}),
      kind: o.kind,
      ...(o.brand ? { brand: o.brand } : {}),
      ...(o.na ? { na: true as const } : {}),
      ...(o.unsure ? { unsure: true as const } : {}),
      ...(o.ai ? { ai: true as const } : {}),
      via: o.msg ? ('wa' as const) : ('hand' as const),
      at: (o.msg && said.get(o.msg)) || now,
      orderId: item.orderId,
      itemId: item.id,
      updatedAt: now,
    }));
}

/** The same record, what matters of it: a price said again the same is not written again. */
export const samePoint = (a: PricePoint, b: PricePoint) =>
  a.part === b.part && a.costFils === b.costFils && a.kind === b.kind && a.brand === b.brand && !!a.na === !!b.na && a.supplierId === b.supplierId && a.make === b.make && a.model === b.model && a.vin === b.vin;

export interface PriceGroup {
  part: string;
  partRu?: string;
  /** Its prices, the newest first. */
  points: PricePoint[];
  /** The lowest price said (not «not available»). */
  best?: PricePoint;
  /** v1.140: what it usually costs — the middle one of its prices (a real one), not the lowest: one misread price was the part's price. */
  usual?: number;
  makes: string[];
  suppliers: number;
  last: string;
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

/**
 * The book by part, the most recently priced first. `query` — the part's words, a make, a model, a VIN or a brand; `make`
 * — only the prices said for that make.
 */
export function groupPrices(points: PricePoint[], opts: { query?: string; make?: string } = {}): PriceGroup[] {
  const q = fold(opts.query?.trim() ?? '');
  const words = q.split(/\s+/).filter(Boolean);
  const by = new Map<string, PricePoint[]>();
  for (const p of points) {
    if (opts.make && (!p.make || catalogueMake(p.make) !== catalogueMake(opts.make))) continue;
    if (words.length) {
      // v1.07: its part's number too, as written and by its letters and digits («90210-AB123» found by «90210AB123»)
      const hay = fold(`${p.part} ${p.partRu ?? ''} ${p.make ?? ''} ${p.make ? catalogueMake(p.make) : ''} ${p.model ?? ''} ${p.vin ?? ''} ${p.brand ?? ''} ${p.partNumber ?? ''} ${pnKeys(p.partNumber).join(' ')} ${p.name ?? ''}`);
      if (!words.every((w) => hay.includes(w))) continue;
    }
    by.set(p.part, [...(by.get(p.part) ?? []), p]);
  }
  const out: PriceGroup[] = [];
  for (const [part, list] of by) {
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at));
    const priced = sorted.filter((p) => p.costFils !== undefined && !p.na);
    const best = priced.reduce<PricePoint | undefined>((m, p) => (!m || p.costFils! < m.costFils! ? p : m), undefined);
    out.push({
      part,
      partRu: sorted.find((p) => p.partRu)?.partRu,
      points: sorted,
      best,
      usual: usualPrice(priced.map((p) => p.costFils!)),
      makes: [...new Set(sorted.flatMap((p) => (p.make ? [catalogueMake(p.make)] : [])))],
      suppliers: new Set(sorted.map((p) => p.supplierId)).size,
      last: sorted[0].at,
    });
  }
  return out.sort((a, b) => b.last.localeCompare(a.last) || a.part.localeCompare(b.part));
}

/** The middle price (of two middle ones — the higher). */
export function usualPrice(fils: number[]): number | undefined {
  return [...fils].sort((a, b) => a - b)[Math.floor(fils.length / 2)];
}

/** The makes the book has prices for, the most priced first — one make however it was written (v1.140). */
export function bookMakes(points: PricePoint[]): { make: string; n: number }[] {
  const n = new Map<string, number>();
  for (const p of points) if (p.make) n.set(catalogueMake(p.make), (n.get(catalogueMake(p.make)) ?? 0) + 1);
  return [...n.entries()].map(([make, k]) => ({ make, n: k })).sort((a, b) => b.n - a.n || a.make.localeCompare(b.make));
}

export interface PriceHint {
  point: PricePoint;
  /** How near it is: 4 — the line's own part number (v1.07), 3 — this VIN, 2 — the same model, 1 — the same make, 0 — another. */
  near: number;
}

/**
 * The prices said before for a line of a job (its «+ Цена»): the same part (by what its name says — domain/partMatch.ts),
 * this car first, then the same model, the same make, any; the newest first within; «not available» left out; one per
 * supplier and kind (its latest). At most `limit`.
 */
/** A paper's line fits several models («RIO/ACCENT/VELOSTR», v1.05.2): this car's among them. */
const fitsCar = (p: PricePoint, line: { make?: string; model?: string }) => !!line.make && !!line.model && !!p.fits?.some((f) => f.trim().toLowerCase() === `${line.make} ${line.model}`.trim().toLowerCase());
const fitsMake = (p: PricePoint, line: { make?: string }) => !!line.make && !!p.fits?.some((f) => f.toLowerCase().startsWith(`${line.make!.toLowerCase()} `));

export function priceHints(points: PricePoint[], line: PricedLine, limit = 5, minSim = 0.85): PriceHint[] {
  const fit = matchPrices(points, line, minSim);
  const seen = new Set<string>();
  const out: PriceHint[] = [];
  for (const h of fit) {
    const key = `${h.point.supplierId}|${h.point.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/** A job's line its prices are looked for: the part as named, its car, its own number. */
export interface PricedLine {
  part: string;
  make?: string;
  model?: string;
  vin?: string;
  itemId?: string;
  partNumber?: string;
}

/**
 * Every price of this part the book has (not only one per supplier): the same part by what its name says (`minSim`) or by its own
 * number, its car's nearness (`PriceHint.near`), another make's never (when the car is known); the nearest first, the newest within.
 */
export function matchPrices(points: PricePoint[], line: PricedLine, minSim = 0.85): PriceHint[] {
  const cars = new Set(carWordsOf(line.make, line.model));
  const me = partName(line.part, cars);
  const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  // (v1.140: one make however it was written — «MERCEDES» is Mercedes-Benz)
  const sameMake = (a?: string, b?: string) => !!a && !!b && catalogueMake(a.trim()).toLowerCase() === catalogueMake(b.trim()).toLowerCase();
  const fit = points
    .filter((p) => p.itemId !== line.itemId && !p.na && p.costFils !== undefined)
    // v1.07: the same part's number — the very part, whatever it was called and whatever car (4, before all)
    .map((p) => ({ p, num: samePn(line.partNumber, p.partNumber), sim: p.part === lineName(line.part) ? 1 : partSimilarity(me, partName(p.part, cars)) }))
    .filter((x) => x.num || x.sim >= minSim)
    .map(({ p, num }) => ({ point: p, near: num ? 4 : line.vin && p.vin === line.vin ? 3 : (same(p.model, line.model) && sameMake(p.make, line.make)) || fitsCar(p, line) ? 2 : sameMake(p.make, line.make) || fitsMake(p, line) ? 1 : 0 }))
    // Another make's part is another part (a Toyota's pads are not a Nissan's): only when the car is not known.
    .filter((h) => !line.make || h.near > 0 || !h.point.make);
  return fit.sort((a, b) => b.near - a.near || b.point.at.localeCompare(a.point.at));
}

/** A supplier's purchases of the part (one kind): the nearest and newest, how many times. */
export interface PurchaseHint extends PriceHint {
  times: number;
}

/**
 * v1.98 (the owner's note #87: «два варианта: актуальные из чатов при запросе, а другой — из всех историй покупок, цены на такой
 * же товар для такого же авто, раньше покупалось у какого поставщика»): what the garage bought of this part before — its suppliers'
 * paper invoices and the jobs' bought lines (`points`, all bought) — one row a supplier and kind: its car's nearness first (this
 * number, this VIN, the model, the make, any), the newest within, and how many times it was bought so (for a car as near).
 */
export function purchaseHints(points: PricePoint[], line: PricedLine, limit = 30): PurchaseHint[] {
  // the very part (0.9 — «TAIL LIGHT COVER» is a piece of a «TAIL LIGHT»: another price), no work's price
  const all = matchPrices(
    points.filter((p) => !!p.supplierId && !p.service),
    line,
    0.9,
  );
  const rows = new Map<string, PurchaseHint>();
  for (const h of all) {
    const k = `${h.point.supplierId}|${h.point.kind}`;
    const was = rows.get(k);
    // bought so for a car as near as the row's (for this model — not counting the make's other models)
    if (was) was.times += h.near === was.near ? 1 : 0;
    else rows.set(k, { ...h, times: 1 });
  }
  return [...rows.values()].slice(0, limit);
}

/** Bought from a supplier on a job: ordered, on its way, here, fitted or done — not refused, sent back, the customer's or our shelf's. */
const BOUGHT_STATES = new Set(['ordered', 'in_transit', 'received', 'installed']);

/** A part bought from a shop on a job (v1.166: its price known or not — it was ordered). */
export const isBought = (i: OrderItem): boolean =>
  i.kind === 'part' && !!i.supplierId && !i.customerSupplied && !i.fromStock && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && (!!i.done || BOUGHT_STATES.has(i.procurementStatus ?? 'needed'));

/**
 * A job's line bought from a supplier as a price of the book (v1.98, note #87): its seller, its cost (one piece, without VAT), the
 * kind its description says (else the kind of the offer it was bought by — domain/supplierOrder.ts `orderKind`), when it was ordered
 * (else came, else the line was made), its car. None — not a purchase.
 */
export function boughtLinePoint(i: OrderItem, car: { make?: string; model?: string; vin?: string } | undefined): PricePoint | undefined {
  if (!isBought(i) || !(i.costPriceFils && i.costPriceFils > 0)) return undefined;
  const part = lineName((i.titleEn || i.titleRu || '').trim());
  if (!part) return undefined;
  const offer = (i.offers ?? []).find((o) => o.supplierId === i.supplierId && o.costFils === i.costPriceFils);
  const kind = orderKind(i, offer) as PricePoint['kind'] | undefined;
  const at = i.orderedAt ?? i.receivedAt ?? i.createdAt;
  const brand = i.brand?.trim() || offer?.brand;
  return {
    id: `job:${i.id}`,
    part,
    ...(car?.make ? { make: car.make } : {}),
    ...(car?.model ? { model: car.model } : {}),
    ...(car?.vin ? { vin: car.vin } : {}),
    supplierId: i.supplierId,
    costFils: i.costPriceFils,
    kind: kind ?? 'oem',
    ...(kind ? {} : { unsure: true as const }),
    ...(brand ? { brand } : {}),
    via: 'hand',
    at,
    orderId: i.orderId,
    itemId: i.id,
    ...(i.partNumber?.trim() ? { partNumber: i.partNumber.trim() } : {}),
    qty: i.qty,
    updatedAt: at,
  };
}

/* ---------- The garage's history at work (v1.06) ---------- */

/*
 * The owner (28/11, 428 invoices scanned, «ещё 1000–2000»): «во время того как сделали диагностику… записал все запчасти…
 * приложение уже выставляло цены из истории, где такая же деталь для такого же автомобиля уже закупалась… сделать смету и
 * сразу предоставить клиенту, не дождавшись ответа поставщиков»; «в мини-карточках деталей — те, что уже есть в истории, с
 * ценами по выбору… цена сама выставлялась в цене закупки».
 */

/** What was bought: a paper invoice's line — a purchase, surer than a supplier's word. */
const bought = (p: PricePoint) => p.via === 'paper';

/**
 * The prices of this part for this car the garage knows (a line of a job): a known car only — this VIN or the same model (or
 * a model the paper's line fits) — 2 and up, the same make — 1 (a part of a car not said is no price for this one); bought
 * before told, the newest first within; one per supplier and kind; no service's line. At most `limit`.
 */
export function historyOffers(points: PricePoint[], line: { part: string; make?: string; model?: string; vin?: string; itemId?: string; partNumber?: string }, limit = 3): PriceHint[] {
  if (!line.make && !line.vin && !line.partNumber) return [];
  return priceHints(
    points.filter((p) => !!p.supplierId && !p.service),
    line,
    40,
    // the very part (0.85 is a piece of another — «TAIL LIGHT COVER» for «TAIL LIGHT»: another price)
    0.9,
  )
    .filter((h) => h.near >= 1)
    .sort((a, b) => b.near - a.near || Number(bought(b.point)) - Number(bought(a.point)) || b.point.at.localeCompare(a.point.at))
    .slice(0, limit);
}

/** The one taken by itself («Цены из истории»): bought for this very car (its model, its VIN) — the newest; told — only if none was bought. */
export function historyBest(offers: PriceHint[]): PriceHint | undefined {
  return offers.filter((h) => h.near >= 2).sort((a, b) => Number(bought(b.point)) - Number(bought(a.point)) || b.point.at.localeCompare(a.point.at))[0];
}

export interface BoughtHit {
  point: PricePoint;
  /** How near its car is to the one searched: 2 — the model, 1 — the make, 0 — none named (or the paper said none). */
  near: number;
}

/**
 * The parts bought before, searched (v1.06, the owner: «в поиске поставщиков… любую запчасть из истории инвойсов… передний
 * бампер Toyota Land Cruiser… у этого поставщика уже куплена была вот эта деталь для такого-то автомобиля»): the paper invoices'
 * lines whose part has every word searched that is not the car's (in either language, through the garage's dictionary —
 * domain/search.ts), for the car named (`car` — its make, its model) — the same model first, the same make, then those whose
 * paper named no car; another make's — never. The newest first; one per supplier, part and model.
 */
export function searchBought(points: PricePoint[], words: { tokens: string[]; car?: { make?: string; model?: string } }, limit = 40): BoughtHit[] {
  const terms = words.tokens.map((tk) => ({ tk, terms: expandToken(tk) }));
  const make = words.car?.make?.toLowerCase();
  const model = words.car?.model?.toLowerCase();
  if (!terms.length && !make) return [];
  const hits: BoughtHit[] = [];
  for (const p of points) {
    if (!bought(p) || !p.supplierId || p.service || p.costFils === undefined) continue;
    let near = 0;
    if (make) {
      const pm = p.make?.toLowerCase();
      const fitMake = !!p.fits?.some((f) => f.toLowerCase().startsWith(`${make} `));
      const fitModel = !!model && (p.model?.toLowerCase() === model || !!p.fits?.some((f) => f.toLowerCase() === `${make} ${model}`));
      // another make's part is another part
      if (pm && pm !== make && !fitMake) continue;
      // the paper named no car — 0; the model searched — 2; only a make searched — every line of it; another model of it — 1
      near = !pm && !fitMake ? 0 : fitModel || !model ? 2 : 1;
    }
    if (terms.length) {
      const x = indexText(`${p.part} ${p.partRu ?? ''} ${p.name ?? ''} ${p.partNumber ?? ''} ${pnKeys(p.partNumber).join(' ')}`);
      if (!terms.every(({ tk, terms }) => matchToken(tk, terms, x) || pnMatch(tk, p.partNumber) >= 2)) continue;
    }
    hits.push({ point: p, near });
  }
  hits.sort((a, b) => b.near - a.near || b.point.at.localeCompare(a.point.at));
  const seen = new Set<string>();
  const out: BoughtHit[] = [];
  for (const h of hits) {
    const k = `${h.point.supplierId}|${h.point.part}|${h.point.model ?? ''}|${h.point.kind}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * A line's cost from the history (`historyOffers`): the cost (one piece, without VAT, as a cost is typed), its supplier, and —
 * on a draft without a customer's price, or with the one the history put — the customer's price by the garage's markup
 * (`withMarkup`, in the line's VAT mode, as «+ Цена» counts it). The AI's and the answers' marks go: the history set it.
 */
export function historyPatch(item: Pick<OrderItem, 'approvalState' | 'unitPriceFils' | 'unitGrossFils' | 'vatRateBp' | 'costFrom'> & Partial<Pick<OrderItem, 'qty' | 'partNumber' | 'supplierId' | 'purchaseVatFils'>>, point: Pick<PricePoint, 'id' | 'costFils' | 'supplierId' | 'at'> & { partNumber?: string }, s: SaleSettings): Partial<OrderItem> {
  const fils = point.costFils ?? 0;
  const from: NonNullable<OrderItem['costFrom']> = { point: point.id, fils, at: point.at, ...(point.supplierId ? { supplierId: point.supplierId } : {}) };
  const patch: Partial<OrderItem> = { costPriceFils: fils, supplierId: point.supplierId, costAi: undefined, costBy: undefined };
  // (v1.113: «без VAT» was the other shop's)
  if (item.purchaseVatFils === 0 && item.supplierId && item.supplierId !== point.supplierId) patch.purchaseVatFils = undefined;
  const byHistory = item.costFrom?.price !== undefined && item.unitPriceFils === item.costFrom.price;
  if (item.approvalState === 'draft' && (!item.unitPriceFils || byHistory)) {
    Object.assign(patch, salePrice(fils, item, s));
    from.price = patch.unitPriceFils;
  }
  patch.costFrom = from;
  // v1.07: the part's number as the invoice said it, on a line that has none (the next request, the next search find it)
  if (!item.partNumber?.trim() && point.partNumber) patch.partNumber = point.partNumber;
  return patch;
}

/**
 * A price of the history taken in «+ Цена» (v1.62: the history's panel under the job's line is gone — its prices are in the sheet):
 * what the panel's tap wrote besides the cost — the supplier it came from, where the cost came from, the part's number on a line
 * without one. The customer's price is the sheet's own (typed, or the markup's there).
 */
export function historyPick(item: Pick<OrderItem, 'partNumber' | 'supplierId'>, point: Pick<PricePoint, 'id' | 'costFils' | 'supplierId' | 'at'> & { partNumber?: string }): Partial<OrderItem> {
  return {
    ...(point.supplierId ? { supplierId: point.supplierId } : {}),
    costFrom: { point: point.id, fils: point.costFils ?? 0, at: point.at, ...(point.supplierId ? { supplierId: point.supplierId } : {}) },
    costAi: undefined,
    costBy: undefined,
    ...(!item.partNumber?.trim() && point.partNumber ? { partNumber: point.partNumber } : {}),
  };
}

/** What a line had of what `historyPatch` writes — put back by «Отменить». */
export const historyBefore = (i: OrderItem): Partial<OrderItem> => ({
  partNumber: i.partNumber,
  costPriceFils: i.costPriceFils,
  purchaseVatFils: i.purchaseVatFils,
  supplierId: i.supplierId,
  unitPriceFils: i.unitPriceFils,
  unitGrossFils: i.unitGrossFils,
  costAi: i.costAi,
  costBy: i.costBy,
  costFrom: i.costFrom,
});

/**
 * A part number searched (v1.07, the owner: «в каталогах номер появляется — скопировал, вбил в поиск у себя в приложении и находил по
 * номерам»): the prices kept with that number — the same first, then those beginning with it (a seller's tail), then one inside
 * the other; bought (an invoice) before told; the newest first; one per supplier, number and kind.
 */
export function searchByNumber(points: PricePoint[], query: string, limit = 40): BoughtHit[] {
  const hits = points
    .filter((p) => !!p.supplierId && !p.service && !p.na && p.costFils !== undefined && !!p.partNumber)
    .map((p) => ({ point: p, near: pnMatch(query, p.partNumber) }))
    .filter((h) => h.near > 0)
    .sort((a, b) => b.near - a.near || Number(b.point.via === 'paper') - Number(a.point.via === 'paper') || b.point.at.localeCompare(a.point.at));
  const seen = new Set<string>();
  const out: BoughtHit[] = [];
  for (const h of hits) {
    const k = `${h.point.supplierId}|${pnKeys(h.point.partNumber)[0] ?? ''}|${h.point.kind}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}
