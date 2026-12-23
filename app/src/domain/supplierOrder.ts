import { addDays, dubaiAt, dubaiDate, dubaiTime, nowIso, shiftDay } from './dates';
import { detailChips } from './lineDetail';
import { formatAed } from './money';
import type { OrderItem, PartOffer } from './types';
import { orderHead, RETURN_ASK, RETURN_ASK_USED, stillHead, PRICE_ONLY, WHEN_HERE } from './shopTalk';
import { signed, type SignFrom } from './signature';

/*
 * «Заказать у X» (audit 27/11: «беру» was typed to the supplier by hand — ~15 taps and a message for each part; the
 * supplier's «ok» moved nothing). The words of the order, in English as the requests are (suppliers read English):
 * the car, the parts taken — as the supplier offered them (original, copy, used; their price) — and when they are
 * collected or that they are to be brought. No price is made up: a line without the supplier's price says none.
 */

export type OfferKind = 'oem' | 'aftermarket' | 'used' | string;

export interface OrderLine {
  name: string;
  qty: number;
  kind?: OfferKind;
  brand?: string;
  /** The supplier's price for one, without VAT (fils), as they said it. */
  costFils?: number;
  /** v1.113: this shop sells it without VAT (the line's own «Куплено без VAT»): said so, no VAT added at the door. */
  noVat?: boolean;
}

export type Collect = { by: 'pickup'; at: string } | { by: 'deliver' };

const KIND: Record<string, string> = { oem: 'original', aftermarket: 'copy', used: 'used' };

/** The kinds a line's description names (domain/lineDetail.ts chips) as an offer says them. */
const CHIP_KIND: Record<string, OfferKind> = { genuine: 'oem', copy: 'aftermarket', used: 'used' };

/**
 * What kind of part is ordered (v1.98, the owner's note #88: «тут неправильно вставляется дубликат или оригинал» — the line said
 * GENUINE, the order said «(copy)»: the offer's kind was the app's guess, «Aftermarket?»): the line's own description first — the
 * manager's word of what he takes; else the kind the supplier said; a kind nobody said (`unsure`) — none.
 */
export function orderKind(item: Pick<OrderItem, 'detail'>, offer?: Pick<PartOffer, 'kind' | 'unsure'>): OfferKind | undefined {
  const chip = detailChips(item.detail).kind;
  if (chip && CHIP_KIND[chip]) return CHIP_KIND[chip];
  return offer && !offer.unsure ? offer.kind : undefined;
}

/** A part as the shop reads it: «1. FRONT BRAKE PADS (original) × 2 — 180.00 AED + VAT each». */
const partLine = (l: OrderLine, k: number): string => {
  const what = [l.kind ? KIND[l.kind] ?? l.kind : '', l.brand ?? ''].filter(Boolean).join(' ');
  const qty = l.qty > 1 ? ` × ${l.qty}` : '';
  // v1.113: the price is one piece's and without VAT — said, or the shop's man at the door asks for more than was agreed.
  const price = l.costFils ? ` — ${formatAed(l.costFils, 'en')}${l.noVat ? '' : ' + VAT'}${l.qty > 1 ? ' each' : ''}${l.noVat ? ', no VAT' : ''}` : '';
  return `${k + 1}. ${l.name}${what ? ` (${what})` : ''}${qty}${price}`;
};
const carLine = (car: { title: string; vin?: string }): string => `*${car.title.trim()}*${car.vin ? ` · VIN ${car.vin}` : ''}`;

/**
 * The order to the supplier: the car, each part as offered, when it is collected. `at` — «today 16:00», as said.
 * v1.113 (the calm-decisions audit, A2, A4, A6, Н9): it begins with the word ORDER and the job's number — not to be taken for a
 * question about prices, nor the question for an order; the total with VAT (`sum`, as the garage counts the purchase); when it comes
 * (they bring it) and how many days to return it — asked in the same message, the answer is read by itself (services/shopAnswers.ts).
 */
export function supplierOrderText(car: { title: string; vin?: string; number?: number }, lines: OrderLine[], collect: Collect, from?: SignFrom, sum?: { sum: number; vat: number }): string {
  const out = [carLine(car), '', orderHead(car.number, collect.by), ...lines.map(partLine)];
  if (sum?.sum && lines.every((l) => l.costFils)) out.push(`Total${sum.vat ? ' with VAT' : ''}: ${formatAed(sum.sum, 'en')}${sum.vat ? '' : ', no VAT'}`);
  out.push('', collect.by === 'deliver' ? 'Please deliver to the garage.' : `We will collect ${collect.at}.`);
  if (collect.by === 'deliver') out.push(WHEN_HERE);
  out.push(lines.some((l) => l.kind === 'used') ? RETURN_ASK_USED : RETURN_ASK, 'Thank you!');
  // v1.19: the garage's name under it, small (domain/signature.ts)
  return signed(out.join('\n'), from);
}

/** v1.113 (A22): prices said days ago, asked again before the order — short, and not an order. */
export function stillText(car: { title: string; vin?: string; number?: number }, lines: OrderLine[], from?: SignFrom): string {
  return signed([carLine(car), '', stillHead(car.number), ...lines.map(partLine), '', PRICE_ONLY].join('\n'), from);
}

/** This shop sells the part without VAT: said on the line for its own supplier — not told to another shop. */
export const sellsNoVat = (i: Pick<OrderItem, 'purchaseVatFils' | 'supplierId'>, supplierId?: string): boolean => i.purchaseVatFils === 0 && (!i.supplierId || !supplierId || i.supplierId === supplierId);

type Buyable = Pick<OrderItem, 'kind' | 'customerSupplied' | 'procurementStatus' | 'approvalState' | 'unconfirmed'>;

/**
 * A part of the job an order can take (v1.108, the owner's note №118: «сделать так, чтобы можно было выбрать все или несколько
 * позиций из заказа с ценами, выбрать поставщика и отправить» — before it only those the suppliers had offered): any part — not the
 * customer's own, not refused or cancelled, not set aside (the archive, the draft, the recommendations).
 */
export function orderable(i: Buyable): boolean {
  return i.kind === 'part' && !i.customerSupplied && !i.unconfirmed && i.approvalState !== 'declined' && i.approvalState !== 'cancelled';
}

/** Still to be bought: such a part neither ordered nor here. */
export function toBuy(i: Buyable): boolean {
  return orderable(i) && (!i.procurementStatus || i.procurementStatus === 'needed');
}

/** A part the garage still has to buy, with something a supplier offered for it. */
export function buyable(i: Buyable & Pick<OrderItem, 'offers'>): boolean {
  return toBuy(i) && (i.offers ?? []).some((o) => !o.na && !!o.supplierId);
}

/**
 * Taken by itself as the sheet opens: what is still to be bought and the customer agreed to; he is not asked (a company), or has agreed
 * to nothing yet — all that is still to be bought.
 */
export function takenFirst<T extends Buyable>(parts: T[], asked: boolean): (i: T) => boolean {
  const some = asked && parts.some((i) => toBuy(i) && i.approvalState === 'approved');
  return (i) => toBuy(i) && (!some || i.approvalState === 'approved');
}

/** From whom a part is ordered and at what price (for one, without VAT). */
export interface BuyChoice {
  supplierId?: string;
  /** Their offer taken. */
  offer?: PartOffer;
  costFils?: number;
  /** The price is another supplier's (their id): the one it goes to never named it — said in orange, the manager decides. */
  priceOf?: string;
}

/**
 * v1.108 (№118): a part as it would be ordered — as the suppliers offered it (no `to`: the line's own supplier and price first, else
 * the best offer, else what the line says), or from one supplier picked for all: their own offer if there is one, else the price the
 * line has (its cost, else the best offer's), with whose price it is. Nothing is made up: no price known — none.
 */
export function buyChoice(i: Pick<OrderItem, 'offers' | 'supplierId' | 'costPriceFils'>, to?: string): BuyChoice {
  if (i.supplierId && (!to || to === i.supplierId)) {
    // The price the line stands at with them — bargained down, typed, off the history — whatever anyone offered since; none — theirs.
    const said = (i.offers ?? []).filter((o) => o.supplierId === i.supplierId);
    const has = said.filter((o) => !o.na);
    const near = (o: PartOffer) => (i.costPriceFils ? Math.abs((o.costFils ?? 0) - i.costPriceFils) : o.costFils || Infinity);
    const offer = [...has].sort((a, b) => near(a) - near(b))[0];
    // (they said «not available» and offered nothing else — the others' offers, unless they are picked for all)
    if (to || offer || !said.length) return { supplierId: i.supplierId, ...(offer ? { offer } : {}), costFils: i.costPriceFils || offer?.costFils || undefined };
  }
  const best = bestOffer(i);
  if (!to) {
    if (best) return { supplierId: best.supplierId, offer: best, costFils: best.costFils || undefined };
    return { supplierId: i.supplierId, costFils: i.costPriceFils || undefined };
  }
  const own = bestOffer({ ...i, offers: (i.offers ?? []).filter((o) => o.supplierId === to) });
  if (own) return { supplierId: to, offer: own, costFils: own.costFils || undefined };
  const costFils = i.costPriceFils || best?.costFils || undefined;
  const priceOf = i.costPriceFils ? i.supplierId : best?.supplierId;
  return { supplierId: to, costFils, ...(costFils && priceOf && priceOf !== to ? { priceOf } : {}) };
}

export type CollectWhen = 'soon' | 'evening' | 'morning' | 'deliver';

/** When the parts can be collected, as of now in Dubai: «today at 17:00» only while there is time for it. */
export function collectWhens(now: string = nowIso()): CollectWhen[] {
  return dubaiTime(now) < '16:30' ? ['soon', 'evening', 'morning', 'deliver'] : ['soon', 'morning', 'deliver'];
}

/** The time said to the supplier (English) and the moment the parts are expected. */
export function collectOf(w: CollectWhen, now: string = nowIso()): Collect & { expectedAt?: string } {
  const today = dubaiDate(now);
  if (w === 'deliver') return { by: 'deliver' };
  if (w === 'soon') return { by: 'pickup', at: 'within the hour', expectedAt: addDays(now, 1 / 24) };
  if (w === 'evening') return { by: 'pickup', at: 'today at 17:00', expectedAt: dubaiAt(today, 17) };
  return { by: 'pickup', at: 'tomorrow at 9:00', expectedAt: dubaiAt(shiftDay(today, 1), 9) };
}

/** The offer picked at first: the one already on the line (its supplier and cost), else the cheapest priced, else the first. */
export function bestOffer(i: Pick<OrderItem, 'offers' | 'supplierId' | 'costPriceFils'>): PartOffer | undefined {
  const all = (i.offers ?? []).filter((o) => !o.na && !!o.supplierId);
  const own = all.find((o) => o.supplierId === i.supplierId && (!i.costPriceFils || o.costFils === i.costPriceFils));
  if (own) return own;
  const priced = all.filter((o) => (o.costFils ?? 0) > 0).sort((a, b) => (a.costFils ?? 0) - (b.costFils ?? 0));
  return priced[0] ?? all[0];
}
