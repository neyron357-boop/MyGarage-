import { describe, expect, it } from 'vitest';
import { customerOptions, detailShort, detailWith, mergeOffers, offerAge, offerDetail, offerFacts, shopTiles, stockCard, takenOffer, takeShop, type ShopCard } from './partShop';
import { autoDetailOf } from './autoDetail';
import { warrantyIn } from './lineDetail';
import type { OrderItem, PartOffer } from './types';

const creek: PartOffer = { id: 'o1', kind: 'aftermarket', costFils: 25000, supplierId: 'creek', note: 'ready in shop' };
const union: PartOffer = { id: 'o2', kind: 'aftermarket', costFils: 31000, supplierId: 'union', unsure: true, brand: 'KOREA' };
const falcon: PartOffer = { id: 'o3', kind: 'used', costFils: 18000, supplierId: 'falcon', note: '1 HOUR ORDER warranty 1 month' };
const card: ShopCard = { supplierId: 'creek', cost: 25000, noBuyVat: false, price: 27500, detail: 'AFTERMARKET · WARRANTY 6 MONTHS' };
const sale = (c: number) => Math.round((c * 1.2) / 500) * 500;
const how = { handPrice: false, sale };

describe('v1.160: what an offer says besides its price', () => {
  it('the hours, the warranty, the country, here now — each out of the words', () => {
    expect(offerFacts(falcon)).toEqual({ kind: 'used', months: 1, hours: 1, rest: '' });
    expect(offerFacts(creek)).toEqual({ kind: 'aftermarket', here: true, rest: '' });
    expect(offerFacts(union)).toEqual({ country: 'KOREA', rest: '' });
    expect(offerFacts({ kind: 'aftermarket', brand: 'KYB', days: 2, note: 'need sample, japan' })).toEqual({ kind: 'aftermarket', brand: 'KYB', country: 'JAPAN', days: 2, rest: 'need sample' });
    expect(offerFacts({ kind: 'oem', days: 0 })).toEqual({ kind: 'oem', days: 0, rest: '' });
  });
  it('nothing made up: «not in stock», «us», a return in days', () => {
    expect(offerFacts({ kind: 'oem', note: 'not in stock' }).here).toBeUndefined();
    expect(offerFacts({ kind: 'oem', note: 'call us first' })).toEqual({ kind: 'oem', rest: 'call us first' });
    expect(offerFacts({ kind: 'oem', note: '7 days return' }).months).toBeUndefined();
    expect(offerFacts({ kind: 'oem', note: 'ready', days: 3 })).toEqual({ kind: 'oem', days: 3, rest: '' });
  });
  it('a warranty in words, its months', () => {
    expect(warrantyIn('USED · WARRANTY 3 MONTHS')).toEqual({ said: 'WARRANTY 3 MONTHS', months: 3 });
    expect(warrantyIn('1 year warranty')?.months).toBe(12);
    expect(warrantyIn('warranty 10 days')?.months).toBeUndefined();
    expect(warrantyIn('no warranty')).toEqual({ said: 'no warranty' });
    expect(warrantyIn('6 months old')).toBeUndefined();
  });
});

describe('v1.160 (№39, №40): a shop touched takes everything together', () => {
  it('«Б/у» taken is USED in the description, with its own warranty and price', () => {
    expect(takeShop(card, { supplierId: 'falcon', offer: falcon }, { ...how, prev: creek })).toEqual({
      next: { supplierId: 'falcon', cost: 18000, noBuyVat: false, price: 21500, detail: 'USED · WARRANTY 1 MONTH' },
      was: {},
    });
  });
  it('a price typed by hand gives way and is said; one the markup put is not', () => {
    expect(takeShop({ ...card, price: 30000 }, { supplierId: 'falcon', offer: falcon }, { ...how, handPrice: true, prev: creek }).was).toEqual({ price: 30000 });
    expect(takeShop({ ...card, price: 21500 }, { supplierId: 'falcon', offer: falcon }, { ...how, handPrice: true, prev: creek }).was).toEqual({});
  });
  it('a cost typed by hand gives way and is said', () => {
    expect(takeShop({ ...card, cost: 24000 }, { supplierId: 'falcon', offer: falcon }, how).was).toEqual({ cost: 24000 });
  });
  it('a shop with no price: the cost of the one before is not left as its own', () => {
    const r = takeShop(card, { supplierId: 'marina' }, { ...how, prev: creek });
    expect(r.next).toEqual({ supplierId: 'marina', cost: undefined, noBuyVat: false, price: 27500, detail: '' });
    expect(r.was).toEqual({ cost: 25000 });
  });
  it('…with no shop before: the cost typed stays; the words too', () => {
    const r = takeShop({ ...card, supplierId: undefined, detail: 'USED · WARRANTY 1 MONTH' }, { supplierId: 'marina' }, how);
    expect(r).toEqual({ next: { ...card, supplierId: 'marina', detail: 'USED · WARRANTY 1 MONTH' }, was: {} });
  });
  it('the shop taken off: its offer’s price goes with it, a cost typed by hand stays', () => {
    expect(takeShop(card, {}, { ...how, prev: creek }).next).toMatchObject({ supplierId: undefined, cost: undefined });
    expect(takeShop({ ...card, cost: 24000 }, {}, how).next).toMatchObject({ supplierId: undefined, cost: 24000 });
  });
  it('v1.164.1: «без VAT» of a cost typed by hand gives way with it, and is said with it', () => {
    const typed = { ...card, supplierId: undefined, cost: 30000, noBuyVat: true };
    expect(takeShop(typed, { supplierId: 'creek', offer: creek }, how)).toMatchObject({ next: { cost: 25000, noBuyVat: false }, was: { cost: 30000, noBuyVat: true } });
    // a shop with no price after one: the same
    expect(takeShop({ ...card, noBuyVat: true }, { supplierId: 'marina' }, { ...how, prev: creek })).toMatchObject({ next: { cost: undefined, noBuyVat: false }, was: { cost: 25000, noBuyVat: true } });
    // the seller's own VAT — nothing to say
    expect(takeShop({ ...typed, noBuyVat: false }, { supplierId: 'creek', offer: creek }, how).was).toEqual({ cost: 30000 });
  });
  it('…the same sum typed by hand as the shop’s: «без VAT» stays; another shop’s does not come over', () => {
    expect(takeShop({ ...card, supplierId: undefined, cost: 25000, noBuyVat: true }, { supplierId: 'creek', offer: creek }, how)).toMatchObject({ next: { cost: 25000, noBuyVat: true }, was: {} });
    expect(takeShop({ ...card, noBuyVat: true }, { supplierId: 'union', offer: { ...creek, id: 'o5', supplierId: 'union' } }, { ...how, prev: creek }).next.noBuyVat).toBe(false);
  });
  it('v1.164.1: over «Со склада»: the shelf’s cost is not the shop’s; one typed by hand over it is said', () => {
    const shelf: ShopCard = { cost: 10000, noBuyVat: false, price: 12000, detail: '' };
    const x = { ...how, stock: { cost: 10000 } };
    expect(takeShop(shelf, { supplierId: 'creek', offer: creek }, x)).toEqual({ next: { supplierId: 'creek', cost: 25000, noBuyVat: false, price: 30000, detail: 'AFTERMARKET' }, was: {} });
    expect(takeShop({ ...shelf, cost: 9000 }, { supplierId: 'creek', offer: creek }, x).was).toEqual({ cost: 9000 });
    expect(takeShop(shelf, { supplierId: 'marina' }, x)).toEqual({ next: { ...shelf, supplierId: 'marina', cost: undefined }, was: { cost: 10000 } });
  });
  it('v1.164.1: «Со склада» after a shop: the shop, its cost, price and words go; a price typed by hand stays', () => {
    const line: ShopCard = { cost: 10000, noBuyVat: false, price: 12000, detail: 'USED' };
    const on: ShopCard = { supplierId: 'creek', cost: 25000, noBuyVat: true, price: 30000, detail: 'AFTERMARKET · LEFT ONLY' };
    expect(stockCard(on, line, { shop: creek })).toEqual({ ...line, detail: 'LEFT ONLY' });
    expect(stockCard({ ...on, detail: 'AFTERMARKET' }, line, { shop: creek, price: 30000 })).toEqual({ ...line, price: 30000 });
    expect(stockCard({ ...on, detail: 'LEFT ONLY' }, line, {}).detail).toBe('LEFT ONLY');
  });
  it('the description: what the shop before said goes, what was typed stays; «?» does not change the kind written', () => {
    const kyb: PartOffer = { id: 'k', kind: 'aftermarket', costFils: 1, supplierId: 'a', brand: 'KYB', note: 'japan' };
    expect(offerDetail(kyb)).toBe('AFTERMARKET · KYB · JAPAN');
    expect(detailWith('AFTERMARKET · KYB · JAPAN · LEFT ONLY', { prev: kyb, to: falcon, had: true })).toBe('USED · WARRANTY 1 MONTH · LEFT ONLY');
    expect(detailWith('AFTERMARKET · WARRANTY 6 MONTHS', { prev: creek, to: union, had: true })).toBe('AFTERMARKET · KOREA BRAND');
    expect(detailWith('USED', { prev: falcon, to: union, had: true })).toBe('KOREA BRAND');
    expect(detailWith('', { to: union, had: false })).toBe('KOREA BRAND');
    // no shop before — the warranty typed is kept
    expect(detailWith('WARRANTY 3 MONTHS', { to: creek, had: false })).toBe('AFTERMARKET · WARRANTY 3 MONTHS');
    // the car's own make is no brand to say
    expect(detailWith('', { to: { ...creek, kind: 'oem', brand: 'Nissan' }, had: false, make: 'Nissan' })).toBe('GENUINE');
    expect(detailWith('', { to: { ...creek, note: 'warranty 2 years' }, had: false })).toBe('AFTERMARKET · WARRANTY 2 YEARS');
  });
  it('which offer the card stands on: one shop’s two at one price — by the kind written', () => {
    const two = [creek, { ...creek, id: 'o9', kind: 'used' as const }];
    expect(takenOffer(two, { ...card, detail: 'USED' })?.id).toBe('o9');
    expect(takenOffer(two, card)?.id).toBe('o1');
    expect(takenOffer(two, { ...card, cost: 24000 })).toBeUndefined();
    expect(takenOffer([{ ...creek, na: true }], card)).toBeUndefined();
  });
  it('the line under the name', () => {
    expect(detailShort('Aftermarket · Warranty 6 months')).toBe('AFTERMARKET · 6 MONTHS');
    expect(detailShort('NO WARRANTY · NEED WARRANTY CARD')).toBe('NO WARRANTY · NEED WARRANTY CARD');
    expect(detailShort('')).toBe('');
  });
});

describe('v1.160 (№39): the row of shops', () => {
  const offers = [creek, union, falcon, { id: 'na', kind: 'oem' as const, supplierId: 'gone', na: true as const }, { id: 'np', kind: 'oem' as const, supplierId: 'wait' }];
  const row = (c: Partial<ShopCard>, picked: string[] = []) => shopTiles(offers, { card: { ...card, ...c }, picked, usual: ['creek', 'marina', 'gulf', 'desert', 'oasis'] });
  it('the cheapest first, then the usual ones, six in all; the order stays as one is picked', () => {
    expect(row({}).map((t) => t.key)).toEqual(['o3', 'o1', 'o2', 'marina', 'gulf', 'desert']);
    expect(row({ supplierId: 'gulf', cost: undefined }).map((t) => t.key)).toEqual(row({}).map((t) => t.key));
    expect(row({}).filter((t) => t.on).map((t) => t.key)).toEqual(['o1']);
    expect(row({ supplierId: 'gulf', cost: undefined }).filter((t) => t.on).map((t) => t.key)).toEqual(['gulf']);
  });
  it('the shop the card opened with is the first, whoever is picked', () => {
    const first = (c: Partial<ShopCard>, id: string) => shopTiles(offers, { card: { ...card, ...c }, picked: [], usual: ['creek', 'marina'], first: id }).map((t) => t.key);
    expect(first({}, 'creek')).toEqual(['o1', 'o3', 'o2', 'marina']);
    expect(first({ supplierId: 'falcon', cost: 18000 }, 'creek')).toEqual(['o1', 'o3', 'o2', 'marina']);
    expect(first({}, 'marina')[0]).toBe('marina');
  });
  it('one picked from the search stands after the offers; a cost typed over — his offer is still the one lit', () => {
    expect(row({ supplierId: 'far', cost: 1 }, ['far']).map((t) => [t.key, t.on])[3]).toEqual(['far', true]);
    expect(row({ cost: 24000 }).filter((t) => t.on).map((t) => t.key)).toEqual(['o1']);
    expect(row({ supplierId: undefined, cost: 24000 }).some((t) => t.on)).toBe(false);
  });
});

describe('v1.160 (№40): the options for the customer', () => {
  const grossOf = (o: PartOffer) => o.costFils! * 1.25;
  it('the one taken — at the card’s price and words; the shop is never in them', () => {
    const r = customerOptions([creek, union, falcon], { taken: creek, card: { detail: card.detail, gross: 30000 }, grossOf });
    expect(r).toEqual([
      { kind: 'aftermarket', months: 6, days: 0, gross: 30000 },
      { kind: 'aftermarket', country: 'KOREA', gross: 38750 },
      { kind: 'used', months: 1, days: 0, gross: 22500 },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/creek|union|falcon/i);
  });
  it('two alike are one: the one taken, else the cheaper; one not there, one with no price — none', () => {
    const a = { id: 'a', kind: 'aftermarket' as const, costFils: 20000, supplierId: 'x' };
    const b = { ...a, id: 'b', costFils: 10000, supplierId: 'y' };
    const none = { ...a, id: 'c', costFils: undefined };
    expect(customerOptions([a, b, none, { ...a, id: 'd', na: true }], { card: { detail: '' }, grossOf }).map((o) => o.gross)).toEqual([12500]);
    expect(customerOptions([a, b], { taken: a, card: { detail: 'AFTERMARKET', gross: 26000 }, grossOf }).map((o) => o.gross)).toEqual([26000]);
  });
  it('how old: today — nothing to say', () => {
    expect(offerAge('2027-01-01T05:00:00.000Z', '2027-01-01T09:00:00.000Z')).toBeUndefined();
    expect(offerAge('2026-12-29T05:00:00.000Z', '2027-01-01T09:00:00.000Z')).toBe(3);
    expect(offerAge(undefined, '2027-01-01T09:00:00.000Z')).toBeUndefined();
  });
});

describe('v1.160: the app’s own description has the offer’s warranty and country too', () => {
  const line = { kind: 'part', approvalState: 'draft', offers: [falcon, union], supplierId: 'falcon', costPriceFils: 18000, titleEn: 'ALTERNATOR' } as unknown as OrderItem;
  it('«used 180, warranty 1 month»', () => {
    expect(autoDetailOf(line)?.text).toBe('USED · WARRANTY 1 MONTH');
    expect(autoDetailOf({ ...line, offers: [{ ...falcon, note: 'call us' }] })?.text).toBe('USED');
  });
});

describe('v1.164.1: an answer come while the card was open is not lost', () => {
  const late: PartOffer = { id: 'new', kind: 'oem', costFils: 22000, supplierId: 'marina' };
  const own: PartOffer = { id: 'own', kind: 'oem', costFils: 20000 };
  const ids = (l: PartOffer[]) => l.map((o) => o.id);
  it('one’s own price stays, the shop’s answer come since is there too', () => {
    expect(ids(mergeOffers([creek, union], [creek, union, own], [creek, union, late]))).toEqual(['o1', 'o2', 'new', 'own']);
  });
  it('one swiped away does not come back; one gone from the line meanwhile — neither', () => {
    expect(ids(mergeOffers([creek, union], [union], [creek, union, late]))).toEqual(['o2', 'new']);
    expect(ids(mergeOffers([creek, union], [creek, union, own], [union]))).toEqual(['o2', 'own']);
  });
  it('an answer put right since — as the line has it; nothing changed here — the line’s list as it is', () => {
    expect(mergeOffers([creek], [creek, own], [{ ...creek, costFils: 24000 }])[0].costFils).toBe(24000);
    const now = [late, creek];
    expect(mergeOffers([creek], [creek], now)).toBe(now);
    // brought back by «Отменить» after it was swiped: in its place
    expect(ids(mergeOffers([creek, union], [creek, union], [creek, union]))).toEqual(['o1', 'o2']);
  });
});
