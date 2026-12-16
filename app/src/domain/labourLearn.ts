import { LABOUR_CLASSES, labourWork, learntKey, listPrice, rateOf, roundLabour, type LabourClass, type LabourRates, type LearntRates, type PartLine } from './labourRates';

/*
 * The labour price list keeps itself up to date by the garage's newest jobs (v1.85, the owner 16/12: «хочется полностью довериться
 * приложению… умные цены, которых редко потом пришлось бы менять»).
 *
 * What was checked on the garage's two hundred jobs: moving every price a little after each job (a running average, the like jobs'
 * middle, a model of all of them) makes the prices no better and often worse — one friend's price spoils the next ten. What helps and
 * never did harm there: a work's price moves only when **the last two** jobs that were (nearly) that work alone, on that kind of car,
 * say the same new figure. The owner typed 150 over the app's 200 for front pads once — a one-off; twice running — the price is 150 from
 * now on. And back the same way. The owner's own price («Настройки → Оплата труда») is never moved.
 *
 * Nothing is kept: it is read off the finished jobs each time (services/labourLearn.ts), since the list's own day — the older ones are
 * in the list already.
 */

/** The day the list was read off the garage's jobs: only what it charged since teaches. */
export const LIST_DAY = '2026-12-16';

/** A finished job with a labour charge: its parts and what it charged for the labour (net). */
export interface LearnJob {
  orderId: string;
  /** Its number, as the garage says it. */
  no: string;
  /** Its day (YYYY-MM-DD…). */
  at: string;
  cls: LabourClass;
  lines: PartLine[];
  net: number;
  /** «Toyota Hilux». */
  car?: string;
  /** Its invoice is out (or it is closed): the price is the customer's, not a draft. */
  final?: boolean;
}

/** A work is the job's when it is this much of its labour. */
const MAIN = 0.65;
/** The last two say the same: within this of each other… */
const AGREE = 1.15;
/** …and not what the list says anyway. */
const OFF = 0.12;
/** A price is moved at most so far from the list's: half, or twice. */
const CLAMP = 2;

/** The works' prices the newest jobs say, over the list's (none — the list's are right). */
export function learnRates(jobs: LearnJob[], own?: LabourRates): LearntRates {
  const said = new Map<string, { at: string; ratio: number; no: string }[]>();
  for (const j of jobs) {
    if (!j.final || j.net <= 0 || j.at.slice(0, 10) <= LIST_DAY) continue;
    const list = listPrice(j.lines, j.cls, own);
    if (!list.works.length || list.unknown.length) continue;
    const sum = list.works.reduce((s, w) => s + w.fils, 0);
    const main = list.works[0];
    if (main.fils < sum * MAIN || own?.[main.id]) continue;
    const ratio = Math.min(CLAMP, Math.max(1 / CLAMP, j.net / roundLabour(list.fils)));
    const key = learntKey(main.id, j.cls);
    said.set(key, [...(said.get(key) ?? []), { at: j.at, ratio, no: j.no }]);
  }
  const out: LearntRates = {};
  for (const [key, all] of said) {
    const [b, a] = [...all].sort((x, y) => y.at.localeCompare(x.at) || y.no.localeCompare(x.no, undefined, { numeric: true }));
    if (!a || Math.max(a.ratio, b.ratio) / Math.min(a.ratio, b.ratio) > AGREE) continue;
    const ratio = Math.sqrt(a.ratio * b.ratio);
    if (Math.abs(ratio - 1) < OFF) continue;
    const [id, cls] = key.split('|') as [string, LabourClass];
    // In 5s of a dirham, as the list's own.
    out[key] = { fils: Math.max(500, Math.round((rateOf(labourWork(id)!, cls) * ratio) / 500) * 500), jobs: [a.no, b.no] };
  }
  return out;
}

/** An earlier job like this one, to be shown beside the price: its number, its car, its labour. */
export interface LikeJob extends Pick<LearnJob, 'orderId' | 'no' | 'at' | 'net' | 'car'> {
  /** The very same works. */
  same: boolean;
}

/**
 * What the garage charged for this work before, on this kind of car (v1.85 — the price and its proof side by side: the mechanic said
 * 150, the garage charges 200): the jobs of the very same works first, then those whose dearest work is this
 * job's; the newest first.
 */
export function likeJobs(job: Pick<LearnJob, 'orderId' | 'cls' | 'lines'>, past: LearnJob[], own?: LabourRates, n = 4): LikeJob[] {
  const me = listPrice(job.lines, job.cls, own);
  if (!me.works.length) return [];
  const keyOf = (w: { id: string; pieces: number; taken?: boolean }[]) =>
    w
      .filter((x) => !x.taken)
      .map((x) => `${x.id}×${x.pieces}`)
      .sort()
      .join(' ');
  const key = keyOf(me.works);
  const out: (LikeJob & { rank: number })[] = [];
  for (const j of past) {
    if (j.orderId === job.orderId || j.cls !== job.cls || j.net <= 0) continue;
    const l = listPrice(j.lines, j.cls, own);
    if (!l.works.length) continue;
    const same = !l.unknown.length && keyOf(l.works) === key;
    const sum = l.works.reduce((s, w) => s + w.fils, 0);
    const near = l.works[0].id === me.works[0].id && l.works[0].fils >= sum * MAIN && me.works[0].fils >= me.works.reduce((s, w) => s + w.fils, 0) * MAIN;
    if (same || near) out.push({ orderId: j.orderId, no: j.no, at: j.at, net: j.net, car: j.car, same, rank: same ? 1 : 0 });
  }
  return out
    .sort((a, b) => b.rank - a.rank || b.at.localeCompare(a.at))
    .slice(0, n)
    .map(({ rank: _r, ...j }) => j);
}

/** The learnt prices of a work, by the kind of car (the price list's screen). */
export const learntOf = (learnt: LearntRates | undefined, id: string): ({ fils: number; jobs: string[] } | undefined)[] => LABOUR_CLASSES.map((c) => learnt?.[learntKey(id, c)]);
