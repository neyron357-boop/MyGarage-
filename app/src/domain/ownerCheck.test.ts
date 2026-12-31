import { describe, expect, it } from 'vitest';
import { ownerCheckOf, profitShare } from './ownerCheck';
import type { OrderItem } from './types';

const line = (over: Partial<OrderItem>): OrderItem =>
  ({ id: Math.random().toString(36).slice(2), orderId: 'o', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', done: false, createdAt: '2026-11-24T08:00:00.000Z', ...over }) as OrderItem;

const make = (items: OrderItem[], extra: { partsBeyond?: number; expenses?: Parameters<typeof ownerCheckOf>[0]['expenses'] } = {}) =>
  ownerCheckOf({ items, expenses: extra.expenses ?? [], categoryName: () => 'Towing', profit: 0, partsBeyond: extra.partsBeyond ?? 0, docLang: 'en', beyondName: 'Parts — by expenses', vatRateBp: 500 });

describe('the job for the owner to check (v0.82)', () => {
  it('every line bought and sold for — without VAT, its VAT, with it; the job’s VAT laid out; the profit without VAT', () => {
    const c = make([
      // 2 × 100 to the customer (+5 %), bought 2 × 60 (+5 % of the seller).
      line({ titleEn: 'Brake pads', qty: 2, unitPriceFils: 10000, costPriceFils: 6000, supplierId: 's1' }),
      line({ titleEn: 'Labour charge', kind: 'labor', unitPriceFils: 20000 }),
    ]);
    expect(c.parts[0].sale).toEqual({ net: 20000, vat: 1000, gross: 21000 });
    expect(c.parts[0].buy).toEqual({ net: 12000, vat: 600, gross: 12600 });
    expect(c.sale).toEqual({ net: 40000, vat: 2000, gross: 42000 });
    expect(c.buy).toEqual({ net: 12000, vat: 600, gross: 12600 });
    expect(c.vat).toEqual({ out: 2000, in: 600, due: 1400 });
    expect(c.profit.net).toBe(28000);
    expect([c.unpriced, c.noCost, c.askLabour]).toEqual([0, 0, false]);
  });

  it('v1.62: a line of more than one piece — one piece bought and sold for (without VAT); one piece — none', () => {
    const c = make([
      // the owner's example: bearings left and right, 140 each
      line({ titleEn: 'Wheel bearing left & right', qty: 2, unitPriceFils: 18200, costPriceFils: 14000, supplierId: 's1' }),
      line({ titleEn: 'Oil filter', unitPriceFils: 3000, costPriceFils: 1000 }),
      line({ titleEn: 'Customer part', qty: 2, customerSupplied: true }),
    ]);
    expect(c.parts[0].each).toEqual({ buy: 14000, sale: 18200 });
    expect(c.parts[0].buy?.net).toBe(28000);
    expect(c.parts[0].sale.net).toBe(36400);
    expect(c.parts[1].each).toBeUndefined();
    expect(c.parts[2].each).toBeUndefined();
  });

  it('the sellers each with their lines and what they are paid; a part with no cost or no price — counted, said', () => {
    const c = make([
      line({ titleEn: 'Pads', unitPriceFils: 10000, costPriceFils: 6000, supplierId: 's1' }),
      line({ titleEn: 'Disc', unitPriceFils: 0, supplierId: 's1' }),
      line({ titleEn: 'Filter', unitPriceFils: 3000, costPriceFils: 1000, supplierId: 's2' }),
      line({ titleEn: 'Own part', customerSupplied: true }),
    ]);
    expect(c.sellers.map((s) => [s.supplierId, s.lines.length, s.total])).toEqual([
      ['s1', 2, 6300],
      ['s2', 1, 1050],
    ]);
    expect([c.unpriced, c.noCost]).toEqual([1, 1]);
  });

  it('no labour charge priced — the message asks what to charge; work outside, the job’s discount, other expenses counted', () => {
    const c = make(
      [
        line({ titleEn: 'Pads', unitPriceFils: 10000, costPriceFils: 6000 }),
        line({ titleEn: 'Labour charge', kind: 'labor', unitPriceFils: 0 }),
        line({ titleEn: 'Painting', kind: 'labor', unitPriceFils: 50000, costPriceFils: 30000, outsource: { state: 'todo', supplierId: 'p1' } }),
        line({ titleEn: 'Discount', kind: 'discount', unitPriceFils: 1000 }),
      ],
      { expenses: [{ id: 'e1', amountFils: 5250, vatFils: 250, categoryId: 'tow', vendor: 'Tow truck' }], partsBeyond: 2100 },
    );
    expect(c.askLabour).toBe(true);
    expect(c.work[1].outside).toBe(true);
    // v1.87 (note #65): what the contractor charges is typed without VAT — their 5 % on top
    expect(c.work[1].buy).toEqual({ net: 30000, vat: 1500, gross: 31500 });
    expect(c.discount.gross).toBe(-1050);
    expect(c.extra.map((x) => [x.name, x.buy.gross, x.buy.vat])).toEqual([
      ['Parts — by expenses', 2100, 100],
      ['Towing · Tow truck', 5250, 250],
    ]);
    expect(c.sale.gross).toBe(10500 + 52500 - 1050);
    expect(c.sellers.map((s) => s.supplierId)).toEqual(['p1']);
  });

  it('v1.153 (№20): the line that makes the profit untrue stands by its name; the profit’s part of what is asked', () => {
    const c = make([
      line({ id: 'pads', titleEn: 'Pads', unitPriceFils: 10000, costPriceFils: 6000 }),
      line({ id: 'plugs', titleEn: 'Spark plugs', unitPriceFils: 10000 }),
      line({ id: 'paint', titleEn: 'Painting', kind: 'labor', unitPriceFils: 20000, outsource: { state: 'todo' } }),
      line({ id: 'disc', titleEn: 'Disc', costPriceFils: 1000 }),
      line({ id: 'belt', titleEn: 'Belt' }),
      // no gap: our own work, the customer's part, a price of nothing typed by hand
      line({ titleEn: 'Labour charge', kind: 'labor', unitPriceFils: 20000 }),
      line({ titleEn: 'Own part', customerSupplied: true }),
      line({ titleEn: 'Wash', kind: 'labor', zeroByHand: true } as Partial<OrderItem>),
    ]);
    expect(c.gaps).toEqual([
      { itemId: 'plugs', name: 'SPARK PLUGS', what: 'cost' },
      { itemId: 'paint', name: 'PAINTING', what: 'cost' },
      { itemId: 'disc', name: 'DISC', what: 'price' },
      { itemId: 'belt', name: 'BELT', what: 'both' },
    ]);
    expect(c.tooHigh).toBe(true);
    // 600.00 asked, 70.00 spent
    expect(profitShare(c)).toBe(88);
  });

  it('v1.153: something paid for the job’s parts beyond its lines may be that line’s cost — not said «too high»; nothing asked — no part', () => {
    const c = make([line({ titleEn: 'Spark plugs', unitPriceFils: 10000 })], { partsBeyond: 2100 });
    expect([c.gaps.length, c.tooHigh]).toEqual([1, false]);
    expect(make([line({ titleEn: 'Pads', unitPriceFils: 10000, costPriceFils: 6000 })])).toMatchObject({ gaps: [], tooHigh: false });
    expect(profitShare(make([line({ titleEn: 'Pads', costPriceFils: 6000 })]))).toBeUndefined();
  });
});
