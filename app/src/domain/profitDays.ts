import { shiftDay } from './dates';
import { shiftMonth } from './payroll';
import type { ProfitStep, Report } from './reports';

/*
 * The days (or months) under the net profit of the Money Tracker (v1.162, the owner: №36 вариант 1 «Сначала дни»): the columns of its
 * bars, which of them a finger is on, which a tap meant. The sums are `profitSteps` of domain/reports.ts — nothing is counted here.
 */

export interface ProfitSlot extends ProfitStep {
  /** Nothing came and nothing went. */
  blank: boolean;
}

/** The last day of the month, of the week the days asked are of — the columns stand where they will stand when it is over. */
export function wholeOf(kind: 'day' | 'week' | 'month' | 'custom', p: { from: string; to: string }): string {
  if (kind === 'week') return shiftDay(p.from, 6);
  if (kind === 'month') return shiftDay(`${shiftMonth(p.from.slice(0, 7), 1)}-01`, -1);
  return p.to;
}

/** A column each day from `from` to `until`; months begin with the first that has anything («всё время» is not a dozen empty years). */
export function slotsOf(steps: readonly ProfitStep[], by: 'day' | 'month', from: string, until: string): ProfitSlot[] {
  if (!steps.some((s) => s.net || s.general)) return [];
  const known = new Map(steps.map((s) => [s.at, s]));
  const out: ProfitSlot[] = [];
  const end = by === 'day' ? until : until.slice(0, 7);
  for (let at = by === 'day' ? from : steps[0].at; at <= end; at = by === 'day' ? shiftDay(at, 1) : shiftMonth(at, 1)) {
    const s = known.get(at);
    out.push({ at, net: s?.net ?? 0, general: s?.general ?? 0, blank: !s || (!s.net && !s.general) });
  }
  return out;
}

/** The column under the finger: past either end — the last one there (`count` — only so many of the `all` can be taken, the rest are days to come). */
export function slotAt(x: number, width: number, all: number, count = all): number {
  if (all < 1 || count < 1 || !(width > 0)) return -1;
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * all)));
}

/** How far from the finger's middle a day's column may be and still be the one meant. */
export const SLOT_REACH = 16;

/**
 * The column a tap meant: a month's are 10 px wide, a fingertip is four of them. One with something in it under the finger is it; an empty
 * one — the nearest with something within `SLOT_REACH`; none so near — the empty day itself (−1 — among the days to come).
 */
export function slotTapped(slots: readonly ProfitSlot[], x: number, width: number, count = slots.length): number {
  const here = slotAt(x, width, slots.length, count);
  const one = width / slots.length;
  // (Among the days still to come, not beside the last one there is: nobody meant today.)
  if (here < 0 || x > count * one + SLOT_REACH) return -1;
  if (!slots[here].blank) return here;
  let best = here;
  let way = SLOT_REACH;
  for (let i = 0; i < count; i++) {
    if (slots[i].blank) continue;
    // (To the column's nearer edge: a wide one is met before its middle.)
    const far = Math.max(0, i * one - x, x - (i + 1) * one);
    if (far <= way && (best === here || far < way)) [best, way] = [i, far];
  }
  return best;
}

/** What makes the profit unsure: cars paid for with parts of no purchase price, parts receipts on no job. */
export function unsureOf(r: Pick<Report, 'jobs' | 'loose'>): { noCost: number; loose: number; total: number } {
  const noCost = r.jobs.filter((j) => j.noCost > 0).length;
  const loose = r.loose.ids.length;
  return { noCost, loose, total: noCost + loose };
}
