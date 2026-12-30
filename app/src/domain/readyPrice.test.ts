import { describe, expect, it } from 'vitest';
import { bestPriced, readyPrice } from './readyPrice';
import type { OrderItem, PartOffer } from './types';

const S = { partMarkup: [4500, 2000, 1000] as [number, number, number], defaultMarkupBp: 3500, vatRateBp: 500, pricesIncludeVat: false };
const line = (over: Partial<OrderItem>): OrderItem => ({ id: 'i', orderId: 'o', kind: 'part', approvalState: 'draft', qty: 1, block: 'A', unitPriceFils: 0, vatRateBp: 500, ...over }) as OrderItem;
const offer = (over: Partial<PartOffer>): PartOffer => ({ id: 'x', kind: 'aftermarket', ...over });

describe('v1.138: a part’s ready price — by its known cost and the garage’s steps', () => {
  it('its own cost: 100 → 120, with VAT 126; two of them — the whole line', () => {
    expect(readyPrice(line({ costPriceFils: 10_000 }), S, 'oem')).toMatchObject({ costFils: 10_000, grossFils: 12_600 });
    expect(readyPrice(line({ costPriceFils: 10_000, qty: 2 }), S, 'oem')?.grossFils).toBe(25_200);
  });

  it('no cost — the best offer: the original first, or the cheapest; never one «not available»', () => {
    const offers = [offer({ id: 'a', costFils: 6_000 }), offer({ id: 'b', kind: 'oem', costFils: 30_000 }), offer({ id: 'c', costFils: 1_000, na: true })];
    expect(readyPrice(line({ offers }), S, 'oem')).toMatchObject({ costFils: 30_000, offer: { id: 'b' } });
    expect(readyPrice(line({ offers }), S, 'cheap')).toMatchObject({ costFils: 6_000, offer: { id: 'a' } });
    expect(readyPrice(line({ costPriceFils: 10_000, offers }), S, 'cheap')?.offer).toBeUndefined();
    expect(bestPriced([offers[2]], 'cheap')).toBeUndefined();
  });

  it('nothing to take: a price already, a 0 typed by hand, the customer’s own, archived, sent, ordered, work, no cost at all', () => {
    const c = { costPriceFils: 10_000 };
    for (const x of [{ unitPriceFils: 5_000 }, { zeroByHand: true as const }, { customerSupplied: true }, { unconfirmed: true as const }, { approvalState: 'pending' as const }, { procurementStatus: 'ordered' as const }, { kind: 'labor' as const }, { costPriceFils: undefined }])
      expect(readyPrice(line({ ...c, ...x }), S, 'oem'), JSON.stringify(x)).toBeUndefined();
  });
});
