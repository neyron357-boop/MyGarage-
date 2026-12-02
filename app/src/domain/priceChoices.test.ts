import { describe, expect, it } from 'vitest';
import { markupChoices, roundUps } from './priceChoices';

describe('the price sheet\'s choices (series 5–6)', () => {
  it('offers 20, 30 and 40 %, and the garage\'s own markup among them', () => {
    expect(markupChoices(3000)).toEqual([2000, 3000, 4000]);
    expect(markupChoices(2500)).toEqual([2000, 2500, 3000, 4000]);
    expect(markupChoices(0)).toEqual([2000, 3000, 4000]);
  });

  it('rounds up to 1, 5 and 10 AED, each once, never the price itself, never down', () => {
    expect(roundUps(39176)).toEqual([39200, 39500, 40000]);
    expect(roundUps(39500)).toEqual([40000]);
    expect(roundUps(39200)).toEqual([39500, 40000]);
    expect(roundUps(40000)).toEqual([]);
    expect(roundUps(10)).toEqual([100, 500, 1000]);
    expect(roundUps(0)).toEqual([]);
  });
});
