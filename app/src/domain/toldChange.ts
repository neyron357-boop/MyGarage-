import { itemAmounts, itemOff, itemTitle } from './items';
import { tidyDetail } from './lineDetail';
import type { Lang, OrderItem } from './types';

/*
 * A line the customer was told of, opened and saved (v1.166, the owner's note №8: «я просто открыл карточку чтобы посмотреть каталог,
 * позиция переместилась как новое, хотя ничего… не менял»): it is asked about again only if what the customer was told is another thing
 * now — as its quote prints it, by value. What is ours (the cost, the shop, the number, the offers, the photos, who does it) is not his
 * business: the line stays where it is. Pure.
 */
const told = (i: OrderItem, lang: Lang) => {
  const a = itemAmounts(i);
  return JSON.stringify([itemTitle(i, lang), i.qty, i.unit, a.net, a.vat, a.gross, i.vatRateBp, itemOff(i) ?? 0, !!i.customerSupplied, tidyDetail(i.detail) ?? '']);
};

/** `before` — as he was told it, `after` — as it is saved, `lang` — of the job's documents. */
export const toldChanged = (before: OrderItem, after: OrderItem, lang: Lang): boolean => told(before, lang) !== told(after, lang);

/** Told and still on the job: it waits for the customer or he agreed. */
export const isTold = (i: Pick<OrderItem, 'approvalState'>): boolean => i.approvalState === 'pending' || i.approvalState === 'approved';
