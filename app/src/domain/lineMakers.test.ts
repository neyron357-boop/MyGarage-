import { describe, expect, it } from 'vitest';
import { lineMakers, workKey } from './lineMakers';
import type { HistJob, PriceContext } from './linePrices';
import type { OrderItem } from './types';

// Made-up contractors, cars and sums.
const suv: HistJob = { vehicleId: 'v2', customerId: 'c2', make: 'Toyota', model: 'RAV4', type: 'suv' };
const jobs = new Map<string, HistJob>([
  ['suv', suv],
  ['sedan', { vehicleId: 'v3', customerId: 'c3', make: 'Toyota', model: 'Camry', type: 'sedan' }],
  ['now', { vehicleId: 'v1', customerId: 'c1', make: 'Nissan', model: 'X-Trail', type: 'suv' }],
]);
const ctx: PriceContext = { lang: 'en', orderId: 'now', vehicleId: 'v1', customerId: 'c1', make: 'Nissan', model: 'X-Trail', type: 'suv' };
const past = (titleEn: string, supplierId: string | undefined, day: string, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ id: `${titleEn}-${day}`, orderId: 'suv', kind: 'labor', titleEn, qty: 1, unitPriceFils: 30000, costPriceFils: 18000, approvalState: 'approved', createdAt: `${day}T10:00:00.000Z`, ...(supplierId ? { outsource: { state: 'back', supplierId } } : {}), ...extra }) as OrderItem;
const known = new Set(['gear', 'diesel', 'wash', 'paint', 'x']);
const who = (title: string, lines: OrderItem[]) => lineMakers({ titleEn: title }, lines, jobs, ctx, known, '2026-12-31');

describe('v1.150: who has done this work before', () => {
  it('the newest first, each with what he took last', () => {
    expect(who('GEAR OIL CHANGE', [past('GEAR OIL CHANGE', 'gear', '2026-11-09', { costPriceFils: 19000 }), past('GEAR OIL CHANGE', 'gear', '2026-11-30'), past('GEAR OIL CHANGE', 'diesel', '2026-12-10', { costPriceFils: 21000, purchaseVatFils: 0 })])).toEqual([
      { supplierId: 'diesel', times: 1, at: '2026-12-10', costFils: 21000, noVat: true },
      { supplierId: 'gear', times: 2, at: '2026-11-30', costFils: 18000 },
    ]);
  });
  it('one work under its usual names', () => {
    expect(who('ATF CHANGE', [past('GEAR OIL CHANGE', 'gear', '2026-11-30')]).map((m) => m.supplierId)).toEqual(['gear']);
    expect(who('PAINT THE BUMPER', [past('BUMPER PAINT', 'paint', '2026-11-30')]).map((m) => m.supplierId)).toEqual(['paint']);
    expect(who('OIL CHANGE', [past('CHANGE OIL & FILTER', 'gear', '2026-11-30')]).map((m) => m.supplierId)).toEqual(['gear']);
  });
  it('another work, the garage’s own, this very job, a refused line, a contractor out of the base, a part, a labour charge — nobody', () => {
    const lines = [
      past('CAR WASH', 'wash', '2026-12-01'),
      past('GEAR OIL COOLER REPAIR', 'gear', '2026-12-01'),
      past('GEAR OIL CHANGE', undefined, '2026-12-01'),
      past('GEAR OIL CHANGE', 'gear', '2026-12-30', { orderId: 'now' }),
      past('GEAR OIL CHANGE', 'gear', '2026-12-01', { approvalState: 'cancelled' }),
      past('GEAR OIL CHANGE', 'gone', '2026-12-01'),
      past('GEAR OIL CHANGE', 'gear', '2026-12-01', { kind: 'part' }),
      past('LABOUR CHARGE: GEAR OIL', 'gear', '2026-12-01'),
    ];
    expect(who('GEAR OIL CHANGE', lines)).toEqual([]);
    expect(who('', lines)).toEqual([]);
    expect(workKey({ titleEn: 'AND' })).toEqual([]);
  });
  it('his name without a price: another kind of car, an old one, none written', () => {
    expect(who('GEAR OIL CHANGE', [past('GEAR OIL CHANGE', 'gear', '2026-12-01', { orderId: 'sedan' })])).toEqual([{ supplierId: 'gear', times: 1, at: '2026-12-01' }]);
    expect(who('GEAR OIL CHANGE', [past('GEAR OIL CHANGE', 'gear', '2024-12-01')])[0].costFils).toBeUndefined();
    expect(who('GEAR OIL CHANGE', [past('GEAR OIL CHANGE', 'gear', '2026-12-01', { costPriceFils: undefined })])[0].costFils).toBeUndefined();
  });
  it('three at most', () => {
    expect(who('GEAR OIL CHANGE', ['gear', 'diesel', 'wash', 'paint'].map((s, k) => past('GEAR OIL CHANGE', s, `2026-12-0${k + 1}`))).map((m) => m.supplierId)).toEqual(['paint', 'wash', 'diesel']);
  });
});
