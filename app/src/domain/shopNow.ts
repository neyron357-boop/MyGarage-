import type { OrderItem, PartOffer } from './types';

type Line = Pick<OrderItem, 'approvalState' | 'supplierId' | 'costPriceFils' | 'offers' | 'shopNow' | 'costBy'>;

/**
 * v1.137 (the audit of 30/12, №21): a shop's answer to a line the customer already has the price of. `offers` — the line's offers with
 * this answer in them. His price that stood on the line replaced by another of the same kind — what he asks now; the old price again —
 * nothing (undefined: what was said is taken off); the answer is not about it — 'same' (leave what is said).
 */
export function shopNowOf(i: Line, offers: PartOffer[], supplierId: string): Pick<NonNullable<OrderItem['shopNow']>, 'fils' | 'was' | 'offer' | 'supplierId'> | undefined | 'same' {
  if (i.costPriceFils === undefined || i.supplierId !== supplierId) return 'same';
  // (a draft again: only what was said is taken off, once he is back at the line's price)
  if (i.approvalState === 'draft') return i.shopNow && offers.some((o) => o.supplierId === supplierId && !o.na && o.costFils === i.costPriceFils) ? undefined : 'same';
  const said = i.shopNow?.was === i.costPriceFils ? i.offers?.find((o) => o.id === i.shopNow!.offer) : undefined;
  const stood = said ?? i.offers?.find((o) => o.supplierId === supplierId && !!o.msg && o.costFils === i.costPriceFils);
  if (stood && offers.some((o) => o.id === stood.id && o.costFils === stood.costFils)) return 'same';
  // (his price went with a «not available» in between: the cost itself remembers whose answer it was, and of which kind)
  const was = stood ?? (i.costBy?.kind && i.costBy.fils === i.costPriceFils ? { kind: i.costBy.kind } : undefined);
  if (!was) return 'same';
  const his = offers.filter((o) => o.supplierId === supplierId && !o.na && o.kind === was.kind && (o.costFils ?? 0) > 0).sort((a, b) => a.costFils! - b.costFils!);
  // (two brands of one kind from him: the price of the brand agreed)
  const brand = stood?.brand ? his.filter((o) => o.brand === stood.brand) : [];
  const list = brand.length ? brand : his;
  if (!list.length || list.some((o) => o.costFils === i.costPriceFils)) return i.shopNow ? undefined : 'same';
  return { fils: list[0].costFils!, was: i.costPriceFils, offer: list[0].id, supplierId };
}

/** What the line says of it: while the cost it was said to still stands and the part is not here yet. */
export const shopAsksNow = (i: Pick<OrderItem, 'shopNow' | 'costPriceFils' | 'supplierId' | 'approvalState' | 'procurementStatus' | 'done'>): OrderItem['shopNow'] =>
  i.shopNow && i.shopNow.was === i.costPriceFils && i.shopNow.supplierId === i.supplierId && !i.done && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !['received', 'installed', 'returned'].includes(i.procurementStatus ?? '')
    ? i.shopNow
    : undefined;
