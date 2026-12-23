import type { OrderItem, PartAsk, PartOffer } from './types';

/*
 * Where a supplier's offer came from (v1.93, the owner: «по нажатию на предложение переход к исходному сообщению WhatsApp с
 * подсветкой, даже если сообщение было месяцы назад»): the chat and the moment of the message it was read from. The chat — in the
 * message's own id («false_971…@c.us_3EB0…»), else the request's number; the moment — the request's answer that is this message.
 * An offer typed by hand has none.
 */
export interface OfferSource {
  chat?: string;
  /** The message's id. */
  msg: string;
  /** ISO, when it was written. */
  at?: string;
}

const CHAT_IN_ID = /^(?:true|false)_([^_]+@(?:c\.us|g\.us|lid))_/;

export function offerSource(o: Pick<PartOffer, 'msg' | 'supplierId'>, asks: PartAsk[] = []): OfferSource | undefined {
  if (!o.msg) return undefined;
  const own = CHAT_IN_ID.exec(o.msg)?.[1];
  for (const a of asks) {
    const r = a.replies?.find((x) => x.id === o.msg);
    if (r) return { msg: o.msg, chat: own ?? (a.phone ? `${a.phone}@c.us` : undefined), at: r.at };
  }
  const ask = asks.find((a) => a.supplierId === o.supplierId && a.phone);
  return { msg: o.msg, chat: own ?? (ask ? `${ask.phone}@c.us` : undefined) };
}

/**
 * When a price was said (v1.113, A22: how old it is): his last word on it — the answer it was read from, or his «yes, the same» since; a
 * line's cost put by an answer or off the history. Typed by the manager — his own word, no age.
 */
export function priceSaidAt(i: Pick<OrderItem, 'costBy' | 'costFrom' | 'shopSaid' | 'supplierId' | 'offers'>, c: { offer?: PartOffer; costFils?: number; supplierId?: string; priceOf?: string }, asks: PartAsk[] = []): string | undefined {
  // (another shop's price, shown for want of this one's — nothing this shop said)
  if (!c.costFils || c.priceOf) return undefined;
  if (c.offer && c.offer.costFils === c.costFils) {
    const at = c.offer.still ?? offerSource(c.offer, asks)?.at ?? (i.costBy?.offer === c.offer.id ? i.costBy.at : undefined);
    if (at) return at;
  }
  if (c.supplierId && i.supplierId !== c.supplierId) return undefined;
  if (i.shopSaid?.price?.fils === c.costFils && i.shopSaid.by === i.supplierId) return i.shopSaid.price.at;
  if (i.costBy?.fils === c.costFils) {
    // The line's supplier changed since: the price is of the one who answered.
    const by = i.offers?.find((o) => o.id === i.costBy!.offer)?.supplierId;
    return !by || by === i.supplierId ? i.costBy.at : undefined;
  }
  return i.costFrom?.fils === c.costFils && (!i.costFrom.supplierId || i.costFrom.supplierId === i.supplierId) ? i.costFrom.at : undefined;
}

/** The offers as the screen lists them: priced first, the cheapest first; then the ones without a price; «нет в наличии» last. */
export function offersInOrder<T extends Pick<PartOffer, 'costFils' | 'na'>>(offers: T[]): T[] {
  const rank = (o: T) => (o.na ? 2 : o.costFils === undefined ? 1 : 0);
  return offers.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || (a.o.costFils ?? 0) - (b.o.costFils ?? 0) || a.i - b.i).map((x) => x.o);
}
