import { describe, expect, it } from 'vitest';
import { lineFigures } from './lineFigures';
import { withMarkup } from './money';
import { priceFromEntered, rateFor } from './vat';

/** A price as the line's editors save it: typed in the line's VAT mode. */
const priced = (fils: number, mode: 'add' | 'incl' | 'none' = 'add', rate = 500) => ({ ...priceFromEntered(fils, rate, mode), vatRateBp: rateFor(mode, rate) });

describe('a line’s money, one count for its card and «+ Цена» (the line-items rework, 18/12/2026)', () => {
  it('the brief’s example: cost 100, price 130, two, VAT 5 % — 210 · 273 · 63 with VAT (60 without)', () => {
    const f = lineFigures({ kind: 'part', qty: 2, priced: priced(13000), costs: true, cost: 10000 });
    expect(f.cost).toEqual({ gross: 21000, vat: 1000, net: 20000 });
    expect(f.client).toEqual({ gross: 27300, vat: 1300, net: 26000 });
    // The job's way (v0.22: every sum with VAT): what stays, with VAT — and its share of what the customer pays.
    expect(f.profit).toEqual({ fils: 6300, pct: 23 });
    // Without VAT it is the price over the cost: 60.
    expect(f.client!.net - f.cost!.net).toBe(6000);
  });

  it('the default markup: 30 % over the cost without VAT', () => {
    expect(withMarkup(10000, 3000)).toBe(13000);
  });

  it('a seller who charged no VAT: the cost is the cost', () => {
    const f = lineFigures({ kind: 'part', qty: 2, priced: priced(13000), costs: true, cost: 10000, purchaseVatFils: 0 });
    expect(f.cost).toEqual({ gross: 20000, vat: 0, net: 20000 });
    expect(f.profit?.fils).toBe(7300);
  });

  it('a price typed with VAT keeps its sum to the fils', () => {
    const f = lineFigures({ kind: 'part', qty: 1, priced: priced(14000, 'incl'), costs: true, cost: 10000 });
    expect(f.client?.gross).toBe(14000);
  });

  it('a line without VAT: no VAT in it, the seller’s VAT on the cost stays none', () => {
    const f = lineFigures({ kind: 'part', qty: 1, priced: priced(13000, 'none'), costs: true, cost: 10000 });
    expect(f.client).toEqual({ gross: 13000, vat: 0, net: 13000 });
    expect(f.cost).toEqual({ gross: 10000, vat: 0, net: 10000 });
  });

  it('its own discount comes off what the customer pays', () => {
    const f = lineFigures({ kind: 'part', qty: 2, priced: priced(13000), lineOff: { pctBp: 1000 }, costs: true, cost: 10000 });
    expect(f.client?.gross).toBe(24570);
    expect(f.profit?.fils).toBe(3570);
  });

  it('work done here: no cost, no profit to say; work outside — what we pay them, their VAT on top', () => {
    expect(lineFigures({ kind: 'labor', qty: 1, priced: priced(20000), costs: false })).toEqual({ client: { gross: 21000, vat: 1000, net: 20000 }, cost: undefined, profit: undefined });
    const out = lineFigures({ kind: 'labor', outsource: { state: 'todo' }, qty: 1, priced: priced(20000), costs: true, cost: 15000 });
    expect(out.cost).toEqual({ gross: 15750, vat: 750, net: 15000 });
    expect(out.profit?.fils).toBe(5250);
  });

  it('nothing typed: nothing said', () => {
    expect(lineFigures({ kind: 'part', qty: 1, priced: priced(0), costs: true })).toEqual({ client: undefined, cost: undefined, profit: undefined });
  });
});
