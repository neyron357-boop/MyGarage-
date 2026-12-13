import { lineName } from './items';
import { labourClassOf, type LabourClass } from './labourRates';
import { isLabourCharge, type HistJob, type HistLine, type PriceContext } from './linePrices';
import { daysBetween, dubaiDate } from './dates';
import type { OrderItem } from './types';

/*
 * A service's price put by itself (v1.73, the owner: «Верни автовставку цены только для сервисов»; «автоставка исходя из типа
 * автомобиля и клиента»; «если неделю назад меняли точно для такого же авто масла за 180, то сегодня на такой автомобиль такая же
 * цена»). v1.62 took every price off the lines added from the history («а я ещё актуальную цену не разузнал» — the parts); a service
 * is the garage's own price — it comes back, a part's and a labour charge's do not (a labour charge has its own list, v1.66).
 *
 * A service — a line of work that is not the labour charge (as the job shows it: an oil change, a wash, an alignment). Its price is
 * the one the same service had on the nearest car, nearest first; in a circle the newest:
 *  - `car` — this very car;
 *  - `fleet` — another car of this customer, the same make and model (a company's fleet);
 *  - `model` — the same make and model, anyone's («точно для такого же авто»);
 *  - `customer` — another car of this customer of the same kind (car · SUV and van · heavy and premium — `labourClassOf`);
 *  - `kind` — the same kind of car, anyone's (a sedan's wash is not an SUV's).
 * Nothing nearer — no price: a service of another kind of car is no measure. A price older than `STALE_DAYS` is not put.
 * Declined and cancelled lines are no price; this very job is not its own history. Pure: the lines come from features/job/LineSheet.tsx.
 */

export type ServiceFrom = 'car' | 'fleet' | 'model' | 'customer' | 'kind';
const RANK: Record<ServiceFrom, number> = { car: 5, fleet: 4, model: 3, customer: 2, kind: 1 };
/** A price this old is not put by itself (as the labour's «18 месяцев первыми», v1.22). */
export const STALE_DAYS = 548;

/** A service's price as the history said it: the net, as it was typed (with VAT — `gross`), the rate; where from and when. */
export interface ServicePrice {
  fils: number;
  gross?: number;
  rate?: number;
  from: ServiceFrom;
  /** The day of the line it is from (YYYY-MM-DD). */
  at: string;
  /** The car it was for, as the line says it — its model («Camry»), else its make (none for this very car). */
  car?: string;
  orderId: string;
}
/** The services' prices for one job, by the service's name (`serviceKey`). */
export type ServicePrices = Map<string, ServicePrice>;

/** A service's name as it is compared: capitals, words only — «Oil change.» and «OIL CHANGE» are one. */
export function serviceKey(title?: string): string {
  return lineName(title ?? '')
    .replace(/[^A-ZА-ЯЁ0-9]+/g, ' ')
    .trim();
}

/** Whether a line of work is a service (not the labour charge) — by its name in either language. */
export function isService(kind: string, titleEn?: string, titleRu?: string): boolean {
  if (kind !== 'labor') return false;
  const titles = [titleEn, titleRu].filter((x): x is string => !!x?.trim());
  return titles.length > 0 && !titles.some((t) => isLabourCharge(t));
}

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Which circle a job of the history is to this one (none — too far to say a price). */
export function serviceCircle(job: HistJob | undefined, ctx: Pick<PriceContext, 'vehicleId' | 'customerId' | 'make' | 'model' | 'type'>, cls: LabourClass = labourClassOf(ctx)): ServiceFrom | undefined {
  if (!job) return undefined;
  if (ctx.vehicleId && job.vehicleId === ctx.vehicleId) return 'car';
  const mine = !!ctx.customerId && job.customerId === ctx.customerId;
  const model = same(job.make, ctx.make) && same(job.model, ctx.model);
  if (model) return mine ? 'fleet' : 'model';
  // The kind of car only when both cars are known: a car of nothing known is not «a sedan».
  if (!ctx.make || !job.make || labourClassOf(job) !== cls) return undefined;
  return mine ? 'customer' : 'kind';
}

/**
 * The services' prices for a job (`lines` newest first, their `jobs`): for each service's name (both its languages) the price of
 * the nearest circle, the newest in it.
 */
export function servicePrices(lines: HistLine[], jobs: Map<string, HistJob>, ctx: PriceContext, today: string = dubaiDate()): ServicePrices {
  const cls = labourClassOf(ctx);
  const out: ServicePrices = new Map();
  const circles = new Map<string, ServiceFrom | undefined>();
  for (const it of lines) {
    if (!isService(it.kind, it.titleEn, it.titleRu)) continue;
    if (!(it.unitPriceFils > 0) || it.approvalState === 'declined' || it.approvalState === 'cancelled') continue;
    if (ctx.orderId && it.orderId === ctx.orderId) continue;
    if (!circles.has(it.orderId)) circles.set(it.orderId, serviceCircle(jobs.get(it.orderId), ctx, cls));
    const from = circles.get(it.orderId);
    if (!from || !it.createdAt) continue;
    // Only the lines near enough are dated (thousands of lines, the history carried over).
    const at = dubaiDate(it.createdAt);
    if (daysBetween(at, today) > STALE_DAYS) continue;
    const job = jobs.get(it.orderId)!;
    const price: ServicePrice = {
      fils: it.unitPriceFils,
      ...(it.unitGrossFils !== undefined ? { gross: it.unitGrossFils } : {}),
      ...(it.vatRateBp !== undefined ? { rate: it.vatRateBp } : {}),
      from,
      at,
      ...(from !== 'car' && (job.model || job.make) ? { car: (job.model || job.make)!.trim() } : {}),
      orderId: it.orderId,
    };
    for (const key of new Set([serviceKey(it.titleEn), serviceKey(it.titleRu)])) {
      if (!key) continue;
      const had = out.get(key);
      // Newest first: a nearer circle takes it; the same circle keeps the newest.
      if (!had || RANK[from] > RANK[had.from] || (RANK[from] === RANK[had.from] && at > had.at)) out.set(key, price);
    }
  }
  return out;
}

/** A service's price for its name, if the history has one near enough. */
export function servicePriceFor(prices: ServicePrices | undefined, titleEn?: string, titleRu?: string): ServicePrice | undefined {
  if (!prices) return undefined;
  for (const t of [titleEn, titleRu]) {
    const p = prices.get(serviceKey(t));
    if (p) return p;
  }
  return undefined;
}

/** What a line takes of it: its price as typed then, and the mark of where it is from (`OrderItem.histPrice`). */
export function servicePatch(p: ServicePrice): { unitPriceFils: number; unitGrossFils: number | undefined; vatRateBp?: number; histPrice: NonNullable<OrderItem['histPrice']> } {
  return {
    unitPriceFils: p.fils,
    // Always said: typed without VAT then — no gross now (not a template's own figure left over it).
    unitGrossFils: p.gross,
    ...(p.rate !== undefined ? { vatRateBp: p.rate } : {}),
    histPrice: { fils: p.fils, from: p.from, at: p.at, ...(p.car ? { car: p.car } : {}), orderId: p.orderId },
  };
}
