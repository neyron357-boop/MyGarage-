import { brandOf, countryIn, countryOf, detailWords, type PartKind } from './autoDetail';
import { dubaiDate, daysBetween } from './dates';
import { offersInOrder } from './offerSource';
import { DETAIL_CHIPS, detailChips, tidyDetail, warrantyIn, withChip } from './lineDetail';
import type { PartOffer } from './types';

/*
 * A part's card: a shop touched takes everything of it together (v1.160, №39 «Как карточка услуги», №40 «Касание берёт»): its cost, the
 * customer's price by the garage's markup, what the part is and its warranty. Before, another shop's chip left the cost of the one
 * before, and «Б/у» taken left AFTERMARKET under the name. Nothing is made up: a word the offer does not say is not put; a price typed
 * by hand that gives way is said (`was`), to be put back at a tap. Pure.
 */

/** What an offer says besides its price: the kind (when said), whose make, the country, the warranty, how soon, the other words. */
export interface OfferFacts {
  kind?: PartKind;
  brand?: string;
  country?: string;
  months?: number;
  /** Here now («ready», «in stock»). */
  here?: true;
  hours?: number;
  days?: number;
  rest: string;
}

const HOURS = /(?<![\p{L}\p{N}])(\d{1,2})\s*(?:hours?|hrs?)(?![\p{L}\p{N}])(?:\s*order(?![\p{L}\p{N}]))?/iu;
const HERE = /(?<![\p{L}\p{N}])(?:ready(?:\s+(?:in|at)\s+(?:the\s+)?shop)?|(?:available\s+)?in\s+(?:stock|shop)|available)(?![\p{L}\p{N}])/iu;
const KIND_WORD = /^(?:org|orig|original|genuine|oem|copy|aftermarket|used|brand)$/i;

export function offerFacts(o: Pick<PartOffer, 'kind' | 'unsure' | 'brand' | 'note' | 'days'>, make?: string): OfferFacts {
  let rest = ` ${o.note ?? ''} `;
  const out: OfferFacts = { rest: '' };
  if (!o.unsure) out.kind = o.kind;
  const w = warrantyIn(rest);
  if (w) {
    if (w.months) out.months = w.months;
    rest = rest.replace(w.said, ' ');
  }
  const h = HOURS.exec(rest);
  if (h && Number(h[1]) > 0) {
    out.hours = Number(h[1]);
    rest = rest.replace(h[0], ' ');
  }
  // («not available», «no stock» — not here)
  const here = HERE.exec(rest);
  if (here && !/(?<![\p{L}\p{N}])(?:not?|n)\s*$/iu.test(rest.slice(0, here.index))) {
    if (!out.hours && !(o.days && o.days > 0)) out.here = true;
    rest = rest.replace(here[0], ' ');
  }
  if (!out.hours && !out.here && o.days !== undefined) out.days = o.days;
  const brand = brandOf(o.brand, make);
  if (brand) out.brand = brand;
  const words = rest.trim().split(/[\s,·]+/).filter(Boolean);
  const country = (o.brand ? countryOf(o.brand) : undefined) ?? countryIn(rest);
  if (country) out.country = country;
  const kept = words.filter((x) => !(country && countryOf(x) === country) && !KIND_WORD.test(x) && !(brand && x.toLocaleUpperCase('en') === brand));
  out.rest = kept.join(' ').replace(/^[\s\-–—.,·]+|[\s\-–—,·]+$/g, '');
  return out;
}

/** An offer's words for the description: «USED», «AFTERMARKET · WARRANTY 6 MONTHS · KYB · JAPAN»; it says nothing of the part — none. */
export const offerDetail = (o: PartOffer, make?: string): string | undefined => detailWords(offerFacts(o, make));

const CHIP_OF: Record<PartKind, string> = { oem: 'genuine', aftermarket: 'copy', used: 'used' };
const KIND_OF: Record<string, PartKind> = { genuine: 'oem', copy: 'aftermarket', used: 'used' };
/** What the description says the part is. */
export const kindInDetail = (detail: string | undefined): PartKind | undefined => KIND_OF[detailChips(detail).kind ?? ''];

const caps = (s: string) => s.toLocaleUpperCase('en');
const split = (detail: string) =>
  detail
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
/** The words an offer puts besides the kind and the chips' warranties: its make, its country, a warranty of another length. */
const own = (o: PartOffer | undefined, make?: string): string[] => {
  const words = o ? detailWords({ ...offerFacts(o, make), kind: undefined }) : undefined;
  return words ? split(words) : [];
};
const isWarranty = (word: string) => !!warrantyIn(word);

/**
 * The description once another shop is on the line: what the shop before said goes with it, what this one says comes; the words typed
 * besides stay. `had` — there was a shop on the line: a warranty is its word.
 */
export function detailWith(detail: string, x: { prev?: PartOffer; to?: PartOffer; had: boolean; make?: string }): string {
  const now = tidyDetail(detail) ?? '';
  const gone = own(x.prev, x.make);
  let parts = split(now).filter((w) => !gone.includes(w));
  if (x.to ? x.had : !!x.prev) parts = parts.filter((w) => !isWarranty(w));
  let out = parts.join(' · ');
  const kind = detailChips(out).kind;
  if (x.to) {
    const f = offerFacts(x.to, x.make);
    // the kind not said («?»): the one written is kept only if it agrees
    if (f.kind) out = withChip(out, 'kind', CHIP_OF[f.kind]);
    else if (kind && kind !== CHIP_OF[x.to.kind]) out = withChip(out, 'kind', null);
    const come = own(x.to, x.make);
    const w = come.find(isWarranty);
    const chip = w && DETAIL_CHIPS.warranty.find((c) => caps(c.en) === w);
    if (w) out = withChip(split(out).filter((p) => !isWarranty(p)).join(' · '), 'warranty', chip ? chip.key : null);
    const add = come.filter((p) => !(chip && p === w) && !split(out).includes(p));
    out = [out, ...add].filter(Boolean).join(' · ');
  } else if (x.prev && !x.prev.unsure && kind === CHIP_OF[x.prev.kind]) out = withChip(out, 'kind', null);
  return caps(out);
}

/** What of the card a shop changes. */
export interface ShopCard {
  supplierId?: string;
  cost?: number;
  noBuyVat: boolean;
  price?: number;
  detail: string;
}
export interface ShopTake {
  next: ShopCard;
  /** What was typed by hand and gave way — said, with «Вернуть»; and the cost of the shop before, when this one has no price. */
  was: ShopWas;
}
/** `noBuyVat` — that cost's own «без VAT» (v1.164.1: «Вернуть» brought the sum alone, and it cost 5 % more). */
export interface ShopWas {
  cost?: number;
  noBuyVat?: true;
  price?: number;
}

/**
 * A shop put on the line: `offer` — with its price; none — a shop that has not said one.
 *  - with a price: the cost is its, the customer's price — the garage's markup of it, always (one typed by hand is said in `was`);
 *  - without one: the cost of the shop before does not stay as its own — empty, said in `was`; with no shop before, the cost typed stays;
 *    the customer's price is not touched.
 *  - none (the shop taken off): its offer's price goes with it, a cost typed by hand stays.
 *  - over «Со склада» (`stock` — the line's cost there): the shelf's cost is no shop's.
 */
export function takeShop(
  now: ShopCard,
  to: { supplierId?: string; offer?: PartOffer },
  x: {
    /** The offer the card stands on now. */
    prev?: PartOffer;
    /** The price is typed by hand (not the markup's, not the app's). */
    handPrice: boolean;
    /** The customer's price by the garage's markup, as prices are typed on the line. */
    sale: (cost: number) => number | undefined;
    make?: string;
    stock?: { cost?: number };
  },
): ShopTake {
  const had = !!now.supplierId;
  const detail = detailWith(now.detail, { prev: x.prev, to: to.offer, had, make: x.make });
  const c = to.offer?.costFils;
  const gone = { cost: now.cost, ...(now.noBuyVat ? { noBuyVat: true as const } : {}) };
  if (c !== undefined) {
    const price = x.sale(c);
    const typed = now.cost !== undefined && now.cost !== x.prev?.costFils && !(x.stock && now.cost === x.stock.cost);
    return {
      // (the very sum he had typed — its «без VAT» is his too)
      next: { supplierId: to.supplierId, cost: c, noBuyVat: typed && now.cost === c && now.noBuyVat, price, detail },
      was: {
        ...(typed && now.cost !== c ? gone : {}),
        ...(x.handPrice && now.price !== undefined && now.price !== price ? { price: now.price } : {}),
      },
    };
  }
  const drop = to.supplierId ? (had && to.supplierId !== now.supplierId) || !!x.stock : x.prev?.costFils !== undefined && x.prev.costFils === now.cost;
  return {
    next: { ...now, supplierId: to.supplierId, detail, ...(drop ? { cost: undefined, noBuyVat: false } : {}) },
    was: drop && to.supplierId && now.cost !== undefined ? gone : {},
  };
}

/**
 * «Со склада» put on the line whose card stood on a shop (v1.164.1): the card is as the line has it now — no shop of the card's, the shelf's cost;
 * the shop's words go, those typed besides and a price typed by hand (`price`) stay. `shop` — the offer a tap had put on the card.
 */
export function stockCard(card: Pick<ShopCard, 'detail'>, line: ShopCard, x: { shop?: PartOffer; price?: number; make?: string }): ShopCard {
  const detail = x.shop ? detailWith(card.detail, { prev: x.shop, had: true, make: x.make }) || line.detail : card.detail;
  return { ...line, price: x.price ?? line.price, detail };
}

/**
 * The offers of a card left open (v1.164.1, the finding: back from a shop's chat, «Сохранить» wrote the old list over an answer come
 * meanwhile): the line's list as it is `now`, without those taken away here, with those added here. `start` — the list the card had opened with.
 */
export function mergeOffers(start: PartOffer[], typed: PartOffer[], now: PartOffer[]): PartOffer[] {
  const has = (l: PartOffer[], o: PartOffer) => l.some((x) => x.id === o.id);
  const gone = start.filter((o) => !has(typed, o));
  const own = typed.filter((o) => !has(start, o) && !has(now, o));
  return gone.length || own.length ? [...now.filter((o) => !has(gone, o)), ...own] : now;
}

/** The offer the card stands on: its shop and its cost; two of them the same — the one of the kind the description says. */
export function takenOffer(offers: PartOffer[], card: Pick<ShopCard, 'supplierId' | 'cost' | 'detail'>): PartOffer | undefined {
  if (card.cost === undefined) return undefined;
  const same = offers.filter((o) => !o.na && (o.supplierId ?? undefined) === (card.supplierId ?? undefined) && o.costFils === card.cost);
  const kind = kindInDetail(card.detail);
  return same.find((o) => o.kind === kind && !o.unsure) ?? same.find((o) => o.kind === kind) ?? same[0];
}

/** A shop in the card's row: with the offer it stands by — or a shop that has said no price. */
export interface ShopTile {
  key: string;
  supplierId?: string;
  offer?: PartOffer;
  on: boolean;
}
/**
 * The card's row of shops: `first` — whose the line was as its card opened; those who said a price, the cheapest first; then those picked by hand here; then the garage's usual ones, up to
 * `max` in all. The order does not change as one is picked — nothing moves under the finger. The one on the line is lit: its offer the
 * card stands on, else (a cost typed over it) his first.
 */
export function shopTiles(offers: PartOffer[], x: { card: Pick<ShopCard, 'supplierId' | 'cost' | 'detail'>; picked: string[]; usual: string[]; first?: string; max?: number }): ShopTile[] {
  const priced = offersInOrder(offers.filter((o) => !o.na && o.costFils !== undefined));
  const taken = takenOffer(priced, x.card) ?? (x.card.supplierId ? priced.find((o) => o.supplierId === x.card.supplierId) : undefined);
  const out: ShopTile[] = priced.map((o) => ({ key: o.id, ...(o.supplierId ? { supplierId: o.supplierId } : {}), offer: o, on: o === taken }));
  const add = (id: string) => !out.some((t) => t.supplierId === id) && out.push({ key: id, supplierId: id, on: !taken && id === x.card.supplierId });
  x.picked.forEach(add);
  for (const id of x.usual) if (out.length < (x.max ?? 6)) add(id);
  if (x.card.supplierId) add(x.card.supplierId);
  const his = (t: ShopTile) => !!x.first && t.supplierId === x.first;
  return [...out.filter(his), ...out.filter((t) => !his(t))];
}

/** An offer for the customer: what it is, told apart from the others — never whose shop. */
export interface CustomerOption {
  kind: PartKind;
  brand?: string;
  country?: string;
  months?: number;
  days?: number;
  gross: number;
}
/**
 * The options the customer picks from (№40: «Клиенту» named another price than the card's, and two «Aftermarket» alike): the one taken —
 * at the card's own price and words, the others — at the garage's; two he could not tell apart are one (the one taken, else the cheaper).
 */
export function customerOptions(offers: PartOffer[], x: { taken?: PartOffer; card: { detail: string; gross?: number }; grossOf: (o: PartOffer) => number; make?: string }): CustomerOption[] {
  const list = offers
    .filter((o) => !o.na && o.costFils !== undefined)
    .map((o) => {
      const f = offerFacts(o, x.make);
      const mine = o === x.taken;
      const w = mine ? warrantyIn(x.card.detail)?.months : f.months;
      const days = f.hours || f.here ? 0 : f.days;
      const opt: CustomerOption = {
        kind: (mine ? kindInDetail(x.card.detail) : undefined) ?? o.kind,
        ...(f.brand ? { brand: f.brand } : {}),
        ...(f.country ? { country: f.country } : {}),
        ...(w ? { months: w } : {}),
        ...(days !== undefined ? { days } : {}),
        gross: (mine ? x.card.gross : undefined) ?? x.grossOf(o),
      };
      return { opt, mine };
    });
  const word = (o: CustomerOption) => JSON.stringify([o.kind, o.brand, o.country, o.months, o.days]);
  const best = new Map<string, (typeof list)[number]>();
  for (const l of list) {
    const at = best.get(word(l.opt));
    if (!at || (!at.mine && (l.mine || l.opt.gross < at.opt.gross))) best.set(word(l.opt), l);
  }
  return list.filter((l) => best.get(word(l.opt)) === l).map((l) => l.opt);
}

/** How old an offer is, whole days; today's — none (nothing to say). */
export function offerAge(at: string | undefined, now: string): number | undefined {
  const d = at ? daysBetween(dubaiDate(at), dubaiDate(now)) : 0;
  return d > 0 ? d : undefined;
}

/** The description in one line under the name: «AFTERMARKET · 6 MONTHS» — the warranty by its length alone. */
export const detailShort = (detail: string): string =>
  split(tidyDetail(detail) ?? '')
    .map((w) => w.replace(/^WARRANTY (?=\d)/, ''))
    .join(' · ');
