import { describe, expect, it } from 'vitest';
import { parseAed } from './money';
import { typedPrice } from './quickAdd';

/* v1.18.3 — the stress audit of 30/11, Д3 / Ж3: an amount as people type it, never rounded. */
describe('parseAed', () => {
  const cases: [string, number | null][] = [
    ['1,250', 125_000],
    ['12.500', 1_250_000],
    ['12.345', 1_234_500],
    ['1,250.00', 125_000],
    ['1.250,50', 125_050],
    ['12 500,50', 1_250_050],
    ['1 234,50', 123_450],
    ['1,250,000', 125_000_000],
    ['1234.5', 123_450],
    ['450,50', 45_050],
    ['450,5', 45_050],
    ['45', 4_500],
    ['0,50', 50],
    ['.5', 50],
    ['80 AED', 8_000],
    ['-120', -12_000],
    ['1,2345', null],
    ['12.3456', null],
    ['0.500', null],
    ['1,25,0', null],
    ['1,250.005', null],
    ['abc', null],
    ['', null],
    ['1.250.50', null],
  ];
  for (const [text, fils] of cases) it(`«${text}» → ${fils}`, () => expect(parseAed(text)).toBe(fils));
  it('agrees with the quick sheet’s «-- price»', () => {
    for (const x of ['1,200', '450,50', '1 200', '12,500.50']) expect(typedPrice(`GEAR OIL -- ${x}`).priceFils).toBe(parseAed(x));
  });
});

import { vatInside } from './expenseParts';
describe('vatInside (Д6)', () => {
  it('is the 5 % inside the sum paid', () => {
    expect(vatInside(10_500)).toBe(500);
    expect(vatInside(50_000)).toBe(2_381);
    expect(vatInside(0)).toBe(0);
  });
});
