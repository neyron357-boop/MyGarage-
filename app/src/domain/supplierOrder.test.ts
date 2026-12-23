import { describe, expect, it } from 'vitest';
import { bestOffer, buyable, buyChoice, collectOf, collectWhens, orderable, orderKind, stillText, supplierOrderText, takenFirst, toBuy } from './supplierOrder';

describe('the order to a supplier (audit 27/11)', () => {
  it('the car, each part as offered with its price, when it is collected — in English', () => {
    const text = supplierOrderText({ title: 'Toyota Camry 2018', vin: 'JTNB11HK103456789' }, [
      { name: 'FRONT BRAKE PADS', qty: 1, kind: 'oem', costFils: 18000 },
      { name: 'OIL FILTER', qty: 2, kind: 'aftermarket', brand: 'TRW' },
    ], { by: 'pickup', at: 'today at 16:00' });
    expect(text).toBe('*Toyota Camry 2018* · VIN JTNB11HK103456789\n\nORDER — please prepare:\n1. FRONT BRAKE PADS (original) — 180.00 AED + VAT\n2. OIL FILTER (copy TRW) × 2\n\nWe will collect today at 16:00.\nThank you!');
    expect(supplierOrderText({ title: 'Nissan Patrol' }, [{ name: 'BATTERY', qty: 1 }], { by: 'deliver' })).toMatch(/Please deliver to the garage\.\nThank you!$/);
  });

  // v1.113 (the calm-decisions audit, A2, A4, A6, A19)
  it('ORDER and the job’s number; each price + VAT, the total with VAT as it is asked at the door', () => {
    const lines = [{ name: 'FRONT BRAKE PADS', qty: 2, kind: 'oem', costFils: 18000 }, { name: 'OIL FILTER', qty: 1, costFils: 2500 }];
    const text = supplierOrderText({ title: 'Toyota Camry 2018', number: 512 }, lines, { by: 'deliver' }, undefined, { sum: 40425, vat: 1925 });
    expect(text.split('\n').slice(2, 6)).toEqual(['ORDER 512 — please send:', '1. FRONT BRAKE PADS (original) × 2 — 180.00 AED + VAT each', '2. OIL FILTER — 25.00 AED + VAT', 'Total with VAT: 404.25 AED']);
    // a shop that sells without VAT
    const bare = supplierOrderText({ title: 'Kia Rio', number: 7 }, lines.map((l) => ({ ...l, noVat: true })), { by: 'deliver' }, undefined, { sum: 38500, vat: 0 });
    expect(bare).toContain('1. FRONT BRAKE PADS (original) × 2 — 180.00 AED each, no VAT');
    expect(bare).toContain('Total: 385.00 AED, no VAT');
    // a part without a price: no total is made up
    expect(supplierOrderText({ title: 'Kia Rio' }, [...lines, { name: 'BELT', qty: 1 }], { by: 'deliver' }, undefined, { sum: 40425, vat: 1925 })).not.toContain('Total');
    // v1.115 (№131, «убрать вопросы по умолчанию»): the order asks nothing — not of a used part either
    for (const by of [{ by: 'deliver' as const }, { by: 'pickup' as const, at: 'tomorrow' }]) expect(supplierOrderText({ title: 'Kia Rio', number: 7 }, [{ name: 'ENGINE', qty: 1, kind: 'used' }], by)).not.toContain('?');
  });
  it('an old price asked again is not an order', () => {
    expect(stillText({ title: 'Kia Rio', number: 7 }, [{ name: 'BELT', qty: 1, costFils: 9000 }])).toBe('*Kia Rio*\n\nJOB 7 — is your price still the same?\n1. BELT — 90.00 AED + VAT\n\nPRICE ONLY — not an order yet.');
  });
});

describe('the kind said in the order (v1.98, note #88)', () => {
  it('the line’s description first — GENUINE is «original», whatever the offer guessed', () => {
    expect(orderKind({ detail: 'GENUINE' }, { kind: 'aftermarket', unsure: true })).toBe('oem');
    expect(orderKind({ detail: 'AFTERMARKET · WARRANTY 3 MONTHS' }, { kind: 'oem' })).toBe('aftermarket');
    expect(orderKind({ detail: 'USED' })).toBe('used');
  });
  it('no description: the kind the supplier said; one nobody said — none', () => {
    expect(orderKind({}, { kind: 'oem' })).toBe('oem');
    expect(orderKind({ detail: 'LEFT SIDE' }, { kind: 'used' })).toBe('used');
    expect(orderKind({}, { kind: 'aftermarket', unsure: true })).toBeUndefined();
    expect(orderKind({})).toBeUndefined();
  });
  it('the order of the screenshot: «(original)», not «(copy)»', () => {
    const kind = orderKind({ detail: 'GENUINE' }, { kind: 'aftermarket', unsure: true });
    expect(supplierOrderText({ title: 'Mazda CX-9 2015' }, [{ name: 'FRONT RIGHT WHEEL BEARING', qty: 1, kind, costFils: 30000 }], { by: 'deliver' })).toContain('1. FRONT RIGHT WHEEL BEARING (original) — 300.00 AED');
  });
});

describe('any part, any supplier (v1.108, note №118)', () => {
  const offers = [
    { id: 'a', kind: 'oem' as const, costFils: 18000, supplierId: 's1' },
    { id: 'b', kind: 'aftermarket' as const, costFils: 9500, supplierId: 's2' },
    { id: 'c', kind: 'oem' as const, supplierId: 's3', na: true as const },
  ];
  it('every part of the job can be ordered — with an offer or not; not the customer’s, a refused one, one set aside', () => {
    expect(orderable({ kind: 'part', approvalState: 'draft' })).toBe(true);
    expect(toBuy({ kind: 'part', approvalState: 'approved', procurementStatus: 'needed' })).toBe(true);
    expect([orderable({ kind: 'part', approvalState: 'approved', procurementStatus: 'ordered' }), toBuy({ kind: 'part', approvalState: 'approved', procurementStatus: 'ordered' })]).toEqual([true, false]);
    for (const x of [{ kind: 'labor' as const, approvalState: 'approved' as const }, { kind: 'part' as const, approvalState: 'approved' as const, customerSupplied: true }, { kind: 'part' as const, approvalState: 'declined' as const }, { kind: 'part' as const, approvalState: 'draft' as const, unconfirmed: 'group' as const }, { kind: 'part' as const, approvalState: 'draft' as const, unconfirmed: true as const }]) expect(orderable(x)).toBe(false);
  });
  it('as offered: the line’s own supplier first, else the best offer, else what the line says', () => {
    expect(buyChoice({ offers })).toMatchObject({ supplierId: 's2', costFils: 9500 });
    expect(buyChoice({ offers, supplierId: 's1', costPriceFils: 18000 })).toMatchObject({ supplierId: 's1', costFils: 18000 });
    expect(buyChoice({ supplierId: 's9', costPriceFils: 4000 })).toEqual({ supplierId: 's9', costFils: 4000 });
    expect(buyChoice({})).toEqual({ supplierId: undefined, costFils: undefined });
  });
  it('the line’s supplier keeps the price it stands at — bargained down, typed, off the history — whoever offered cheaper since', () => {
    // bargained: 160 instead of the 180 offered
    expect(buyChoice({ offers, supplierId: 's1', costPriceFils: 16000 })).toMatchObject({ supplierId: 's1', offer: { id: 'a' }, costFils: 16000 });
    expect(buyChoice({ offers, supplierId: 's1', costPriceFils: 16000 }, 's1')).toMatchObject({ supplierId: 's1', costFils: 16000 });
    // off the history, never asked on this job: theirs, not the cheaper answer of another
    expect(buyChoice({ offers, supplierId: 's9', costPriceFils: 20000 })).toEqual({ supplierId: 's9', costFils: 20000 });
    // two kinds of theirs: the one the cost is of
    const two = [...offers, { id: 'd', kind: 'aftermarket' as const, costFils: 7000, supplierId: 's1' }];
    expect(buyChoice({ offers: two, supplierId: 's1', costPriceFils: 7500 }).offer?.id).toBe('d');
    // picked for the line and no cost yet — their own price
    expect(buyChoice({ offers, supplierId: 's1' })).toMatchObject({ supplierId: 's1', costFils: 18000 });
    // they said «not available» and nothing else: the best of the others
    expect(buyChoice({ offers, supplierId: 's3', costPriceFils: 18000 })).toMatchObject({ supplierId: 's2', offer: { id: 'b' }, costFils: 9500 });
  });
  it('taken at first: what the customer agreed to; none agreed yet, or he is not asked — all that is still to be bought', () => {
    const agreed = { kind: 'part' as const, approvalState: 'approved' as const };
    const draft = { kind: 'part' as const, approvalState: 'draft' as const };
    const bought = { kind: 'part' as const, approvalState: 'approved' as const, procurementStatus: 'ordered' as const };
    const picked = (parts: (typeof agreed | typeof draft | typeof bought)[], asked: boolean) => parts.map(takenFirst(parts, asked));
    expect(picked([agreed, draft, bought], true)).toEqual([true, false, false]);
    expect(picked([draft, draft, bought], true)).toEqual([true, true, false]);
    expect(picked([agreed, draft], false)).toEqual([true, true]);
  });
  it('one supplier for all: their own price; else the line’s, with whose it is', () => {
    expect(buyChoice({ offers }, 's1')).toMatchObject({ supplierId: 's1', offer: { id: 'a' }, costFils: 18000 });
    expect(buyChoice({ offers }, 's1').priceOf).toBeUndefined();
    // nothing offered by them: the best price known, another supplier's — said so
    expect(buyChoice({ offers }, 's7')).toEqual({ supplierId: 's7', costFils: 9500, priceOf: 's2' });
    expect(buyChoice({ offers, supplierId: 's1', costPriceFils: 17000 }, 's7')).toEqual({ supplierId: 's7', costFils: 17000, priceOf: 's1' });
    // the garage's own cost, nobody's in particular
    expect(buyChoice({ costPriceFils: 4000 }, 's7')).toEqual({ supplierId: 's7', costFils: 4000 });
    expect(buyChoice({}, 's7')).toEqual({ supplierId: 's7', costFils: undefined });
    // «нет в наличии» of theirs is no offer
    expect(buyChoice({ offers }, 's3')).toMatchObject({ supplierId: 's3', costFils: 9500, priceOf: 's2' });
  });
  it('collected today at 17:00 — only while there is time for it (Dubai)', () => {
    expect(collectWhens('2026-12-22T08:00:00.000Z')).toEqual(['soon', 'evening', 'morning', 'deliver']);
    expect(collectWhens('2026-12-22T12:45:00.000Z')).toEqual(['soon', 'morning', 'deliver']);
    expect(collectOf('evening', '2026-12-22T08:00:00.000Z')).toEqual({ by: 'pickup', at: 'today at 17:00', expectedAt: '2026-12-22T13:00:00.000Z' });
    // late in the evening by UTC it is the next day in Dubai already
    expect(collectOf('morning', '2026-12-22T21:00:00.000Z')).toEqual({ by: 'pickup', at: 'tomorrow at 9:00', expectedAt: '2026-12-24T05:00:00.000Z' });
    expect(collectOf('deliver')).toEqual({ by: 'deliver' });
  });
});

describe('what to buy and the offer picked first', () => {
  const offers = [
    { id: 'a', kind: 'oem' as const, costFils: 18000, supplierId: 's1' },
    { id: 'b', kind: 'aftermarket' as const, costFils: 9500, supplierId: 's2' },
    { id: 'c', kind: 'oem' as const, supplierId: 's3', na: true as const },
  ];
  it('a part not bought yet, with an offer from a supplier', () => {
    expect(buyable({ kind: 'part', approvalState: 'approved', offers })).toBe(true);
    expect(buyable({ kind: 'part', approvalState: 'approved', procurementStatus: 'ordered', offers })).toBe(false);
    expect(buyable({ kind: 'part', approvalState: 'declined', offers })).toBe(false);
    expect(buyable({ kind: 'labor', approvalState: 'approved', offers })).toBe(false);
    expect(buyable({ kind: 'part', approvalState: 'approved', offers: [offers[2]] })).toBe(false);
  });
  it('the line’s own offer first, else the cheapest', () => {
    expect(bestOffer({ offers, supplierId: 's1', costPriceFils: 18000 })?.id).toBe('a');
    expect(bestOffer({ offers })?.id).toBe('b');
    expect(bestOffer({ offers: [offers[2]] })).toBeUndefined();
  });
});
