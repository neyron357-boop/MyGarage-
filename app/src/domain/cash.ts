import { dubaiDate, dubaiTime } from './dates';
import type { CashClosing, CashMovement, Payment } from './types';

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

/** From this time (Dubai) a working day is mostly behind: a count made then had the day's cash, though nobody knows its hour. */
const DAY_BEHIND = '14:00';

type Count = Pick<CashClosing, 'id' | 'date' | 'closedAt'>;
const madeOn = <T extends Count>(day: string, counts: readonly T[], early: boolean) => counts.filter((c) => dubaiDate(c.closedAt) === day && (dubaiTime(c.closedAt) < DAY_BEHIND) === early).at(-1);
/** Whose the forgotten cash of a day is by the hour: the last count made on it from `DAY_BEHIND` on, else the first one made after it. */
const byHour = <T extends Count>(day: string, counts: readonly T[]) => madeOn(day, counts, false) ?? counts.find((c) => dubaiDate(c.closedAt) > day);

/**
 * A day counted before `DAY_BEHIND`: that count, and the one that has the day's forgotten cash by the hour (none yet — `next` undefined). The
 * hour alone does not tell which of the two had it — the day was still ahead, or a short one was over: `betterSplit` asks the counts.
 */
export function earlyCount<T extends Count>(day: string, counts: readonly T[]): { early: T; next?: T } | undefined {
  const early = madeOn(day, counts, true);
  return early && { early, next: byHour(day, counts) };
}

/** How many sums are tried at most (every split of twelve operations). */
const SPLITS = 4096;

/**
 * The forgotten cash of a day counted early (v1.154.1): which of it changes places between that count and the next one, for all of them to come
 * out nearer to what was in the box. `outs` — the counts one after another, what each is over (+) or short (−) by now; `late` — the forgotten
 * cash, the newest first: between which two it stands (`at` and the one after), and what the first would hold more by with it there (or,
 * standing there, out of it). Nothing — it stands best as it is.
 * All of it together, not one by one: 100.00 out and 30.00 in forgotten, short 70.00 — neither alone says it. No next count yet — the early one
 * alone says it: short 95.00 (100.00 spent, 5.00 too many in the drawer), it had the forgotten 100.00 gone; the next one made, both are asked.
 */
export function betterSplit(outs: readonly number[], late: readonly { at: number; more: number }[]): number[] {
  // As near all the same — one count right and the other out by it all sooner than both out by some; then the earlier one right: the next one
  // waits for what is not written yet.
  const off = (more: readonly number[]) => {
    const left = outs.map((out, i) => Math.abs(out - (more[i] ?? 0) + (more[i - 1] ?? 0)));
    const sum = (of: (x: number, i: number) => number) => left.reduce((s, x, i) => s + of(x, i), 0);
    return [sum((x) => x), -sum((x) => x * x), -sum((x, i) => x * i)];
  };
  const nearer = (a: number[], b: number[]) => a.reduce((d, x, i) => d || x - b[i], 0) < 0;
  // What each count may hold more by → which operations change places for it.
  const splits = new Map<string, { more: number[]; moved: number[] }>([['', { more: [], moved: [] }]]);
  for (const [i, { at, more }] of late.entries()) {
    for (const x of [...splits.values()]) {
      const to = outs.map((_, k) => (x.more[k] ?? 0) + (k === at ? more : 0));
      if (splits.size < SPLITS && !splits.has(`${to}`)) splits.set(`${to}`, { more: to, moved: [...x.moved, i] });
    }
  }
  let best = { off: off([]), moved: [] as number[] };
  for (const x of splits.values()) {
    const by = off(x.more);
    if (nearer(by, best.off)) best = { off: by, moved: x.moved };
  }
  return best.moved;
}

/**
 * Which count (its id) held the money of an operation of `day` typed at `typedAt` (v0.23.1); none — not counted yet. `counts` — in the order
 * they were made.
 * - typed on its own day: the first count made after it was typed (two counts of one day keep their order);
 * - typed on a later day, or moved to an earlier one: the last count made on that very day from `DAY_BEHIND` on, else the first one made
 *   after that day — or the early one of the day itself, when that one was out by it (`betterSplit`, services/cashDays.ts). Its time of day
 *   is not known, and is not guessed from the clock it was typed at;
 * - dated today but typed on another day (moved to today): not counted yet — as one typed now.
 *
 * v1.154.1: whether the cash box had the cash is told by the moment of the count (`closedAt`) alone, never by the day it is written on.
 * Counted on the 4th as the 2nd's (`boxDay`), it saw the cash of the 3rd too — until then such cash was taken off the box a second time. A
 * count of the evening saw the day it was made on, whichever day it is written on; one of the morning did not, its own day's too, unless it
 * was out by that very cash: the day was still ahead, and what the next count was short of is that one's. One more count the next morning
 * takes nothing from the evening's.
 * `card` — a payment by card or transfer: no box had it, it stands in the total of the first count written on its day or later (a count of
 * yesterday's box made this morning does not take today's card payment; one more count of a day takes none from the first).
 */
export function countedBy(day: string, typedAt: string, counts: readonly Count[], now: string, money: 'cash' | 'card' = 'cash'): string | undefined {
  // The moment it came at, when that is known: counted by a count made after it.
  const came = dubaiDate(typedAt) === day ? typedAt : day >= dubaiDate(now) ? now : undefined;
  if (money === 'card') return counts.find((c) => c.date >= day && (!came || c.closedAt > came))?.id;
  if (came) return counts.find((c) => c.closedAt > came)?.id;
  return byHour(day, counts)?.id;
}

/**
 * The day a count is written on, by the days of the cash it holds (v1.154.1): the last of them, as `boxDay` had it when it was made — cash of a
 * later day written down since moves it on, that cash gone it goes back to the day it was closed as; never past the day it was made.
 */
export function countDay(c: Pick<CashClosing, 'date' | 'dayWas' | 'closedAt'>, held: readonly string[]): string {
  const made = dubaiDate(c.closedAt);
  return held.reduce((day, d) => (d > day && d <= made ? d : day), c.dayWas ?? c.date);
}
