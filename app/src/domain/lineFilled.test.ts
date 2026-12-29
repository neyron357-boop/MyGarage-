import { describe, expect, it } from 'vitest';
import { lineFilled } from './lineFilled';

const part = { kind: 'part', unitPriceFils: 13_000, costPriceFils: 10_000 } as const;

describe('lineFilled (v1.126, №144)', () => {
  it('a part — its price and its cost', () => {
    expect(lineFilled(part)).toBe(true);
    expect(lineFilled({ ...part, costPriceFils: undefined })).toBe(false);
    expect(lineFilled({ ...part, unitPriceFils: 0 })).toBe(false);
    // a cost of nothing, typed, is a cost
    expect(lineFilled({ ...part, costPriceFils: 0 })).toBe(true);
    expect(lineFilled({ ...part, unitPriceFils: 0, zeroByHand: true })).toBe(true);
  });
  it('the customer’s own part has no money of ours', () => {
    expect(lineFilled({ kind: 'part', unitPriceFils: 0, customerSupplied: true })).toBe(true);
  });
  it('our work — its price; work outside — what we pay too', () => {
    expect(lineFilled({ kind: 'labor', unitPriceFils: 20_000 })).toBe(true);
    expect(lineFilled({ kind: 'labor', unitPriceFils: 20_000, outsource: { state: 'todo' } })).toBe(false);
    expect(lineFilled({ kind: 'labor', unitPriceFils: 20_000, outsource: { state: 'todo' }, costPriceFils: 9_000 })).toBe(true);
  });
  it('a labour price the app put itself is not said yet; changed by hand — it is', () => {
    const labourGuess = { fils: 20_000 } as never;
    expect(lineFilled({ kind: 'labor', unitPriceFils: 20_000, labourGuess })).toBe(false);
    expect(lineFilled({ kind: 'labor', unitPriceFils: 25_000, labourGuess })).toBe(true);
  });
  it('a price from an earlier job or from a supplier’s answer — the app’s own, not said yet', () => {
    const histPrice = { fils: 18_000 } as never;
    expect(lineFilled({ kind: 'labor', unitPriceFils: 18_000, histPrice })).toBe(false);
    expect(lineFilled({ kind: 'labor', unitPriceFils: 19_000, histPrice })).toBe(true);
    const costBy = { offer: 'o', fils: 10_000, price: 13_000 };
    expect(lineFilled({ ...part, costBy })).toBe(false);
    expect(lineFilled({ ...part, unitPriceFils: 14_000, costBy })).toBe(true);
    // what he asked is there, the customer's price typed by hand
    expect(lineFilled({ ...part, costBy: { offer: 'o', fils: 10_000 } })).toBe(true);
  });
  it('a service with nobody to pay written yet: its cost is asked still', () => {
    expect(lineFilled({ kind: 'labor', unitPriceFils: 15_000 }, true)).toBe(false);
    expect(lineFilled({ kind: 'labor', unitPriceFils: 15_000, costPriceFils: 8_000 }, true)).toBe(true);
  });
  it('a discount is not a line with a card', () => {
    expect(lineFilled({ kind: 'discount', unitPriceFils: 5_000 })).toBe(false);
  });
});
