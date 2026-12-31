import { daysBetween, dubaiDate } from './dates';
import { labourClassOf } from './labourRates';
import { sameWorkKey, type HistJob, type PriceContext } from './linePrices';
import { isService, serviceCircle, serviceKey, STALE_DAYS } from './servicePrice';
import { lineRoles } from './shelf';
import type { OrderItem } from './types';

/*
 * Who has done this work before (v1.150, the owner chose «Прямо в «Платим»»: «имена стоят над полем «Платим», вместе с прошлой ценой»):
 * the contractors of the garage's own earlier lines of the same work, the newest first, each with what he took for it. Pure: the lines and
 * their jobs come from the suggestions' sources (features/job/LineSheet.tsx).
 */

export interface LineMaker {
  supplierId: string;
  /** How many times he did it. */
  times: number;
  /** The day he did it last (YYYY-MM-DD). */
  at: string;
  /** What he took for one, without VAT — for a car of the same kind, not older than a year and a half; none — his name alone. */
  costFils?: number;
  /** He charged no VAT on it (`purchaseVatFils` 0). */
  noVat?: true;
}

const FILLER = new Set(['AND', 'WITH', 'THE', 'FOR', 'OF', 'И', 'С', 'ДЛЯ']);

/**
 * One work under its usual names: the engine's oil change (`sameWorkKey`), a fluid's change by what it pours («ATF CHANGE» — «GEAR OIL
 * CHANGE»), else the same words in any order («PAINT BUMPER» — «BUMPER PAINT»).
 */
export function workKey(line: Pick<OrderItem, 'titleEn' | 'titleRu'>): string[] {
  const roles = lineRoles({ kind: 'labor', titleEn: line.titleEn, titleRu: line.titleRu, qty: 1 } as OrderItem).filter((r) => r !== 'engineOil' && r !== 'oilFilter');
  if (roles.length) return [`fluid:${roles.sort().join('+')}`];
  return [line.titleEn, line.titleRu]
    .filter((t): t is string => !!t?.trim())
    .map((t) => {
      const same = sameWorkKey(t);
      if (same !== t) return same;
      return serviceKey(t)
        .split(' ')
        .filter((w) => w && !FILLER.has(w))
        .sort()
        .join(' ');
    })
    .filter(Boolean);
}

type MakerLine = Pick<OrderItem, 'orderId' | 'kind' | 'titleEn' | 'titleRu' | 'outsource' | 'costPriceFils' | 'purchaseVatFils' | 'approvalState' | 'createdAt'>;

/**
 * Who did this work (`line`) for the garage, the newest first, `most` at most. Not this very job's lines, not refused or cancelled ones, not
 * those of a contractor out of the base (`known`). The price — of a car near enough (`serviceCircle`: a sedan's is no measure for an SUV).
 */
export function lineMakers(line: Pick<OrderItem, 'titleEn' | 'titleRu'>, lines: MakerLine[], jobs: ReadonlyMap<string, HistJob>, ctx: PriceContext, known: ReadonlySet<string>, today: string = dubaiDate(), most = 3): LineMaker[] {
  const keys = new Set(workKey(line));
  if (!keys.size) return [];
  const cls = labourClassOf(ctx);
  const out = new Map<string, LineMaker & { pricedAt?: string }>();
  for (const i of lines) {
    const who = i.outsource?.supplierId;
    if (!who || !known.has(who) || !i.createdAt || i.orderId === ctx.orderId) continue;
    if (i.approvalState === 'declined' || i.approvalState === 'cancelled' || !isService(i.kind, i.titleEn, i.titleRu)) continue;
    if (!workKey(i).some((k) => keys.has(k))) continue;
    const at = dubaiDate(i.createdAt);
    const m = out.get(who) ?? { supplierId: who, times: 0, at };
    m.times += 1;
    if (at > m.at) m.at = at;
    if ((i.costPriceFils ?? 0) > 0 && (!m.pricedAt || at > m.pricedAt) && daysBetween(at, today) <= STALE_DAYS && serviceCircle(jobs.get(i.orderId), ctx, cls)) {
      m.pricedAt = at;
      m.costFils = i.costPriceFils;
      m.noVat = i.purchaseVatFils === 0 || undefined;
    }
    out.set(who, m);
  }
  return [...out.values()]
    .sort((a, b) => b.at.localeCompare(a.at) || b.times - a.times)
    .slice(0, most)
    .map(({ pricedAt: _p, noVat, ...m }) => ({ ...m, ...(noVat ? { noVat } : {}) }));
}
