import { itemAmounts, lineName } from './items';
import { withMarkup } from './money';
import { matchPrices, type PricedLine } from './priceBook';
import { enteredPrice, priceFromEntered, vatModeOf } from './vat';
import type { OrderItem, PricePoint } from './types';

/*
 * A part's rough price (v1.134, the owner: «чтобы цены деталей предварительно вставились примерные, но из тщательного анализа историй
 * цен деталей»): «≈ 240» on a line that has no price yet, while the suppliers are asked. Out of everything the garage knows of the part
 * for this car's make: bought (papers, jobs), told by suppliers, sold to customers (the markup taken off).
 *
 * Only a guide, never a price: it is counted for the screen and kept nowhere — not in the quote, the invoice, a total or a message.
 * Replayed on the garage's own jobs (29/12/2026, each line by what was known before it): a quarter of the lines get one; 57 % of those
 * within 25 % of the price that came, one in seven twice off. Hence the rules below: nothing is said when the prices disagree or are too few.
 */

/** The prices' middle half may differ this much (dearest ÷ cheapest): wider — originals beside copies, other pieces: no one price. */
export const ROUGH_SPREAD = 1.6;
/** So many jobs or papers must have priced it when none is of this very model. */
export const ROUGH_MIN = 3;
/** A price counts half after a year. */
const HALF_DAYS = 365;
/** A price's weight by its car's nearness (`PriceHint.near`): the make · the model · this VIN · the same part number. */
const NEAR_WEIGHT = [0, 1, 4, 8, 10];
const DAY = 86_400_000;
/** Whose price a sale's is: no supplier's. */
const SOLD = 'sold';

export interface RoughPrice {
  /** What one costs the garage, about (fils, without VAT). */
  costFils: number;
  /** Between what the middle half of the prices lie. */
  loFils: number;
  hiFils: number;
}

/** The value below which `q` of the weight lies. */
function weighted(xs: { v: number; w: number }[], q: number): number {
  const all = xs.reduce((n, x) => n + x.w, 0);
  let sum = 0;
  for (const x of xs) {
    sum += x.w;
    if (sum >= all * q) return x.v;
  }
  return xs[xs.length - 1].v;
}

/** The job or the paper a price is of. */
const sourceOf = (p: PricePoint) => p.orderId || p.paper || p.id;

/** The rough price of a line by the garage's prices (`points`: bought, told, sold — `soldPoint`); none — not enough is known. */
export function roughPrice(points: PricePoint[], line: PricedLine, now: number): RoughPrice | undefined {
  if (!line.make && !line.vin && !line.partNumber) return undefined;
  const said: PricePoint[] = [];
  const paired = new Set<PricePoint>();
  const near = matchPrices(points, line, 0.9).filter((h) => {
    const p = h.point;
    if (h.near < 1 || p.service || !((p.costFils ?? 0) > 0)) return false;
    // A purchase said once: a paper's or a job's own repeats; a paper and one job's line of the same shop at the same cost.
    if (said.some((x) => x.costFils === p.costFils && sourceOf(x) === sourceOf(p))) return false;
    const pair = said.find((x) => !paired.has(x) && x.costFils === p.costFils && x.supplierId === p.supplierId && !x.orderId !== !p.orderId);
    if (pair) paired.add(pair).add(p);
    said.push(p);
    return !pair;
  });
  if (!near.length || (near[0].near < 2 && new Set(near.map((h) => sourceOf(h.point))).size < ROUGH_MIN)) return undefined;
  const xs = near.map((h) => ({ v: h.point.costFils!, w: NEAR_WEIGHT[h.near] * 0.5 ** (Math.max(0, now - (Date.parse(h.point.at) || 0)) / DAY / HALF_DAYS) })).sort((a, b) => a.v - b.v);
  const lo = weighted(xs, 0.25);
  const hi = weighted(xs, 0.75);
  if (hi / lo >= ROUGH_SPREAD) return undefined;
  return { costFils: weighted(xs, 0.5), loFils: lo, hiFils: hi };
}

/** A part sold on another job as a price of it: what the customer agreed to pay without VAT, the garage's markup taken off (a draft's price — nobody's yet). */
export function soldPoint(i: OrderItem, car: { make?: string; model?: string; vin?: string } | undefined, at: string, markupBp: number): PricePoint | undefined {
  if (i.kind !== 'part' || i.customerSupplied || !(i.unitPriceFils > 0) || i.approvalState !== 'approved' || i.unconfirmed) return undefined;
  const part = lineName((i.titleEn || i.titleRu || '').trim());
  if (!part) return undefined;
  return {
    id: `sold:${i.id}`,
    part,
    ...(car?.make ? { make: car.make } : {}),
    ...(car?.model ? { model: car.model } : {}),
    ...(car?.vin ? { vin: car.vin } : {}),
    supplierId: SOLD,
    costFils: Math.round((i.unitPriceFils * 10_000) / (10_000 + markupBp)),
    kind: 'aftermarket',
    unsure: true,
    via: 'hand',
    at,
    orderId: i.orderId,
    itemId: i.id,
    ...(i.partNumber?.trim() ? { partNumber: i.partNumber.trim() } : {}),
    updatedAt: at,
  };
}

/** A line that may show a rough price: a part still a draft, the garage buys it, no cost and no price on it. */
export const wantsRough = (i: OrderItem): boolean =>
  i.kind === 'part' && i.approvalState === 'draft' && !i.customerSupplied && !i.zeroByHand && !i.unitPriceFils && i.costPriceFils === undefined && (i.procurementStatus ?? 'needed') === 'needed';

/** To whole five dirhams: a guide has no fils. */
const five = (fils: number) => Math.max(500, Math.round(fils / 500) * 500);

export interface RoughSale {
  /** The customer's price of one, as the line's price is typed (with VAT in it or without). */
  entered: number;
  lo: number;
  hi: number;
  /** The line's sum with VAT, as its row says a price. */
  grossFils: number;
}

/** The rough price as the customer's, by the garage's markup, in the line's own VAT mode. */
export function roughSale(item: OrderItem, rough: RoughPrice, s: { defaultMarkupBp: number; vatRateBp: number; pricesIncludeVat: boolean }): RoughSale {
  const rate = item.vatRateBp || s.vatRateBp;
  const mode = vatModeOf(item, s.pricesIncludeVat);
  const sale = (cost: number) => five(enteredPrice({ unitPriceFils: withMarkup(cost, s.defaultMarkupBp) }, rate, mode));
  const entered = sale(rough.costFils);
  return { entered, lo: sale(rough.loFils), hi: sale(rough.hiFils), grossFils: itemAmounts({ ...item, ...priceFromEntered(entered, rate, mode) }).gross };
}
