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

/**
 * Where the cash of `day` written on a later day may stand (v1.154.1): in any count made on that very day, and — none of them from `DAY_BEHIND`
 * on — in the first one made after it (none yet: `undefined`, the open cash box). By the hour it is the last of these. The hour alone does not
 * tell which of them had it — the day was still ahead, or a short one was over: `betterSplit` asks the counts.
 */
export function mayHold<T extends Count>(day: string, counts: readonly T[]): (T | undefined)[] {
  const made = counts.filter((c) => dubaiDate(c.closedAt) === day);
  return made.length && dubaiTime(made.at(-1)!.closedAt) >= DAY_BEHIND ? made : [...made, counts.find((c) => dubaiDate(c.closedAt) > day)];
}

/** How many sums are tried at most (every split of twelve operations between two counts). */
const SPLITS = 4096;

/** Forgotten cash: its sum (in +, out −), the count it stands in now, the first and the last of those it may stand in (`mayHold`). */
export interface LateCash {
  fils: number;
  at: number;
  from: number;
  to: number;
}

/**
 * The forgotten cash of days counted early (v1.154.1): which of it changes places between the counts, for them to come out right. `outs` — the
 * counts one after another, what each is over (+) or short (−) by now; a place after the last of them — the open cash box, which says nothing.
 * `late` — the forgotten cash, the newest first. Returns where each that changes goes: [which, the count].
 * One count as near to right as can be, and another out, is sooner so than all of them out by less: short 125.00 yesterday and 5.00 over the
 * day before is two days, each with its own; moved over, 25.00 and 95.00 short, neither is explained. As near all the same — the earlier one
 * right: the next one waits for what is not written yet. All of it together, not one by one: 100.00 out and 30.00 in forgotten, short 70.00 —
 * neither alone says it.
 */
export function betterSplit(outs: readonly number[], late: readonly LateCash[]): [number, number][] {
  const off = (left: readonly number[]) => {
    const each = left.map((x) => Math.log1p(Math.abs(x)));
    return [each.reduce((s, x) => s + x, 0), -each.reduce((s, x, i) => s + x * i, 0)];
  };
  // (a hair's breadth is the arithmetic's own)
  const nearer = (a: number[], b: number[]) => a.reduce((d, x, i) => d || (Math.abs(x - b[i]) > 1e-9 ? x - b[i] : 0), 0) < 0;
  // What the counts are out by → which operations change places for it.
  const splits = new Map<string, { left: readonly number[]; moved: [number, number][] }>([[`${outs}`, { left: outs, moved: [] }]]);
  for (const [i, { fils, at, from, to }] of late.entries()) {
    for (const x of [...splits.values()]) {
      for (let k = from; k <= to; k++) {
        const left = x.left.map((o, n) => o + (n === at ? fils : 0) - (n === k ? fils : 0));
        if (splits.size < SPLITS && !splits.has(`${left}`)) splits.set(`${left}`, { left, moved: [...x.moved, [i, k]] });
      }
    }
  }
  let best = { off: off(outs), moved: [] as [number, number][] };
  for (const x of splits.values()) {
    const by = off(x.left);
    if (nearer(by, best.off)) best = { off: by, moved: x.moved };
  }
  return best.moved;
}

/**
 * A count just made: does the forgotten cash `betterSplit` has for it change places? Its card said how much it is short or over — that is what
 * is written down, unless it comes out right to the fils; and a count right already, or nearly (out by less than a tenth of what it would
 * change by), is not spoiled for it. `made`, `others` — what each is out by, and what it would change by. What is left is asked again once
 * more is written.
 */
export function splitByNew(made: { out: number; by: number }, others: readonly { out: number; by: number }[]): boolean {
  return made.out + made.by === 0 && others.every((c) => Math.abs(c.out) * 10 >= Math.abs(c.by));
}

/**
 * Which count (its id) held the money of an operation of `day` typed at `typedAt` (v0.23.1); none — not counted yet. `counts` — in the order
 * they were made.
 * - typed on its own day: the first count made after it was typed (two counts of one day keep their order);
 * - typed on a later day, or moved to an earlier one: the last count made on that very day from `DAY_BEHIND` on, else the first one made
 *   after that day — or another one of the day itself, when that one was out by it (`mayHold`, `betterSplit`, services/cashDays.ts). Its time
 *   of day is not known, and is not guessed from the clock it was typed at;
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
  return mayHold(day, counts).at(-1)?.id;
}

/**
 * The day a count is written on, by the days of the cash it holds (v1.154.1): the last of them, as `boxDay` had it when it was made — cash of a
 * later day written down since moves it on, that cash gone it goes back to the day it was closed as; never past the day it was made.
 */
export function countDay(c: Pick<CashClosing, 'date' | 'dayWas' | 'closedAt'>, held: readonly string[]): string {
  const made = dubaiDate(c.closedAt);
  return held.reduce((day, d) => (d > day && d <= made ? d : day), c.dayWas ?? c.date);
}
