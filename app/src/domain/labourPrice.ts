import { circle, RANK, type HistJob, type PriceContext } from './linePrices';
import { partName, partSimilarity, type PartName } from './partMatch';
import { fromNet, netFromGross } from './vat';

/*
 * The labour charge priced by the garage's own history (v0.90, the owner's note #70: «он должен быть максимально умным по
 * цене… автоматически проверял историю и проверял похожие работы по трудоёмкости и сам выставлял цены… анализировал»).
 * Without AI — what the garage charged before:
 *  - the same work before (the same parts, however each was typed — domain/partMatch.ts): its labour, from the nearest jobs
 *    (this car, this customer, the same model, the same make, any);
 *  - else each part's labour: its share of the earlier jobs it was in, from the nearest circle that has any.
 *
 * v1.22 (the owner: «часто замечаю, вставляет низкую цену»; «ещё умнее по истории и анализировать»). Where it came out low:
 *  - an earlier job's labour was shared among its parts equally: «OIL COOLER, GASKET, COOLANT · 400» gave the cooler 133 —
 *    and the next cooler alone 135. Now each part takes its weight: what it cost alone (a job of that part only), else the
 *    garage's usual one-part labour; oil, filters, coolant, fluids, bolts, clips, bulbs, a bare gasket (`LIGHT_HEADS`,
 *    `BARE_LIGHT`) — a quarter of that;
 *  - the same work before was the newest job, a cheap one too (a friend's, a discount): now the higher of the newest and the
 *    middle of the nearest circle's jobs (the last 18 months first — `RECENT`);
 *  - more work cost less than less work: the labour of these parts is at least what the garage charged for any of them alone
 *    or for fewer of them (`subset`), and at most what it charged for the same and more (`superset`);
 *  - a part never charged — the middle of the shares, small by the same equal sharing: now the usual one-part labour;
 *  - priced by parts, never under the lower quarter of the garage's labour charges (`FLOOR_Q`, from 8 jobs; not for small
 *    things only);
 *  - rounded up to 5 AED, not to the nearest.
 */

/** An earlier job with a labour charge: whose, when, its parts' names and its labour (net; with VAT if typed so). */
export interface LabourJob extends HistJob {
  orderId: string;
  /** Its day (YYYY-MM-DD…): the newest wins in a circle. */
  at: string;
  parts: string[];
  net: number;
  gross?: number;
}

export interface LabourGuess {
  /** The net price of the labour charge (one of it). */
  fils: number;
  /** With VAT, when it is typed so. */
  gross?: number;
  /** How many earlier jobs it comes from. */
  jobs: number;
  /** The same work before, or the parts' labour one by one. */
  basis: 'same' | 'parts';
}

/** Two names are one part from here up (partMatch.ts: the same words, one inside the other with the same thing). */
const ONE_PART = 0.85;
/** Rounded as prices are typed: 5 AED. */
const STEP = 500;
const DAY = 86_400_000;
/** The prices of the last 18 months first: what the garage charged three years ago is not what it charges now. */
const RECENT = 548 * DAY;
/** A part that goes with the work, not the work (oil, a filter, a clip): a quarter of a part's weight. */
const LIGHT = 0.25;
const LIGHT_HEADS = new Set([
  'oil',
  'filter',
  'coolant',
  'antifreeze',
  'fluid',
  'atf',
  'washer',
  'clip',
  'clamp',
  'bolt',
  'nut',
  'screw',
  'fuse',
  'bulb',
  'grease',
  'sealant',
  'silicone',
  'cleaner',
  'additive',
  'water',
  'refill',
  'freon',
  'gas',
  'tape',
  'tie',
]);
/** A bare «GASKET», «SEAL», «O-RING» goes with a part (a «VALVE COVER GASKET» is work of its own). */
const BARE_LIGHT = new Set(['gasket', 'seal', 'ring']);
/** The garage's floor for a price by parts: the lower quarter of its labour charges, once it has this many. */
const FLOOR_Q = 0.25;
const FLOOR_FROM = 8;

const read = new Map<string, PartName>();
function nameOf(s: string): PartName {
  let n = read.get(s);
  if (!n) {
    n = partName(s);
    if (read.size > 5000) read.clear();
    read.set(s, n);
  }
  return n;
}
const alike = (a: PartName, b: PartName) => partSimilarity(a, b) >= ONE_PART;
const covers = (a: PartName[], b: PartName[]) => a.every((x) => b.some((y) => alike(x, y)));
/** Each part once: an original and its copy side by side (v0.90 #72 — options) are one part to the labour. */
const once = (names: PartName[]) => names.filter((n, k) => !names.slice(0, k).some((m) => alike(m, n)));
const light = (n: PartName) => LIGHT_HEADS.has(n.tokens[n.tokens.length - 1]) || (n.tokens.length === 1 && BARE_LIGHT.has(n.tokens[0]));
const keyOf = (n: PartName) => `${n.tokens.join(' ')}|${n.pos.join(' ')}`;

/** The middle — of two middles the higher (a price guessed is rather not the lower). */
function upper(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
}
const ms = (at: string) => Date.parse(at.slice(0, 10)) || 0;

interface Seen {
  j: LabourJob;
  rank: number;
  names: PartName[];
}

/**
 * The labour charge for a job of these parts, from the earlier jobs (`past`, any order; this job not among them) — or none
 * when the garage's history says nothing of them. `incl` — prices are typed with VAT (`rateBp` the VAT).
 */
export function labourGuess(parts: string[], past: LabourJob[], ctx: Omit<PriceContext, 'lang'>, rateBp: number, incl: boolean): LabourGuess | undefined {
  const mine = once(parts.map(nameOf).filter((p) => p.tokens.length));
  if (!mine.length) return undefined;
  const jobs: Seen[] = past
    .filter((j) => j.net > 0 && j.parts.length && j.orderId !== ctx.orderId)
    .map((j) => ({ j, rank: RANK[circle(j, ctx)], names: once(j.parts.map(nameOf).filter((p) => p.tokens.length)) }))
    .filter((x) => x.names.length);
  if (!jobs.length) return undefined;
  const ref = Math.max(...jobs.map((x) => ms(x.j.at)));
  /** The recent ones of these, if any are. */
  const fresh = <T extends { j: LabourJob }>(xs: T[]) => {
    const r = xs.filter((x) => ms(x.j.at) >= ref - RECENT);
    return r.length ? r : xs;
  };
  /** The nearest circle's (this car, this customer, the model, the make, any) — the recent of them. */
  const nearest = <T extends { rank: number; j: LabourJob }>(xs: T[]): T[] => {
    if (!xs.length) return xs;
    const best = Math.max(...xs.map((x) => x.rank));
    return fresh(xs.filter((x) => x.rank === best));
  };

  // The same work before: the higher of the newest and the middle of the nearest jobs — a cheap one is not the price.
  const same = jobs.filter((x) => x.names.length === mine.length && covers(mine, x.names) && covers(x.names, mine));
  if (same.length) {
    const near = nearest(same);
    const newest = [...near].sort((a, b) => b.j.at.localeCompare(a.j.at))[0].j;
    const mid = upper(near.map((x) => x.j.net));
    const pick = newest.net >= mid ? newest : near.find((x) => x.j.net === mid)!.j;
    return { fils: pick.net, ...(pick.gross !== undefined ? { gross: pick.gross } : {}), jobs: same.length, basis: 'same' };
  }

  // What a part cost alone (the jobs of that part only), and the garage's usual one-part labour.
  const solos = jobs.filter((x) => x.names.length === 1);
  const usual = solos.length ? upper(fresh(solos).map((x) => x.j.net)) : upper(fresh(jobs).map((x) => x.j.net / x.names.length));
  const alone = new Map<string, number | undefined>();
  const aloneOf = (p: PartName): number | undefined => {
    const k = keyOf(p);
    if (!alone.has(k)) {
      const s = solos.filter((x) => alike(p, x.names[0]));
      alone.set(k, s.length ? upper(fresh(s).map((x) => x.j.net)) : undefined);
    }
    return alone.get(k);
  };
  const weight = (q: PartName) => aloneOf(q) ?? usual * (light(q) ? LIGHT : 1);
  /** A part's share of a job's labour: by its weight among the job's parts. */
  const share = (x: Seen, p: PartName) => {
    if (x.names.length === 1) return x.j.net;
    const of = x.names.find((q) => alike(p, q))!;
    const all = x.names.reduce((s, q) => s + weight(q), 0);
    return all > 0 ? Math.round((x.j.net * weight(of)) / all) : Math.round(x.j.net / x.names.length);
  };

  const used = new Set<string>();
  let net = 0;
  let known = 0;
  let floor = 0;
  for (const p of mine) {
    const with_ = jobs.filter((x) => x.names.some((q) => alike(p, q)));
    if (!with_.length) {
      net += usual * (light(p) ? LIGHT : 1);
      continue;
    }
    known++;
    const near = nearest(with_);
    near.forEach((x) => used.add(x.j.orderId));
    const lone = near.filter((x) => x.names.length === 1);
    net += upper((lone.length ? lone : near).map((x) => share(x, p)));
    // Not under what it cost alone, nearest first.
    const solo = nearest(with_.filter((x) => x.names.length === 1));
    if (solo.length) floor = Math.max(floor, upper(solo.map((x) => x.j.net)));
  }
  if (!known) return undefined;

  // Fewer of these parts before — this is not cheaper; the same and more — not dearer.
  const subset = nearest(jobs.filter((x) => covers(x.names, mine)));
  if (subset.length) {
    subset.forEach((x) => used.add(x.j.orderId));
    floor = Math.max(floor, upper(subset.map((x) => x.j.net)));
  }
  const superset = nearest(jobs.filter((x) => x.names.length > mine.length && covers(mine, x.names)));
  if (superset.length) net = Math.min(net, upper(superset.map((x) => x.j.net)));
  net = Math.max(net, floor);
  // The garage's floor: the lower quarter of its labour charges — not for a job of small things only (a bulb and a fuse).
  if (jobs.length >= FLOOR_FROM && !mine.every(light)) net = Math.max(net, quantile(fresh(jobs).map((x) => x.j.net), FLOOR_Q));

  if (incl && rateBp > 0) {
    const gross = Math.max(STEP, Math.ceil(fromNet(Math.round(net), rateBp).gross / STEP) * STEP);
    return { fils: netFromGross(gross, rateBp), gross, jobs: used.size, basis: 'parts' };
  }
  return { fils: Math.max(STEP, Math.ceil(Math.round(net) / STEP) * STEP), jobs: used.size, basis: 'parts' };
}
