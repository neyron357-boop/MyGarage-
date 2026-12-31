import { describe, expect, it } from 'vitest';
import { lineFigures } from './lineFigures';
import { lastOwnCosts, lineMaterials, materialsCost, ownCostOf, withMaterials, type MaterialsFrom } from './lineMaterials';
import { shelfCost } from './shelf';
import type { OrderItem, StockPart } from './types';

// Made-up products, lines and sums.
const line = (titleEn: string, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ id: 'l1', orderId: 'o1', kind: 'labor', block: 'A', titleEn, qty: 1, unit: 'pcs', unitPriceFils: 30000, vatRateBp: 500, approvalState: 'draft', done: false, ...extra }) as OrderItem;
const part = (id: string, extra: Partial<StockPart>): StockPart => ({ id, name: id, qty: 0, createdAt: '2026-11-01T08:00:00Z', ...extra });
const ws = part('WS', { name: 'SAMPLELUBE ATF WS 4L', role: 'gearOil', brand: 'SAMPLELUBE', packL: 4, costFils: 2500 });
const hypoid = part('HYP', { name: 'SAMPLELUBE GEAR OIL 80W-90 4L', role: 'gearOil', packL: 4, costFils: 1800 });
const from = (extra: Partial<MaterialsFrom> = {}): MaterialsFrom => ({ lines: [], car: { vehicleId: 'v1', make: 'Nissan', model: 'X-Trail' }, products: [], past: [], left: new Map(), ...extra });
const gear = line('GEAR OIL CHANGE', { detail: '7LTR ATF WS' });

describe('v1.150: what the garage’s own work takes', () => {
  it('no such oil on the shelf — to buy: its litres and grade by the line’s words, the price — typed', () => {
    expect(lineMaterials(gear, from({ products: [hypoid], left: new Map([['HYP', 12]]) }))).toEqual([{ role: 'gearOil', state: 'none', grade: 'ATF WS', qty: 7 }]);
    const [m] = lineMaterials({ ...gear, ownCost: [{ role: 'gearOil', costFils: 2200 }] }, from());
    expect(m).toMatchObject({ state: 'none', qty: 7, costFils: 2200, costFrom: 'typed' });
    // 7 × 22.00 = 154.00, with VAT 161.70; of 315.00 — 153.30 stays
    const cost = materialsCost([m], 500);
    expect(cost).toEqual({ gross: 16170, vat: 770, net: 15400, whole: true });
    const f = lineFigures({ kind: 'labor', qty: 1, priced: { unitPriceFils: 30000, vatRateBp: 500 }, costs: false });
    expect(withMaterials(f, cost)).toMatchObject({ client: { gross: 31500 }, cost: { gross: 16170 }, profit: { fils: 15330, pct: 49 } });
  });
  it('on the shelf — at the shelf’s price; less of it than the line takes — said', () => {
    expect(lineMaterials(gear, from({ products: [ws], left: new Map([['WS', 12]]) }))[0]).toMatchObject({ state: 'shelf', product: { id: 'WS' }, left: 12, qty: 7, costFils: 2500, costFrom: 'shelf' });
    expect(lineMaterials(gear, from({ products: [ws], left: new Map([['WS', 3]]) }))[0]).toMatchObject({ state: 'short', left: 3 });
    expect(lineMaterials(gear, from({ products: [ws] }))[0]).toMatchObject({ state: 'short', left: 0 });
  });
  it('the product has no price — the one typed here, and its use at the invoice costs the same', () => {
    const bare = { ...gear, ownCost: [{ role: 'gearOil' as const, costFils: 2200 }] };
    expect(lineMaterials(bare, from({ products: [{ ...ws, costFils: undefined }], left: new Map([['WS', 12]]) }))[0]).toMatchObject({ state: 'shelf', costFils: 2200, costFrom: 'typed' });
    const out = { ...bare, shelf: [{ role: 'gearOil' as const, id: 'WS', qty: 7, by: 'app' as const, out: '2026-12-31T10:00:00Z' }] };
    expect(shelfCost(out)).toBe(16170);
    expect(shelfCost(out, new Map([['WS', 1000]]))).toBe(7350);
    // …and nothing for an oil not off the shelf: it is on its receipt — never twice
    expect(shelfCost(bare)).toBe(0);
    expect(shelfCost(out, undefined, new Set(['gearOil']))).toBe(0);
  });
  it('litres nobody said — asked, no sum made up; typed or this car’s last — taken', () => {
    const bare = line('GEAR OIL CHANGE');
    const [m] = lineMaterials(bare, from());
    expect(m).toEqual({ role: 'gearOil', state: 'none', qtyOpen: true });
    expect(materialsCost([{ ...m, costFils: 2200 }], 500)).toBeUndefined();
    expect(lineMaterials({ ...bare, ownCost: [{ role: 'gearOil', qty: 6.5 }] }, from())[0]).toMatchObject({ qty: 6.5, qtyTyped: true });
    const past = [{ role: 'gearOil' as const, id: 'WS', qty: 6, at: '2026-10-01T10:00:00Z', vehicleId: 'v1', words: 'GEAR OIL CHANGE' }];
    expect(lineMaterials(bare, from({ past }))[0]).toEqual({ role: 'gearOil', state: 'none', qty: 6, qtyOpen: true });
    // a can is a guess, not litres
    expect(lineMaterials(line('ENGINE OIL CHANGE WITHOUT FILTER'), from({ products: [part('E', { role: 'engineOil', name: 'E 5W-30 4L', grade: '5W-30', packL: 4 })], left: new Map([['E', 9]]) }))[0].qty).toBeUndefined();
  });
  it('the last price typed for the same oil — until another is typed; not for another grade, not a filter’s', () => {
    const last = lastOwnCosts([{ ...gear, ownCost: [{ role: 'gearOil', costFils: 2300 }] }, { ...gear, ownCost: [{ role: 'gearOil', costFils: 2000 }] }, line('ENGINE OIL CHANGE + FILTER', { ownCost: [{ role: 'oilFilter', costFils: 2500 }] })]);
    expect([...last]).toEqual([['gearOil|ATF WS', 2300]]);
    expect(lineMaterials(gear, from(), last)[0]).toMatchObject({ costFils: 2300, costFrom: 'last' });
    // emptied in the card: it does not jump back
    expect(lineMaterials({ ...gear, ownCost: [{ role: 'gearOil', costFils: 0 }] }, from(), last)[0].costFils).toBeUndefined();
    expect(lineMaterials(line('GEAR OIL CHANGE', { detail: '7LTR DEXRON VI' }), from(), last)[0].costFils).toBeUndefined();
  });
  it('the oil and its filter; one of them without a price — the sum is not whole', () => {
    const list = lineMaterials(line('ENGINE OIL CHANGE + FILTER (10K)', { detail: '4LTR 5W30', ownCost: [{ role: 'engineOil', costFils: 2000 }] }), from());
    expect(list.map((m) => [m.role, m.qty, m.costFils])).toEqual([['engineOil', 4, 2000], ['oilFilter', 1, undefined]]);
    expect(materialsCost(list, 500)).toMatchObject({ gross: 8400, whole: false });
  });
  it('bought already on a receipt; the manager’s «не с полки»; a polish, a part, a labour charge — nothing', () => {
    expect(lineMaterials(gear, from({ products: [ws], left: new Map([['WS', 12]]), bought: new Set(['gearOil']) }))[0]).toMatchObject({ state: 'receipt', qty: 7 });
    expect(lineMaterials({ ...gear, shelf: [{ role: 'gearOil', qty: 0, by: 'hand' }] }, from({ products: [ws] }))[0]).toMatchObject({ state: 'off', qty: 7 });
    for (const l of [line('POLISH'), line('GEAR OIL', { kind: 'part' }), line('LABOUR CHARGE: GEAR OIL')]) expect(lineMaterials(l, from())).toEqual([]);
  });
  it('a line handed out or with a cost counts as the garage’s own here — its card asks it before anything is saved', () => {
    expect(lineMaterials({ ...gear, outsource: { state: 'todo' }, costPriceFils: 18000 }, from())).toHaveLength(1);
  });
  it('what is kept: the litres and the price typed — not the shelf’s own', () => {
    expect(ownCostOf(lineMaterials(gear, from({ products: [ws], left: new Map([['WS', 12]]) })))).toBeUndefined();
    expect(ownCostOf(lineMaterials({ ...line('GEAR OIL CHANGE'), ownCost: [{ role: 'gearOil', qty: 6, costFils: 2200 }] }, from()))).toEqual([{ role: 'gearOil', qty: 6, costFils: 2200 }]);
    expect(ownCostOf(lineMaterials(gear, from()))).toBeUndefined();
  });
});
