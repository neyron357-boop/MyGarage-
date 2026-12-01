import type { Order, OrderItem } from './types';

/*
 * «Запчасти» smarter (v1.19.8, the owner: «модуль «Запчасти» сделать умнее — там, где я смотрю, какие детали жду, какие заказаны и
 * т. д.»). Read off the jobs' agreed parts, pure:
 *   - each part's wait in days and whether it is late (ordered, its day passed — or no day and a week gone);
 *   - the parts grouped by their job — the car on the ground first (a job that waits for parts holds the car), then the oldest;
 *   - the jobs whose parts are all here — ready for the work (the manager's next move), and those waiting for one part only.
 */

export type PartState = 'needed' | 'ordered' | 'here';

export function partStateOf(i: Pick<OrderItem, 'procurementStatus'>): PartState {
  const s = i.procurementStatus ?? 'needed';
  return s === 'needed' ? 'needed' : s === 'ordered' || s === 'in_transit' ? 'ordered' : 'here';
}

const DAY = 86_400_000;
const days = (from: string | undefined, today: string) => (from ? Math.max(0, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY)) : undefined);

export interface PartWait {
  /** Days since it was ordered (none — not ordered). */
  orderedDays?: number;
  /** Days past its expected day (0 — due today; below zero — not yet). */
  pastDays?: number;
  late: boolean;
}

/** How long a part has waited, and whether it is late: its day passed, or no day said and a week gone since it was ordered. */
export function partWait(i: Pick<OrderItem, 'procurementStatus' | 'orderedAt' | 'expectedAt'>, today: string): PartWait {
  if (partStateOf(i) !== 'ordered') return { late: false };
  const orderedDays = days(i.orderedAt, today);
  if (i.expectedAt) {
    const past = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${i.expectedAt.slice(0, 10)}T00:00:00Z`)) / DAY);
    return { orderedDays, pastDays: past, late: past > 0 };
  }
  return { orderedDays, late: orderedDays !== undefined && orderedDays >= 7 };
}

export interface PartsJob<I> {
  orderId: string;
  parts: I[];
  needed: number;
  ordered: number;
  here: number;
  late: number;
  /** All its agreed parts here: the work can start. */
  ready: boolean;
}

/**
 * The parts by their job: the jobs with something late first, then a car on the ground, then the longest waiting; in a job — to find,
 * then ordered (late first), then here.
 */
export function partsByJob<I extends Pick<OrderItem, 'orderId' | 'procurementStatus' | 'orderedAt' | 'expectedAt'>>(items: I[], orders: Map<string, Pick<Order, 'id' | 'stage' | 'arrivedAt' | 'createdAt'>>, today: string): PartsJob<I>[] {
  const by = new Map<string, I[]>();
  for (const i of items) by.set(i.orderId, [...(by.get(i.orderId) ?? []), i]);
  const rank = (i: I) => {
    const s = partStateOf(i);
    return s === 'needed' ? 0 : s === 'ordered' ? (partWait(i, today).late ? 1 : 2) : 3;
  };
  const out: PartsJob<I>[] = [...by.entries()].map(([orderId, parts]) => {
    const sorted = [...parts].sort((a, b) => rank(a) - rank(b));
    const needed = parts.filter((p) => partStateOf(p) === 'needed').length;
    const ordered = parts.filter((p) => partStateOf(p) === 'ordered').length;
    const here = parts.length - needed - ordered;
    return { orderId, parts: sorted, needed, ordered, here, late: parts.filter((p) => partWait(p, today).late).length, ready: needed === 0 && ordered === 0 && here > 0 };
  });
  const onGround = (id: string) => {
    const o = orders.get(id);
    return !!o && o.stage !== 'booked';
  };
  const since = (id: string) => orders.get(id)?.arrivedAt ?? orders.get(id)?.createdAt ?? '';
  return out.sort((a, b) => Number(b.late > 0) - Number(a.late > 0) || Number(onGround(b.orderId)) - Number(onGround(a.orderId)) || since(a.orderId).localeCompare(since(b.orderId)));
}

/** The overview on top: to find, ordered (late of them), to collect today, jobs ready for the work. */
export function partsSummary<I extends Pick<OrderItem, 'orderId' | 'procurementStatus' | 'orderedAt' | 'expectedAt'>>(items: I[], today: string) {
  const ordered = items.filter((i) => partStateOf(i) === 'ordered');
  const jobs = new Map<string, I[]>();
  for (const i of items) jobs.set(i.orderId, [...(jobs.get(i.orderId) ?? []), i]);
  return {
    needed: items.filter((i) => partStateOf(i) === 'needed').length,
    ordered: ordered.length,
    late: ordered.filter((i) => partWait(i, today).late).length,
    today: ordered.filter((i) => !i.expectedAt || i.expectedAt.slice(0, 10) <= today).length,
    ready: [...jobs.values()].filter((ps) => ps.every((p) => partStateOf(p) === 'here')).length,
  };
}
