import { canonicalMake } from './carCatalog';
import { anyCountryPart, originFit, originOfMake, originsOf, type Origin } from './carOrigin';
import { carWordsOf, partName, partSimilarity, type PartName } from './partMatch';
import { samePn } from './partNumbers';
import { chatMakes, rateSeen, seenOf, type ChatRating, type ChatSeen, type KnownMake } from './chatStudy';
import { expandToken, indexText, matchToken, tokenize, type Indexed } from './search';
import type { ChatFact, Supplier } from './types';

/*
 * Suppliers by what the garage did with them (v0.38): how many jobs and parts, for which makes, how lately, how many
 * parts went back — and the manager's own stars (`Supplier.reliability`, 1–5). For a job, the ones that fit it come
 * first: already on its lines, bought from for this make, sold such a part before, declared the make or the part —
 * then the stars, the habit (jobs), how lately; a part given back counts against. Pure — the lines are read by
 * `services/supplierRank.ts`.
 * v0.91 (the owner: «те кто долго или часто пишут нету в наличии или не отвечает — снизить рейтинг; кто чаще всего
 * отвечает, быстро и часто даёт цены — повысить и при поиске деталей показывать самыми первыми»; «на какие марки авто она
 * часто отвечает — учесть»): what its WhatsApp chat taught (`SupplierKnow`, domain/chatStudy.ts) — how it answers the
 * garage's requests counts in every list, the makes it answered for (and those given by hand or said by the AI) for a job.
 */

/** A line bought from a supplier, or handed to a contractor — as the ranking reads it. */
export interface BoughtLine {
  supplierId: string;
  orderId: string;
  /** When (ordered, received, or the line made). */
  at: string;
  /** The car's make. */
  make?: string;
  /** Its names (both languages) and part number. */
  title: string;
  /** Its name as shown (what was bought: «Брали: …»). */
  name?: string;
  /** v1.05.1: the car's model, and what one piece cost (the line's cost, the invoice's price). */
  model?: string;
  /** v1.05.2: the other models it fits (a paper's line «RIO/ACCENT/VELOSTR»). */
  models?: string[];
  fils?: number;
  /** v1.05: off a supplier's paper invoice (`orderId` is the paper's): a purchase, not a job. */
  paper?: true;
  /** v1.07: the part's number, as the invoice (or the job's line) said it. */
  pn?: string;
}

export interface SupplierUse {
  /** Jobs it supplied (or worked on). */
  jobs: number;
  /** v1.05: its paper invoices read (purchases before the app, or never put on a job). */
  papers: number;
  /** Lines bought from it. */
  lines: number;
  /** Jobs per make (canonical, lower case). */
  makeJobs: Record<string, number>;
  lastAt?: string;
  /** Parts given back to it. */
  returns: number;
}

const NONE: SupplierUse = { jobs: 0, papers: 0, lines: 0, makeJobs: {}, returns: 0 };

/** Jobs and paper invoices alike: how much the garage bought from it. */
export const buys = (u: Pick<SupplierUse, 'jobs' | 'papers'>) => u.jobs + u.papers;

export const makeKey = (m?: string) => (m ? canonicalMake(m).toLowerCase() : '');
const modelKey = (m?: string) => (m ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export function supplierUse(lines: BoughtLine[], returns: { supplierId?: string }[] = []): Map<string, SupplierUse> {
  const jobs = new Map<string, Set<string>>();
  const papers = new Map<string, Set<string>>();
  const byMake = new Map<string, Map<string, Set<string>>>();
  const out = new Map<string, SupplierUse>();
  const get = (id: string) => {
    let u = out.get(id);
    if (!u) out.set(id, (u = { jobs: 0, papers: 0, lines: 0, makeJobs: {}, returns: 0 }));
    return u;
  };
  for (const l of lines) {
    const u = get(l.supplierId);
    u.lines++;
    if (!u.lastAt || l.at > u.lastAt) u.lastAt = l.at;
    const into = l.paper ? papers : jobs;
    let js = into.get(l.supplierId);
    if (!js) into.set(l.supplierId, (js = new Set()));
    js.add(l.orderId);
    const m = makeKey(l.make);
    if (!m) continue;
    let bm = byMake.get(l.supplierId);
    if (!bm) byMake.set(l.supplierId, (bm = new Map()));
    let mj = bm.get(m);
    if (!mj) bm.set(m, (mj = new Set()));
    mj.add(l.orderId);
  }
  for (const [id, js] of jobs) get(id).jobs = js.size;
  for (const [id, ps] of papers) get(id).papers = ps.size;
  for (const [id, bm] of byMake) for (const [m, js] of bm) get(id).makeJobs[m] = js.size;
  for (const r of returns) if (r.supplierId) get(r.supplierId).returns++;
  return out;
}

export const useOf = (use: Map<string, SupplierUse>, id: string): SupplierUse => use.get(id) ?? NONE;

/** What a supplier's WhatsApp chat taught the garage (v0.91). */
export interface SupplierKnow {
  seen: ChatSeen;
  rating?: ChatRating;
  /** Makes it is known for (by hand on a chat not of the base, answered for, said by the AI). */
  makes: KnownMake[];
}

/** A chat's record as the ranking reads it; `hand` — the makes on the supplier's card (they come first). */
export function knowOf(fact: Pick<ChatFact, 'turns' | 'makes' | 'aiMakes'> | undefined, now: string, hand?: string[]): SupplierKnow | undefined {
  if (!fact && !hand?.length) return undefined;
  const seen = seenOf(fact?.turns, Date.parse(now));
  return { seen, rating: rateSeen(seen), makes: chatMakes({ hand: hand?.length ? hand : fact?.makes, seen, ai: fact?.aiMakes }) };
}

/* ---------- The garage's main suppliers (v0.91.6) ---------- */

/**
 * The owner (27/11): «после загрузки всех их — сопоставить самых релевантных, с которыми чаще работал, чаще отвечали…
 * закреплять всегда на первые позиции… везде в приложении самыми первыми». How much the garage works with a supplier: the
 * requests it answered, those with a price (worth more), the jobs bought from it (worth most) — weighed by how it answers
 * (a silent one or one of «not available» — less, a fast one with prices — more).
 */
export function relevance(seen: Pick<ChatSeen, 'answered' | 'priced'> | undefined, jobs = 0, rating?: ChatRating): number {
  const work = (seen?.answered ?? 0) + 1.5 * (seen?.priced ?? 0) + 3 * jobs;
  const q = rating ? Math.max(0.5, Math.min(1.5, 1 + rating.score / 60)) : 1;
  return Math.round(work * q * 10) / 10;
}
/** Main from this much work on (six answered requests, or two jobs); at most so many by themselves. */
export const TOP_MIN = 6;
export const TOP_MAX = 15;

export interface TopCandidate {
  key: string;
  score: number;
  /** Pinned by hand on top, or taken off by hand. */
  pin?: 'on' | 'off';
  /** Answers badly (silent, «not available» again and again): not main by itself. */
  bad?: boolean;
}

/** The main suppliers, in their order: pinned by hand (all of them) first, then up to `max` most worked with. */
export function pickTop(list: TopCandidate[], max = TOP_MAX): string[] {
  const by = (a: TopCandidate, b: TopCandidate) => b.score - a.score || a.key.localeCompare(b.key);
  const on = list.filter((x) => x.pin === 'on').sort(by);
  const auto = list
    .filter((x) => !x.pin && !x.bad && x.score >= TOP_MIN)
    .sort(by)
    // Their own room (v0.91.7): the ones pinned by hand do not push out the ones the work found — 42 pinned by hand left none.
    .slice(0, max);
  return [...on, ...auto].map((x) => x.key);
}

/** The stars a supplier shows: the manager's own, else the ones its answers earned (`auto`). */
export function shownStars(s: Pick<Supplier, 'reliability'>, k?: SupplierKnow): { n: number; auto?: true } | undefined {
  const own = starsOf(s);
  if (own) return { n: own };
  return k?.rating ? { n: k.rating.stars, auto: true } : undefined;
}

/** The manager's stars, 1–5 (none — not rated). */
export const starsOf = (s: Pick<Supplier, 'reliability'>): number | undefined => (s.reliability && s.reliability >= 1 ? Math.min(5, Math.round(s.reliability)) : undefined);

const DAY = 86_400_000;

/** What counts for any job: the stars, the habit, how lately, the parts given back, how it answers on WhatsApp. */
function standing(s: Supplier, u: SupplierUse, now: string, k?: SupplierKnow): number {
  const stars = starsOf(s);
  let score = stars ? (stars - 3) * 10 : 0;
  score += k?.rating?.score ?? 0;
  score += Math.min(20, 6 * Math.log2(1 + buys(u)));
  if (u.lastAt) {
    const days = (Date.parse(now) - Date.parse(u.lastAt)) / DAY;
    score += days <= 30 ? 8 : days <= 120 ? 4 : 0;
  }
  score -= Math.min(15, 5 * u.returns);
  // The manager's mark (v0.71): a good one up, one that does not answer down — in every list.
  if (s.mark === 'good') score += 20;
  else if (s.mark === 'silent') score -= 20;
  return score;
}

/** The suppliers list (Запчасти → Поставщики): the main ones first in their order (v0.91.6), then most used and best rated, then by name. */
export function rankSuppliers(list: Supplier[], use: Map<string, SupplierUse>, now: string, know?: Map<string, SupplierKnow>, top?: Map<string, number>): Supplier[] {
  const score = new Map(list.map((s) => [s.id, standing(s, useOf(use, s.id), now, know?.get(s.id))]));
  const rank = (s: Supplier) => top?.get(s.id) ?? Infinity;
  return [...list].sort((a, b) => rank(a) - rank(b) || score.get(b.id)! - score.get(a.id)! || a.name.localeCompare(b.name));
}

/** Why a supplier fits this job — shown under its name. */
export type Why =
  | { kind: 'onJob' }
  | { kind: 'boughtFor'; make: string; jobs: number }
  /**
   * It sold such a part (v1.05.1: for this very model — `model`, its last price `fils`; v1.06: for this make — `make`; `same` —
   * the very part, not only a word of it).
   */
  | { kind: 'sold'; part: string; times: number; model?: string; make?: string; fils?: number; same?: true; /** v1.07: sold by this very number */ pn?: string }
  | { kind: 'make'; make: string }
  | { kind: 'sells'; part: string }
  /** The manager's mark (v0.71): good — first, silent — does not answer, last. */
  | { kind: 'good' }
  | { kind: 'silent' }
  /** v0.91: its WhatsApp answered requests for this make so many times; the AI says it deals with it. */
  | { kind: 'answers'; make: string; n: number }
  | { kind: 'aiMake'; make: string }
  /** v0.91.6: one of the garage's main suppliers. */
  | { kind: 'top' }
  /** v1.15: it deals with the parts of the car's country (Japanese, Korean, American…). */
  | { kind: 'origin'; origin: Origin }
  /** v1.19.9: it said «нет в наличии» about this part for this car a few days ago (domain/saidNo.ts). */
  | { kind: 'saidNo'; part: string; at: string }
  /** v1.47: the garage's AI picked it for this request — its few words, how sure (domain/supplierAi.ts). */
  | { kind: 'ai'; words: string; fit: number }
  /**
   * v1.98 (note #86): its card says it is not for this car's make (`not`), or that it deals with its own makes only (`only`) —
   * not offered; found by its name, with this said (domain/supplierMakes.ts).
   */
  | { kind: 'notFor'; make: string; how: 'not' | 'only'; makes?: string[] };

export interface Ranked {
  supplier: Supplier;
  score: number;
  use: SupplierUse;
  why: Why[];
  /** What its chat taught (v0.91). */
  know?: SupplierKnow;
  /** A supplier only in WhatsApp (v0.91): its chat — it becomes one of the base when it is asked. */
  chat?: string;
  /**
   * v1.16.1: how it meets the car's country: `yes` its country's shop (or proven for this car: the part sold for it, its make,
   * on this job), `other` — says it is of other countries only. None — the car's country is not known, or the parts are any
   * shop's (tyres, batteries, oils).
   */
  fit?: 'yes' | 'unknown' | 'other';
}

export interface JobNeeds {
  make?: string;
  /** v1.05.1: the car's model — a part sold for this very model counts most. */
  model?: string;
  /** The job's parts (or service lines for contractors): their shown name and what is searched; v1.07 — their number. */
  parts: { name: string; title: string; pn?: string }[];
  /** Suppliers already on its lines (picked, offered, handed to). */
  onJob: Set<string>;
}

/**
 * v1.16.1: the weight of the car's country in a request's order — a shop of its country above any shop nothing is known of
 * (more than all its stars, answers, purchases and recency weigh: about 100), below being on this job or one of the main ones
 * (those of other countries lose that — see `rankForJob`); a shop of other countries only — below a good one (2000) and
 * whatever else it has: after everyone but «silent».
 */
const COUNTRY = 150;
const ELSEWHERE = 2500;

/** Words that say nothing of which part (a side, a set, "new"). */
const NOISE = new Set(['front', 'rear', 'left', 'right', 'lh', 'rh', 'fr', 'rr', 'set', 'kit', 'assy', 'new', 'used', 'original', 'oem', 'part', 'parts', 'and', 'for', 'with', 'перед', 'передн', 'задн', 'лев', 'прав', 'комплект', 'новый', 'новая', 'для']);

function partTerms(title: string) {
  return tokenize(title)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !NOISE.has(w))
    .map((w) => ({ w, terms: expandToken(w) }));
}

/** What `read` says of a thing, asked once of each. */
function once<K, V>(read: (k: K) => V): (k: K) => V {
  const kept = new Map<K, V>();
  return (k) => {
    if (!kept.has(k)) kept.set(k, read(k));
    return kept.get(k)!;
  };
}

/** Does this text speak of this part (any of its telling words, in either language)? */
function speaksOf(part: ReturnType<typeof partTerms>, x: Indexed): boolean {
  return part.some((p) => !!matchToken(p.w, p.terms, x));
}

/**
 * The suppliers for a job, the best fit first — every one of them (v0.91, the owner's note #74: «при отправке не все
 * поставщики отображаются, но нужно чтобы все, при поиске особенно»); `fitOf` says which have a reason.
 */
export function rankForJob(list: Supplier[], use: Map<string, SupplierUse>, history: BoughtLine[], job: JobNeeds, now: string, know?: Map<string, SupplierKnow>, top?: Map<string, number>): Ranked[] {
  const make = makeKey(job.make);
  const model = modelKey(job.model);
  // v1.15: the car's country — its suppliers first, those of other countries only after the rest. v1.16.1: not when every part
  // is any shop's (tyres, batteries, oils — a tyre shop has no country).
  const carOrigin = job.parts.length && job.parts.every((p) => anyCountryPart(`${p.name} ${p.title}`)) ? undefined : originOfMake(job.make);
  const parts = job.parts.map((p) => ({ name: p.name, pn: p.pn, terms: partTerms(p.title) })).filter((p) => p.terms.length || !!p.pn);
  // What each supplier sold before, prepared once.
  const cars = new Set(carWordsOf(job.make, job.model));
  const named = parts.map((p) => partName(p.name, cars));
  // v1.108: the garage buys the same few hundred parts over and over — each name is met with each part of the job once, not a line at a
  // time (thousands of lines by ten parts, for the suppliers' sheet of one job).
  const textOf = once(indexText);
  const samePart = named.map((n) => once((pn: PartName) => partSimilarity(n, pn) >= 0.9));
  const speaks = parts.map((p) => once((title: string) => speaksOf(p.terms, textOf(title))));
  const sold = new Map<string, { title: string; pn: PartName; num?: string; name?: string; make?: string; model?: string; models?: string[]; fils?: number }[]>();
  for (const l of history) {
    let a = sold.get(l.supplierId);
    if (!a) sold.set(l.supplierId, (a = []));
    a.push({ title: l.title, pn: partName(l.name || l.title, cars), num: l.pn, name: l.name, make: l.make, model: l.model, models: l.models, fils: l.fils });
  }
  type Sold = NonNullable<ReturnType<typeof sold.get>>[number];
  const sameModel = (h: Sold) => !!model && ((modelKey(h.model) === model && (!make || !h.make || makeKey(h.make) === make)) || !!h.models?.some((m) => modelKey(m) === model));
  const sameMake = (h: Sold) => !!make && makeKey(h.make) === make;
  // Taken off by the manager (v0.71): not in a job's list (`offOf` — folded under it).
  const ranked = list.filter((s) => s.mark !== 'off').map((s): Ranked => {
    const u = useOf(use, s.id);
    const k = know?.get(s.id);
    const why: Why[] = [];
    let score = standing(s, u, now, k);
    // Marked good — first, whatever else; marked silent — last (v0.71, «самые хорошие наверху»).
    if (s.mark === 'good') {
      // v1.06: above the main ones and those that sold the part for this make — below only the one that sold it for this very car
      score += 2000;
      why.push({ kind: 'good' });
    } else if (s.mark === 'silent') {
      // last whatever it sold (v1.06: the history is worth up to 3000)
      score -= 5000;
      why.push({ kind: 'silent' });
    }
    // The garage's main suppliers (v0.91.6): first, as the manager's own good ones — among them, the best fit for this job.
    // (v1.16.1: not for a car of another country than all it is known for — below)
    let general = 0;
    if (top?.has(s.id) && s.mark !== 'silent') {
      score += 1000;
      general += 1000;
      why.push({ kind: 'top' });
    }
    if (job.onJob.has(s.id)) {
      score += 100;
      why.push({ kind: 'onJob' });
    }
    const forMake = make ? u.makeJobs[make] ?? 0 : 0;
    if (forMake) {
      score += Math.min(30, 10 * forMake);
      why.push({ kind: 'boughtFor', make: canonicalMake(job.make!), jobs: forMake });
    }
    const theirs = sold.get(s.id) ?? [];
    let partsSold = 0;
    let carSold = 0;
    let makeSold = 0;
    let anySold = 0;
    let firstSold: Why | undefined;
    let makeWhy: Why | undefined;
    let forCar: Why | undefined;
    parts.forEach((p, k) => {
      // The very part (domain/partMatch.ts, 0.9: «FRONT BUMPER» is not «BUMPER BRACKET» — a piece of it is 0.85), else one speaking of it.
      // v1.07: the job's part's own number sold — the very part, whatever its name and car
      const byNumber = p.pn ? theirs.filter((h) => samePn(p.pn, h.num)) : [];
      const same = theirs.filter((h) => samePart[k](h.pn) || (!!p.pn && samePn(p.pn, h.num)));
      const like = same.length ? same : theirs.filter((h) => speaks[k](h.title));
      if (!like.length) return;
      partsSold++;
      // v1.05.1/v1.06 (the owner: «первыми те поставщики, у которых уже в истории есть такой же автомобиль, такая же деталь»):
      // the very part for this very model, then for this make, then for any car.
      const mine = byNumber.length ? byNumber : same.filter(sameModel);
      const ours = mine.length ? [] : same.filter(sameMake);
      if (mine.length) {
        carSold++;
        const last = mine[mine.length - 1];
        forCar ??= { kind: 'sold', part: last.name || p.name, times: mine.length, model: job.model, same: true, ...(byNumber.length && p.pn ? { pn: p.pn } : {}), ...(last.fils ? { fils: last.fils } : {}) };
      } else if (ours.length) {
        makeSold++;
        const last = ours[ours.length - 1];
        makeWhy ??= { kind: 'sold', part: last.name || p.name, times: ours.length, make: canonicalMake(job.make!), same: true, ...(last.fils ? { fils: last.fils } : {}) };
      } else if (same.length) anySold++;
      // What they sold (its own name, the latest), else the job's part.
      firstSold ??= { kind: 'sold', part: like.at(-1)!.name || p.name, times: like.length, ...(same.length ? { same: true as const } : {}) };
    });
    // Above the main ones (v1.06): the part bought from it for this very car is the surest answer there is.
    if (forCar) {
      score += 3000 + 300 * (carSold - 1) + 100 * makeSold + 20 * anySold;
      why.push(forCar);
    } else if (makeWhy) {
      score += 1500 + 150 * (makeSold - 1) + 20 * anySold;
      why.push(makeWhy);
    } else if (firstSold) {
      const any = anySold ? 200 + 50 * (anySold - 1) : Math.min(40, 20 * partsSold);
      score += any;
      general += any;
      why.push(firstSold);
    }
    const declared = make && s.makes?.some((m) => makeKey(m) === make);
    // What its chat says of the make (v0.91): given by hand to a chat, answered for again and again, said by the AI.
    const known = make && !declared ? k?.makes.find((m) => makeKey(m.make) === make) : undefined;
    if (declared || known?.by === 'hand') {
      score += 30;
      if (!forMake) why.push({ kind: 'make', make: canonicalMake(job.make!) });
    } else if (known?.by === 'seen') {
      score += Math.min(30, 8 * (known.n ?? 1));
      if (!forMake) why.push({ kind: 'answers', make: known.make, n: known.n ?? 1 });
    } else if (known?.by === 'ai') {
      score += 12;
      if (!forMake) why.push({ kind: 'aiMake', make: known.make });
    } else if (make && (s.makes?.length || k?.makes.some((m) => m.by !== 'ai'))) score -= 10;
    // v1.15 (the owner: «если сама машина — Корея или Америка, то поставщики предлагались соответственно»); v1.16.1 (the owner:
    // «спецификация авто / страна производителя играет очень важную роль для точности подбора… если авто китайская, нужны
    // поставщики, занимающиеся китайскими автозапчастями»). Its country: by hand, its name, the makes on its card, answered for
    // in its chat, bought from it; on this job (it priced this car's part) or the part sold for this car or its make — of its
    // country whatever else.
    //  - Of the car's country: `COUNTRY` — above every shop nothing is known of, whatever its stars, answers and purchases.
    //  - All it is known for is of other countries (a main one whose chat answered Toyotas only, for an MG): being one of the
    //    main ones and having sold such a part for another car do not count for this car — the Chinese shops come before the
    //    garage's main ones for an MG. It stays with those nothing is known of: what its chat answered is what the garage asked.
    //  - Says itself it is of other countries only (by hand, its name, its card): after everyone but «silent» (`ELSEWHERE`).
    // The manager's good mark stands unless the shop says it is of other countries.
    let fit: Ranked['fit'];
    if (carOrigin) {
      const theirs = originsOf(s, [...(k?.makes.map((m) => m.make) ?? []), ...Object.keys(u.makeJobs)]);
      const seen = originFit(theirs, carOrigin);
      if (forCar || makeWhy || job.onJob.has(s.id) || seen === 'yes') {
        fit = 'yes';
        score += COUNTRY;
        // said when nothing of the make itself is ('Корейские' under a shop that never named Hyundai)
        if (!why.some((w) => w.kind === 'make' || w.kind === 'answers' || w.kind === 'aiMake' || w.kind === 'boughtFor' || w.kind === 'onJob' || (w.kind === 'sold' && (w.make || w.model)))) why.push({ kind: 'origin', origin: carOrigin });
      } else {
        if (seen === 'other') score -= general;
        fit = originFit(originsOf(s), carOrigin) === 'other' ? 'other' : 'unknown';
        if (fit === 'other') score -= ELSEWHERE;
      }
    }
    if (s.parts) {
      const p = parts.find((_, k) => speaks[k](s.parts!));
      if (p) {
        score += 20;
        if (!firstSold) why.push({ kind: 'sells', part: p.name });
      }
    }
    return { supplier: s, score, use: u, why, ...(k ? { know: k } : {}), ...(fit ? { fit } : {}) };
  });
  // The one that does not answer (the manager's «silent») last whatever it sold and whatever its country (v1.16.1: with the
  // country's weight one that sold the part for this car could come above a shop of other countries).
  ranked.sort(byRank);
  return ranked;
}

const silent = (r: Ranked) => (r.supplier.mark === 'silent' ? 1 : 0);
/** «Не отвечает» last, then the score, how much was bought, the name (v1.47: the AI's picks are put in order by it too). */
export const byRank = (a: Ranked, b: Ranked) => silent(a) - silent(b) || b.score - a.score || buys(b.use) - buys(a.use) || a.supplier.name.localeCompare(b.supplier.name);

/** v1.19.9: how far down one that said «нет» about the part lately goes — below every fit but «Не отвечает», above nothing it sold. */
export const SAID_NO = 4000;

/**
 * The list with those who said «нет в наличии» lately about one of the job's parts for this car (domain/saidNo.ts `saidNoFor`):
 * its reason said, its place lowered (`SAID_NO`) — whatever it sold, it said it has none now.
 */
export function withSaidNo(ranked: Ranked[], no: Map<string, { part: string; at: string }>): Ranked[] {
  if (!no.size) return ranked;
  return ranked
    .map((r) => {
      const n = no.get(r.supplier.id);
      return n ? { ...r, score: r.score - SAID_NO, why: [...r.why, { kind: 'saidNo' as const, part: n.part, at: n.at }] } : r;
    })
    .sort(byRank);
}

/** A supplier with a reason to be asked for this job (on it, its make, its part, its stars, how it answers). */
export const fitOf = (r: Ranked): boolean => r.why.length > 0 || buys(r.use) > 0 || !!starsOf(r.supplier) || !!r.know?.rating;
