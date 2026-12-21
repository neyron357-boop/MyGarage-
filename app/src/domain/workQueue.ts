import type { Phase } from './flow';
import type { Order } from './types';

/*
 * The garage's queue of cars to finish (v1.106, the owner's note №107: «добавить очередь на каждый заказ, например первым закончит эту
 * машину, вторым эту, после ту и тд»): the manager says which car is done first, which second, which after it — a number on each
 * car's card and the board in that order. The queue is the jobs' own (`Order.queue`, on every device); what is in it now — only here:
 * a job still to finish (not waiting for its money, not gone, not closed). A car finished leaves the queue by itself, the ones after
 * it move up. Pure.
 */

/** The longest queue (a garage of two mechanics — far more than a day's work). */
export const QUEUE_MAX = 30;

/** Still to finish — a car the queue can stand: booked, looked at, priced, waiting, in work. */
export const queueOpen = (phase: Phase): boolean => phase === 'booked' || phase === 'look' || phase === 'price' || phase === 'wait' || phase === 'work';

/** The jobs in the queue now, first first (two at one place — the one put there first is not known: the number of the job). */
export function queueOf<T>(jobs: T[], orderOf: (j: T) => Pick<Order, 'id' | 'number' | 'queue'>, phaseOf: (j: T) => Phase): T[] {
  return jobs
    .filter((j) => orderOf(j).queue != null && queueOpen(phaseOf(j)))
    .sort((a, b) => (orderOf(a).queue ?? 0) - (orderOf(b).queue ?? 0) || orderOf(a).number - orderOf(b).number)
    .slice(0, QUEUE_MAX);
}

/** Each job's place in the queue as shown: 1, 2, 3… — among the jobs still to finish. */
export function queueRanks<T>(jobs: T[], orderOf: (j: T) => Pick<Order, 'id' | 'number' | 'queue'>, phaseOf: (j: T) => Phase): Map<string, number> {
  return new Map(queueOf(jobs, orderOf, phaseOf).map((j, i) => [orderOf(j).id, i + 1] as const));
}

/** A list with the queue's jobs first, in its order; the rest after them as they were. */
export function queueFirst<T>(list: T[], idOf: (j: T) => string, ranks: Map<string, number>): T[] {
  if (!ranks.size) return list;
  const inQ = list.filter((j) => ranks.has(idOf(j))).sort((a, b) => ranks.get(idOf(a))! - ranks.get(idOf(b))!);
  return [...inQ, ...list.filter((j) => !ranks.has(idOf(j)))];
}

/**
 * The places written for a queue in this order (ids first first): 1, 2, 3… for these; every other job that had a place — none. What
 * changes only (a job already at its place is not written again).
 */
export function queuePlaces(ids: string[], had: Pick<Order, 'id' | 'queue'>[]): { id: string; queue?: number }[] {
  const want = new Map(ids.slice(0, QUEUE_MAX).map((id, i) => [id, i + 1] as const));
  const out: { id: string; queue?: number }[] = [];
  const seen = new Set<string>();
  for (const o of had) {
    seen.add(o.id);
    const q = want.get(o.id);
    if (q !== o.queue) out.push({ id: o.id, queue: q });
  }
  for (const [id, q] of want) if (!seen.has(id)) out.push({ id, queue: q });
  return out;
}
