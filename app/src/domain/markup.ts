import { enteredPrice, priceFromEntered, vatModeOf, type LinePrice, type VatMode } from './vat';
import { withMarkup } from './money';
import type { OrderItem } from './types';

/*
 * The customer's price of a part from its cost (v1.137, the owner, 30/12: «Ступени, ровно до 5 AED»): a cheap part carries more, a dear
 * one less — up to 50 AED 45 %, 50 to 200 — 20 %, dearer — 10 % (the settings' «Наценка на запчасти»), rounded to five dirhams as the
 * price is typed. One rule for every price the app puts by itself on a part: a shop's answer, the history, the shelf, the rough «≈»,
 * a cost typed in «+ Цена». A price typed by hand is never rounded or moved. Work done outside keeps the one markup (`defaultMarkupBp`).
 */

/** The dearest cost of the first and of the second step (fils). */
export const MARKUP_TO = [5_000, 20_000] as const;
/** The steps' markups, basis points. */
export const MARKUP_STEPS: [number, number, number] = [4500, 2000, 1000];

export interface MarkupSettings {
  partMarkup?: [number, number, number];
}
export type SaleSettings = MarkupSettings & { vatRateBp: number; pricesIncludeVat: boolean };

export function markupFor(costFils: number, s: MarkupSettings): number {
  const steps = s.partMarkup ?? MARKUP_STEPS;
  return costFils <= MARKUP_TO[0] ? steps[0] : costFils <= MARKUP_TO[1] ? steps[1] : steps[2];
}

const FIVE = 500;
/** To five dirhams — not to the cost or under it. A cheap piece of several (clips, bolts) — to a whole dirham: five for each would be the double. */
export function roundSale(fils: number, overFils = 0, qty = 1): number {
  const step = qty > 1 && fils < 1_000 ? 100 : FIVE;
  let out = Math.max(step, Math.round(fils / step) * step);
  while (out <= overFils) out += step;
  return out;
}

/** The price as it is typed in this mode, from the cost of one; `bp` — a markup picked instead of the steps'. */
export function saleInMode(costFils: number, rateBp: number, mode: VatMode, s: MarkupSettings, qty = 1, bp = markupFor(costFils, s)): number {
  const as = (net: number) => enteredPrice({ unitPriceFils: net }, rateBp, mode);
  return costFils > 0 ? roundSale(as(withMarkup(costFils, bp)), as(costFils), qty) : 0;
}

/** The same in the line's own mode. */
export function saleEntered(costFils: number, i: Pick<OrderItem, 'vatRateBp' | 'unitGrossFils'> & Partial<Pick<OrderItem, 'qty'>>, s: SaleSettings): number {
  return saleInMode(costFils, i.vatRateBp || s.vatRateBp, vatModeOf(i, s.pricesIncludeVat), s, i.qty);
}

/** The same, as a line keeps it. */
export function salePrice(costFils: number, i: Parameters<typeof saleEntered>[1], s: SaleSettings): LinePrice {
  return priceFromEntered(saleEntered(costFils, i, s), i.vatRateBp || s.vatRateBp, vatModeOf(i, s.pricesIncludeVat));
}

/**
 * The line's price is the app's own, though not by the steps as they are now: a shop's answer or the history put it, or the one markup
 * of before v1.137 did. It follows a new cost, as the steps' price does; one typed by hand does not.
 */
export function pricedByApp(i: Pick<OrderItem, 'kind' | 'unitPriceFils' | 'costPriceFils' | 'costBy' | 'costFrom'>, s: { defaultMarkupBp: number }): boolean {
  const c = i.costPriceFils;
  if (i.kind !== 'part' || !c || !i.unitPriceFils) return false;
  return [i.costBy, i.costFrom].some((x) => x?.fils === c && x.price === i.unitPriceFils) || i.unitPriceFils === withMarkup(c, s.defaultMarkupBp);
}

/** About what a part sold at this price (without VAT) cost: the step's markup taken off. */
export function costOfSale(netFils: number, s: MarkupSettings): number {
  const at = (bp: number) => Math.round((netFils * 10_000) / (10_000 + bp));
  const [a, b, c] = s.partMarkup ?? MARKUP_STEPS;
  // (a price rounded up to five dirhams lies a little over its step)
  const within = (cost: number, to: number) => cost <= to + 250;
  return within(at(a), MARKUP_TO[0]) ? Math.min(at(a), MARKUP_TO[0]) : within(at(b), MARKUP_TO[1]) ? Math.min(at(b), MARKUP_TO[1]) : at(c);
}
