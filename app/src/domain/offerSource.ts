import type { PartAsk, PartOffer } from './types';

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

/** The offers as the screen lists them: priced first, the cheapest first; then the ones without a price; «нет в наличии» last. */
export function offersInOrder<T extends Pick<PartOffer, 'costFils' | 'na'>>(offers: T[]): T[] {
  const rank = (o: T) => (o.na ? 2 : o.costFils === undefined ? 1 : 0);
  return offers.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || (a.o.costFils ?? 0) - (b.o.costFils ?? 0) || a.i - b.i).map((x) => x.o);
}
