import { describe, expect, it } from 'vitest';
import { askedOtherwise, nameMoved } from './askedName';
import { lineLoss } from './lineFigures';
import { costOfSale, pricedByApp, roundSale, saleEntered, salePrice } from './markup';
import { roughSale } from './roughPrice';
import { shopNowOf } from './shopNow';
import type { OrderItem, PartAsk, PartOffer } from './types';

const s = { vatRateBp: 500, pricesIncludeVat: false };
const line = { vatRateBp: 500 };
const aed = (cost: number, over = {}) => saleEntered(cost * 100, { ...line, ...over }, s) / 100;

describe('v1.137: a part’s price from its cost — three steps, to five dirhams', () => {
  it('45 % to 50 AED, 20 % to 200, 10 % over it', () => {
    expect([20, 50, 100, 200, 300, 1000].map((c) => aed(c))).toEqual([30, 75, 120, 240, 330, 1100]);
  });
  it('never at the cost or under it; a cheap piece of several — to a whole dirham', () => {
    for (let c = 1; c < 600; c++) expect(aed(c)).toBeGreaterThan(c);
    expect([aed(2), aed(2, { qty: 10 }), aed(2.2, { qty: 10 })]).toEqual([5, 3, 3]);
    expect(roundSale(500, 500)).toBe(1000);
  });
  it('typed with VAT — the sum with VAT is the round one; the garage’s own steps', () => {
    expect(salePrice(10_000, line, { ...s, pricesIncludeVat: true })).toEqual({ unitPriceFils: 11_905, unitGrossFils: 12_500 });
    expect(saleEntered(10_000, line, { ...s, partMarkup: [0, 5000, 0] })).toBe(15_000);
  });
  it('about what a part sold cost: the step it came from', () => {
    for (const c of [1000, 5000, 10_000, 20_000, 40_000]) expect(costOfSale(saleEntered(c, line, s), {})).toBeCloseTo(c, -3);
    // …and priced again it comes to the same sum
    for (const p of [15, 40, 75, 100, 120, 145, 240, 260, 330, 1100]) expect(saleEntered(costOfSale(p * 100, {}), line, s)).toBe(p * 100);
  });
  it('the rough price lies in its range', () => {
    for (let c = 20; c < 300; c++) {
      const r = roughSale({ ...line, qty: 1, kind: 'part' } as OrderItem, { costFils: c * 100, loFils: c * 95, hiFils: c * 107 } as never, s);
      expect(r.lo <= r.entered && r.entered <= r.hi, `${c}: ${r.lo} ${r.entered} ${r.hi}`).toBe(true);
    }
  });
  it('a price the app put before follows a new cost; one by hand does not', () => {
    const i = { kind: 'part', costPriceFils: 10_000, unitPriceFils: 13_500 } as OrderItem;
    expect(pricedByApp(i, { defaultMarkupBp: 3500 })).toBe(true);
    expect(pricedByApp(i, { defaultMarkupBp: 3000 })).toBe(false);
    expect(pricedByApp({ ...i, costBy: { offer: 'x', fils: 10_000, price: 13_500 } }, { defaultMarkupBp: 3000 })).toBe(true);
  });
});

describe('v1.137: the name says another part', () => {
  it('a side, a volume, a set, a number, a count, another part — yes', () => {
    for (const [a, b] of [['FOG LAMP LEFT', 'FOG LAMP RIGHT'], ['ENGINE OIL 4L', 'ENGINE OIL 5 L'], ['BRAKE PAD', 'BRAKE PAD SET'], ['BATTERY 70AH', 'BATTERY 90AH'], ['BUSH × 2', 'BUSH × 4'], ['BRAKE PAD', 'BRAKE DISC'], ['WATER PUMP', 'FUEL PUMP'], ['AIR FILTER', 'CABIN FILTER'], ['ENGINE MOUNT', 'TRANSMISSION MOUNT'], ['DOOR LOCK', 'WINDOW REGULATOR'], ['BRAKE PAD', 'BRAKE PAD SENSOR'], ['ENGINE OIL 5W30', 'ENGINE OIL 0W20'], ['TYRE 225/55 R17', 'TYRE 235/55 R17']]) expect(nameMoved(a, b), `${a} → ${b}`).toBe(true);
  });
  it('the same part in other words — no', () => {
    for (const [a, b] of [['FR BRAKE PADS', 'FRONT BRAKE PAD'], ['FOG LAMP LH & RH', 'FOG LAMP LEFT & RIGHT'], ['FOG LAMP BOTH', 'FOG LAMP LEFT & RIGHT'], ['OIL 4 LTR', 'OIL 4L'], ['BRAKE PAD GENUINE', 'BRAKE PAD'], ['PAD FRONT BRAKE', 'FRONT BRAKE PAD'], ['BREAK PAD', 'BRAKE PAD'], ['STABILISER LINK', 'STABILIZER LINK'], ['HEAD LIGHT LEFT', 'HEADLIGHT LEFT'], ['ENGINE OIL 5W-30', 'ENGINE OIL 5W30'], ['TYRE 225/55 R17', 'TYRE 225/55R17'], ['FRONT SHOCK', 'FRONT SHOCK ABSORBER'], ['ФИЛЬТР МАСЛА', 'OIL FILTER']]) expect(nameMoved(a, b), `${a} → ${b}`).toBe(false);
    expect([nameMoved('SPARK PLUG X4', 'SPARK PLUG', 4), nameMoved('SPARK PLUG X4', 'SPARK PLUG', 6)]).toEqual([false, true]);
  });
  it('the line: his last request counts, the AI’s own correction does not', () => {
    const i = { id: 'i', kind: 'part', qty: 1, titleEn: 'FUEL PUMP', supplierId: 's', costPriceFils: 100, approvalState: 'draft', offers: [{ id: 'o', supplierId: 's', msg: 'm', costFils: 100 }] } as unknown as OrderItem;
    const ask = (id: string, at: string, name?: string) => ({ id, supplierId: 's', items: ['i'], at, ...(name ? { names: { i: name } } : {}) }) as PartAsk;
    expect(askedOtherwise(i, [ask('a', '1', 'WATER PUMP')])).toEqual({ supplierId: 's', was: 'WATER PUMP' });
    expect(askedOtherwise(i, [ask('a', '1', 'WATER PUMP'), ask('c', '2')])).toBeUndefined();
    expect(askedOtherwise({ ...i, aiName: { from: 'FULE PMP', to: 'FUEL PUMP', at: '' } }, [ask('a', '1', 'FULE PMP')])).toBeUndefined();
  });
});

describe('v1.137: sold under its cost', () => {
  const i = (over: Partial<OrderItem>) => ({ kind: 'part', qty: 1, unitPriceFils: 10_000, costPriceFils: 12_000, vatRateBp: 500, approvalState: 'approved', ...over }) as OrderItem;
  it('by how much, with VAT, all its pieces; free on purpose, its cost not known, off the job — not', () => {
    expect([lineLoss(i({})), lineLoss(i({ qty: 3 })), lineLoss(i({ purchaseVatFils: 0 })), lineLoss(i({ costPriceFils: 9_000 }))]).toEqual([2_100, 6_300, 1_500, 0]);
    for (const over of [{ unitPriceFils: 0, zeroByHand: true }, { costPriceFils: undefined }, { approvalState: 'declined' }, { customerSupplied: true }, { kind: 'labor' }] as Partial<OrderItem>[]) expect(lineLoss(i(over))).toBe(0);
  });
});

describe('v1.137: what the shop asks now of a line agreed', () => {
  const o = (id: string, fils: number | undefined, over = {}) => ({ id, supplierId: 's', msg: id, kind: 'oem', ...(fils ? { costFils: fils } : { na: true }), ...over }) as PartOffer;
  const i = { approvalState: 'approved', supplierId: 's', costPriceFils: 300, offers: [o('a', 300)] } as unknown as OrderItem;
  const by = { ...i, costBy: { offer: 'a', fils: 300, kind: 'oem' as const } };
  it('another price — said; the same again — taken off; «not available» in between does not lose it', () => {
    expect(shopNowOf(i, [o('b', 330)], 's')).toMatchObject({ fils: 330, was: 300 });
    // v1.138: two brands of the kind — the one agreed, not the cheapest
    const br = (id: string, fils: number, brand: string) => ({ ...o(id, fils), brand });
    expect(shopNowOf({ ...i, offers: [br('a', 200, 'AA'), br('b', 300, 'BB')] }, [br('c', 200, 'AA'), br('d', 330, 'BB')], 's')).toMatchObject({ fils: 330, was: 300, offer: 'd' });
    expect(shopNowOf({ ...by, offers: [o('n', undefined)] }, [o('b', 340)], 's')).toMatchObject({ fils: 340, was: 300 });
    const said = { ...by, offers: [o('b', 330)], shopNow: { fils: 330, was: 300, offer: 'b', supplierId: 's', at: '' } };
    expect(shopNowOf(said, [o('c', 300)], 's')).toBeUndefined();
    expect(shopNowOf(said, [o('b', 330)], 's')).toBe('same');
  });
  it('a draft again: taken off once he is back at its price', () => {
    const d = { ...i, approvalState: 'draft' as const, offers: [o('b', 330)], shopNow: { fils: 330, was: 300, offer: 'b', supplierId: 's', at: '' } };
    expect(shopNowOf(d, [o('c', 300)], 's')).toBeUndefined();
    expect(shopNowOf(d, [o('c', 310)], 's')).toBe('same');
  });
});
