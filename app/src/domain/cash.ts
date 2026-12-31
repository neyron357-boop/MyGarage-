import type { CashMovement, Payment } from './types';

export function cashTotals(movements: CashMovement[]): { inFils: number; outFils: number } {
  let inFils = 0;
  let outFils = 0;
  for (const m of movements) {
    if (m.direction === 'in') inFils += m.amountFils;
    else outFils += m.amountFils;
  }
  return { inFils, outFils };
}

export function expectedCash(openingFils: number, movements: CashMovement[]): number {
  const t = cashTotals(movements);
  return openingFils + t.inFils - t.outFils;
}

/**
 * Card and transfer payments (refunds subtract); cash is in the cash box, money the owner took (`outside`) is in neither; a
 * cheque (v1.71) is not money the terminal or the bank shows that day — in neither either.
 */
export function nonCashTotals(payments: Payment[]): { card: number; transfer: number } {
  const out = { card: 0, transfer: 0 };
  for (const p of payments) {
    if (p.method === 'cash' || p.method === 'outside' || p.method === 'cheque') continue;
    out[p.method] += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  }
  return out;
}

/** What an entry about to be written leaves in the cash box (v1.147): never below zero — what is not there is said as short. */
export function cashLeft(boxFils: number, takesFils: number): { leftFils: number; shortFils: number } {
  const left = boxFils - takesFils;
  return left < 0 ? { leftFils: 0, shortFils: -left } : { leftFils: left, shortFils: 0 };
}

/** What the cash box asks now (v1.153, №25 «Сошлось?»). */
export interface BoxDay {
  /** `closed` — counted, and no cash moved since: nothing to ask. */
  state: 'ask' | 'closed';
  /** The day the count is of (YYYY-MM-DD). */
  day: string;
  /** Whole days went by with cash moving and no count: when it was counted last. */
  since?: string;
}

/**
 * Which day a count made now closes. It is of the last day the cash moved: forgotten yesterday and counted this morning, before any cash
 * of today, it is yesterday's (until v1.153 every count was written as today's). Cash moved today already — the count holds it too, so it is
 * today's: what the box had last night nobody knows. Never before the last count. `days` — the days of the movements not counted yet.
 */
export function boxDay(days: readonly string[], last: { date: string } | undefined, today: string): BoxDay {
  if (!days.length) return last ? { state: 'closed', day: last.date } : { state: 'ask', day: today };
  const newest = days.reduce((a, b) => (b > a ? b : a));
  const day = newest >= today ? today : last && last.date > newest ? last.date : newest;
  return { state: 'ask', day, ...(last && days.some((d) => d > last.date && d < day) ? { since: last.date } : {}) };
}
