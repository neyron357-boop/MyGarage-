import { waDigits } from './whatsapp';
import { makeKey, type Ranked } from './supplierRank';

/*
 * The shops the garage orders from most (v1.166, the owner's note №7: «тут отображаются 3 не релевантных поставщика. Нужно отображать 3
 * самых часто заказываемых»): «Спросить цену» offers these, not the rules' best nor the AI's. A purchase is one visit to a shop — a job's
 * parts from it, or a paper or an expense of none: however many lines and papers it has, and whether it was written down once or three
 * times. Pure.
 */

export interface ShopOrder {
  supplierId: string;
  /** The purchase: the job it was for, else the paper's or the expense's own. */
  key: string;
  at: string;
}
export interface Ordered {
  /** Purchases of the last `RECENT_DAYS`. */
  recent: number;
  all: number;
  last: string;
}

/** Whom he orders from now, not whom he used to a year ago. */
export const RECENT_DAYS = 90;

export function timesOrdered(list: ShopOrder[], now: number): Map<string, Ordered> {
  const since = now - RECENT_DAYS * 86_400_000;
  // (a purchase's latest day: a paper and a line of one job may be a day apart)
  const days = new Map<string, Map<string, string>>();
  for (const o of list) {
    const mine = days.get(o.supplierId) ?? new Map<string, string>();
    if (!days.has(o.supplierId)) days.set(o.supplierId, mine);
    if ((mine.get(o.key) ?? '') < o.at) mine.set(o.key, o.at);
  }
  return new Map(
    [...days].map(([id, mine]) => {
      const at = [...mine.values()].sort();
      return [id, { recent: at.filter((d) => Date.parse(d) >= since).length, all: at.length, last: at.at(-1)! }];
    }),
  );
}

/** Bought from this often, always for one and the same make: a shop of that make only, whatever its card says. */
const ONE_MAKE = 5;

/**
 * `ranked` (the rules' order) with those ordered from most first: lately, then ever, then the latest; nobody's customer yet — after them, as
 * the rules had it. One shop kept on two cards with one number stands once. `make` — the car's (not said when any shop sells such parts).
 */
export function mostOrdered(ranked: Ranked[], times: ReadonlyMap<string, Ordered>, make?: string): Ranked[] {
  const of = (r: Ranked) => times.get(r.supplier.id);
  const mine = makeKey(make);
  const otherMake = (r: Ranked) => {
    const makes = Object.entries(r.use.makeJobs ?? {});
    return !!mine && makes.length === 1 && makes[0][0] !== mine && makes[0][1] >= ONE_MAKE;
  };
  const known = ranked.filter((r) => !!of(r) && !otherMake(r));
  const first = known
    .map((r, n) => ({ r, n, t: of(r)! }))
    .sort((a, b) => b.t.recent - a.t.recent || b.t.all - a.t.all || b.t.last.localeCompare(a.t.last) || a.n - b.n)
    .map((x) => x.r);
  const numbers = new Set<string>();
  return [...first, ...ranked.filter((r) => !known.includes(r))].filter((r) => {
    const d = waDigits(r.supplier.whatsapp) || waDigits(r.supplier.phone);
    if (!d) return true;
    if (numbers.has(d)) return false;
    numbers.add(d);
    return true;
  });
}

/** It sold for this make before, or any shop sells such parts: what countries its card names does not matter. */
export const soldForMake = (r: Ranked, make?: string): boolean => !!make && (r.use.makeJobs?.[makeKey(make)] ?? 0) > 0;
