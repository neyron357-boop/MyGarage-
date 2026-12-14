import { describe, expect, it } from 'vitest';
import { mergeSeen, paperSeen, productOf, receiptSeen, sameThing, seenAmount, shelfRead, type ShelfSeen } from './shelfRead';
import type { PaperItem, StockPart } from './types';

// Made-up shelves, products and papers (no photo of the garage's).
const part = (id: string, extra: Partial<StockPart>): StockPart => ({ id, name: id, qty: 0, createdAt: '2026-11-01T08:00:00Z', ...extra });
const ultra = part('u', { name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '5W-30', packL: 4 });
const ultra5 = part('u5', { name: 'SAMPLELUBE ULTRA 5W-30 5L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '5W-30', packL: 5 });
const classic = part('c', { name: 'SAMPLELUBE CLASSIC 10W-40 4L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '10W-40', packL: 4 });
const filter = part('f', { name: 'OIL FILTER SF-7741', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-7741' });

describe('v1.78: what the app takes of the AI\'s count of a shelf', () => {
  it('oils, fluids and filters — counted, named in capitals, the can and grade kept; the rest left out', () => {
    const seen = shelfRead({
      isShelf: true,
      items: [
        { name: 'Samplelube Ultra 5W-30 4L', brand: 'Samplelube', role: 'engineOil', grade: '5W-30', litres: 4, count: 5, sure: 0.9 },
        { name: 'SAMPLEFILT OIL FILTER SF-7741', brand: 'SAMPLEFILT', role: 'oilFilter', partNumber: 'SF-7741', count: 4, sure: 0.95 },
        { name: 'ENGINE FLUSH ADDITIVE', role: 'additive', count: 3, sure: 0.9 },
      ],
    });
    expect(seen).toEqual([
      { name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', packL: 4, count: 5 },
      { name: 'SAMPLEFILT OIL FILTER SF-7741', brand: 'SAMPLEFILT', role: 'oilFilter', partNumber: 'SF-7741', count: 4 },
    ]);
  });
  it('the same product seen twice (a case beside the cans) — one, counts added', () => {
    const seen = shelfRead({
      isShelf: true,
      items: [
        { name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', litres: 4, count: 5, sure: 0.9 },
        { name: 'SAMPLELUBE ULTRA 5W-30', brand: 'SAMPLELUBE', role: 'engineOil', grade: '5W-30', litres: 4, count: 4, sure: 0.8 },
      ],
    });
    expect(seen).toHaveLength(1);
    expect(seen[0].count).toBe(9);
  });
  it('unsure or impossible counts — listed, marked, the count left to the manager', () => {
    const [low, wall] = shelfRead({
      isShelf: true,
      items: [
        { name: 'COOLANT GREEN 5L', role: 'coolant', litres: 5, count: 6, sure: 0.4 },
        { name: 'OIL FILTER SF-1000', role: 'oilFilter', partNumber: 'SF-1000', count: 5000, sure: 0.9 },
      ],
    });
    expect(low).toMatchObject({ count: 6, unsure: true });
    expect(wall).toMatchObject({ count: 0, unsure: true });
  });
  it('an open can — its litres; a barcode is not a filter\'s number; not a shelf — nothing', () => {
    const [oil, f] = shelfRead({
      isShelf: true,
      items: [
        { name: 'SAMPLELUBE CLASSIC 10W-40 4L', role: 'engineOil', litres: 4, count: 2, openLitres: 1.5, sure: 0.9 },
        { name: 'AIR FILTER', role: 'airFilter', partNumber: '4006633123456', count: 2, sure: 0.9 },
      ],
    });
    expect(oil.openL).toBe(1.5);
    expect(f.partNumber).toBeUndefined();
    expect(shelfRead({ isShelf: false, items: [{ name: 'X 5W-30', role: 'engineOil', count: 1, sure: 1 }] })).toEqual([]);
    expect(shelfRead(null)).toEqual([]);
  });
});

describe('v1.78: which product a thing is', () => {
  const seen = (s: Partial<ShelfSeen>): ShelfSeen => ({ name: '', role: 'engineOil', count: 1, ...s });
  it('by its number; another can size or grade — another product', () => {
    expect(sameThing(seen({ name: 'SF-7741 FILTER', role: 'oilFilter', partNumber: 'SF 7741' }), filter)).toBe(3);
    expect(sameThing(seen({ name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', packL: 4 }), ultra5)).toBe(0);
    expect(sameThing(seen({ name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', packL: 4 }), classic)).toBe(0);
    expect(productOf(seen({ name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', grade: '5W-30', packL: 4 }), [ultra, ultra5, classic, filter])?.id).toBe('u');
  });
  it('a paper\'s line with the maker in its name — the product with the maker apart', () => {
    expect(productOf(seen({ name: 'SAMPLELUBE ULTRA 5W-30 4L', grade: '5W-30', packL: 4 }), [ultra, classic])?.id).toBe('u');
    const named = part('n', { name: 'ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '5W-30', packL: 4 });
    expect(productOf(seen({ name: 'SAMPLELUBE ULTRA 5W-30 4L', grade: '5W-30', packL: 4 }), [named, classic])?.id).toBe('n');
  });
  it('one name spaced two ways is one product; nothing like it — a new one', () => {
    const a = part('p', { name: 'SAMPLE PRO DS 5W-30 4L', role: 'engineOil', grade: '5W-30', packL: 4 });
    expect(sameThing(seen({ name: 'SAMPLE PRODS 5W-30 4L', grade: '5W-30', packL: 4 }), a)).toBe(2);
    expect(productOf(seen({ name: 'OTHERLUBE MAX 0W-20 1L', grade: '0W-20', packL: 1 }), [ultra, classic])).toBeUndefined();
  });
  it('the amount: full cans × the can + the open one; pieces', () => {
    expect(seenAmount({ role: 'engineOil', count: 3, packL: 4, openL: 2.5 })).toBe(14.5);
    expect(seenAmount({ role: 'engineOil', count: 3 }, 5)).toBe(15);
    expect(seenAmount({ role: 'oilFilter', count: 4 })).toBe(4);
  });
  it('the same thing twice in a list — merged', () => {
    const m = mergeSeen([seen({ name: 'X ULTRA 5W-30 4L', brand: 'X', packL: 4, count: 2 }), seen({ name: 'X ULTRA 5W-30 4L', brand: 'X', packL: 4, count: 3, openL: 1 })]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ count: 5, openL: 1 });
  });
});

describe('v1.78: a supplier\'s paper and a receipt — their oils and filters', () => {
  it('the paper\'s lines: roles by name, the can, the cost of one; work and other parts left out', () => {
    const lines = [
      { name: 'SAMPLELUBE ULTRA 5W-30 4L', qty: 6, unitFils: 9000, brand: 'SAMPLELUBE' },
      { name: 'FRONT BRAKE PADS', qty: 1, unitFils: 15000 },
      { name: 'OIL FILTER SF-7741', qty: 10, totalFils: 25000, partNumber: 'SF-7741' },
      { name: 'ENGINE OIL CHANGE SERVICE', qty: 1, unitFils: 5000, service: true },
    ] as PaperItem[];
    expect(paperSeen(lines)).toEqual([
      { n: 0, name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', count: 6, brand: 'SAMPLELUBE', grade: '5W-30', packL: 4, costFils: 9000 },
      { n: 2, name: 'OIL FILTER SF-7741', role: 'oilFilter', count: 10, partNumber: 'SF-7741', costFils: 2500 },
    ]);
  });
  it('a receipt\'s lines — names, counts, the price when kept', () => {
    expect(receiptSeen([{ name: 'ATF 1L', qty: 4 }, { name: 'WIPER BLADE', qty: 2 }])).toEqual([{ n: 0, name: 'ATF 1L', role: 'gearOil', count: 4, packL: 1 }]);
    expect(receiptSeen([{ name: 'COOLANT 5L', qty: 2, unitFils: 3500 }])).toEqual([{ n: 0, name: 'COOLANT 5L', role: 'coolant', count: 2, packL: 5, costFils: 3500 }]);
  });
});
