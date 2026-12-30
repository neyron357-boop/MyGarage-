import { freeLine } from './flow';
import { itemAmounts } from './items';
import { salePrice, type SaleSettings } from './markup';
import type { LinePrice } from './vat';
import type { OrderItem, PartOffer } from './types';

/** The best offer for the line, as the settings say: the original first, or the cheapest; not one «not available». */
export function bestPriced(offers: readonly PartOffer[], prefer: 'oem' | 'cheap'): PartOffer | undefined {
  const priced = offers.filter((o) => o.costFils !== undefined && !o.na);
  if (!priced.length) return undefined;
  const cheap = (list: PartOffer[]) => [...list].sort((a, b) => (a.costFils ?? 0) - (b.costFils ?? 0))[0];
  if (prefer === 'oem') {
    const oem = priced.filter((o) => o.kind === 'oem' && !o.unsure);
    if (oem.length) return cheap(oem);
  }
  return cheap(priced);
}

export interface ReadyPrice {
  costFils: number;
  /** The offer it is made of — none: the line's own cost. */
  offer?: PartOffer;
  price: LinePrice;
  /** What the row shows: the whole line, with VAT. */
  grossFils: number;
}

/**
 * v1.138 (the audit of 30/12, №1): a draft part whose cost is known (typed, from the history, offered by a shop) and that has no price
 * for the customer yet — the price by the garage's steps, ready to be taken in one tap on the row. Not written before that tap; a 0
 * typed by hand, the customer's own part, one in the archive or bought already — nothing.
 */
export function readyPrice(i: OrderItem, s: SaleSettings, prefer: 'oem' | 'cheap'): ReadyPrice | undefined {
  if (i.kind !== 'part' || i.approvalState !== 'draft' || i.unconfirmed || freeLine(i) || itemAmounts(i).gross > 0) return undefined;
  if (i.procurementStatus && i.procurementStatus !== 'needed') return undefined;
  const offer = i.costPriceFils ? undefined : bestPriced(i.offers ?? [], prefer);
  const costFils = i.costPriceFils || offer?.costFils || 0;
  if (!(costFils > 0)) return undefined;
  const price = salePrice(costFils, i, s);
  const grossFils = itemAmounts({ ...i, ...price }).gross;
  return grossFils > 0 ? { costFils, ...(offer ? { offer } : {}), price, grossFils } : undefined;
}
