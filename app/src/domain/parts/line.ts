import { formatPlate } from '../plates';
import type { Order, OrderItem, Plate, Vehicle } from '../types';
import { applyEvent, buyStops, decideLine, type BuyStop, type LineSeen } from './state';
import type { PartCar, PartState } from './types';

/*
 * A line of the job as the parts' rules see it (v1.133): the same on the garage's server (it writes the journal by it) and in the app (it
 * asks itself whether the part may be bought before the server is asked).
 */

const one = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function carOfJob(vehicleId: string | undefined, v: Partial<Vehicle> | undefined): PartCar {
  if (!v || !vehicleId) return {} as PartCar;
  let plate = '';
  try {
    plate = v.plate ? formatPlate(v.plate as Plate, 'en') : '';
  } catch {
    plate = '';
  }
  const car: PartCar = { id: vehicleId };
  if (v.vin) car.vin = v.vin;
  if (plate) car.plate = plate;
  if (v.make) car.make = v.make;
  if (v.model) car.model = v.model;
  if (v.year) car.year = v.year;
  if (v.engine) car.engine = v.engine;
  return car;
}

const BOUGHT: Record<string, LineSeen['bought']> = { ordered: 'ordered', in_transit: 'ordered', received: 'received', installed: 'installed', returned: 'returned' };

export function seeLine(item: Partial<OrderItem> | undefined, car: PartCar, shopName?: string, reason?: string): LineSeen {
  const gone = !item || item.kind !== 'part' ? 'removed' : item.approvalState === 'declined' || item.approvalState === 'cancelled' ? 'cancelled' : undefined;
  if (!item || gone) return { names: [], qty: 0, car, gone: gone ?? 'removed' };
  const names = [item.titleEn, item.titleRu, item.aiName && item.aiName.to === item.titleEn ? item.aiName.from : ''].map((x) => one(x, 120)).filter(Boolean);
  const kind = one([item.brand, item.detail].filter(Boolean).join(' · '), 80);
  return {
    names,
    qty: Number(item.qty) || 1,
    unit: item.unit,
    ...(item.partNumber ? { pn: item.partNumber } : {}),
    car,
    bought: BOUGHT[item.procurementStatus ?? ''] ?? 'none',
    ...(item.fromStock ? { stock: true } : {}),
    ...(item.supplierId ? { shop: { id: item.supplierId, name: one(shopName, 80) } } : {}),
    ...(kind ? { kind } : {}),
    ...(reason ? { reason } : {}),
  };
}

export type LineStop = BuyStop | 'new';

/**
 * What stands between this line and its order, by what this device knows: the part's copy, and the line as it is on this very screen — an
 * edit the server has not seen yet counts already. `since` — when the confirmations began: none — the garage's server has none.
 */
export function stopsOfLine(p: PartState | undefined, item: OrderItem, order: Pick<Order, 'vehicleId' | 'createdAt' | 'backdated' | 'imported'>, vehicle: Vehicle | undefined, since: string | undefined): LineStop[] {
  if (!since || item.kind !== 'part') return [];
  if (!p) return item.createdAt < since || order.imported || order.backdated ? [] : ['new'];
  const seen = seeLine(item, carOfJob(order.vehicleId, vehicle));
  let now: PartState | undefined = p;
  const who = { kind: 'app' as const, name: '' };
  decideLine(p, { ...seen, bought: p.buy === 'none' ? 'none' : seen.bought }, who).forEach((x, i) => {
    now = applyEvent(now, { id: `here-${i}`, n: 0, at: new Date(0).toISOString(), part: p.id, job: p.orderId, ver: x.ver, t: x.t, who, d: x.d });
  });
  return buyStops(now ?? p);
}
