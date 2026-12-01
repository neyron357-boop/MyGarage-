import { describe, expect, it } from 'vitest';
import { takesPrice } from './linePrices';
import { matchPartName } from './partsVocab';

/* v1.18.4 — the stress audit of 30/11, block Б: a word begun is not «put right» into a stump (Б5); a part's price from a
   suggestion only from this car, customer or model (Б3). */
describe('Б5: a word begun', () => {
  it('«колод» stays «колод» — no «КОЛОДК»', () => {
    const m = matchPartName('колод');
    expect(m.changed).toBe(false);
    expect(m.fixed.toUpperCase()).not.toBe('КОЛОДК');
  });
  it('a real typo is still put right', () => {
    expect(matchPartName('brak pads').changed).toBe(true);
  });
});

describe('Б3: whose price a part takes by itself', () => {
  it('this car, this customer, this model — yes; a make, any job, the list — no', () => {
    expect(['car', 'customer', 'model', 'make', 'any', 'list'].map((f) => takesPrice('part', f as never))).toEqual([true, true, true, false, false, false]);
    expect(takesPrice('labor', 'any')).toBe(true);
  });
});
