import type { FeedDebtor, FeedHead, FeedOp, Kind, Way } from './types';
import { calm, dayText, sum, titleOf, type OwnerLang, wordsOf } from './words';

/*
 * The sums the owner sees, from the operations he can open (v1.109): every figure of his app is here, and each has its list — nothing is
 * a number by itself. The notifications count the same way (tell.ts). Pure.
 *
 * «Came in» — what customers and others paid, the money that went straight to the owner too. «Went out» — what was spent, what he paid
 * himself too; a debt paid back; a refund. His own money given to the garage and handed back to him is neither: it is its own («You»).
 * Bought on credit — no money moved: not in «Went out» until it is paid. Between the cash box and the bank, a correction — neither.
 */

export const cameIn = (o: Pick<FeedOp, 'dir' | 'kind'>) => o.dir === 'in' && o.kind !== 'from_you' && o.kind !== 'move' && o.kind !== 'fix';
export const wentOut = (o: Pick<FeedOp, 'dir' | 'kind'>) => o.dir === 'out' && o.kind !== 'to_you' && o.kind !== 'move' && o.kind !== 'fix';
/** Which sum an operation belongs to: `rest` — none (the cash counted, corrected, moved to the bank). */
export type Side = 'in' | 'out' | 'fromYou' | 'toYou' | 'credit' | 'rest';
export const sideOf = (o: Pick<FeedOp, 'dir' | 'kind'>): Side => (o.kind === 'credit_buy' ? 'credit' : o.kind === 'from_you' ? 'fromYou' : o.kind === 'to_you' ? 'toYou' : cameIn(o) ? 'in' : wentOut(o) ? 'out' : 'rest');
export const total = (ops: readonly Pick<FeedOp, 'f'>[]) => ops.reduce((s, o) => s + o.f, 0);

/** All operations, the newest first: days downwards, within a day too. */
export function newestFirst(ops: Record<string, FeedOp[]>): FeedOp[] {
  return Object.keys(ops)
    .sort((a, b) => b.localeCompare(a))
    .flatMap((m) => [...ops[m]].reverse());
}

export interface Day {
  d: string;
  ops: FeedOp[];
}
/** By their days, as they come. */
export function daysOf(ops: readonly FeedOp[]): Day[] {
  const out: Day[] = [];
  for (const o of ops) {
    const last = out[out.length - 1];
    if (last?.d === o.d) last.ops.push(o);
    else out.push({ d: o.d, ops: [o] });
  }
  return out;
}

/* ---------------- The cash box ---------------- */

const inBox = (o: Pick<FeedOp, 'after'>) => o.after !== undefined;
/** What it did to the cash, with its sign; a count — by its difference. */
export const effect = (o: FeedOp) => (o.count ? o.count.diff : o.dir === 'in' ? o.f : o.dir === 'out' ? -o.f : 0);

/** One line of the cash's arithmetic: its words' key, its sum with its sign, what it opens. */
export interface CashRow {
  key: 'in' | 'fromYou' | 'fromBank' | 'out' | 'toYou' | 'toBank' | 'fix' | 'diff';
  f: number;
  ops: FeedOp[];
  pick: Picked;
}
/** How the cash came from one figure to another: `from` + the rows = `to`, always. */
export interface CashSum {
  from: number;
  rows: CashRow[];
  to: number;
  /** The count it goes on from. */
  count?: FeedOp;
}
const CASH_ROWS: { key: CashRow['key']; is: (o: FeedOp) => boolean; pick: Picked }[] = [
  { key: 'in', is: (o) => o.dir === 'in' && cameIn(o), pick: { side: 'in', box: 'in' } },
  { key: 'fromYou', is: (o) => o.kind === 'from_you', pick: { side: 'fromYou', box: 'in' } },
  { key: 'fromBank', is: (o) => o.kind === 'move' && o.dir === 'in', pick: { kind: 'move', box: 'in' } },
  { key: 'out', is: (o) => o.dir === 'out' && wentOut(o), pick: { side: 'out', box: 'out' } },
  { key: 'toYou', is: (o) => o.kind === 'to_you', pick: { side: 'toYou', box: 'out' } },
  { key: 'toBank', is: (o) => o.kind === 'move' && o.dir === 'out', pick: { kind: 'move', box: 'out' } },
  { key: 'fix', is: (o) => o.kind === 'fix', pick: { kind: 'fix' } },
  { key: 'diff', is: (o) => !!o.count?.diff, pick: { kind: 'count', diff: true } },
];
const cashRows = (box: readonly FeedOp[], within: Picked): CashRow[] =>
  CASH_ROWS.map((r) => ({ r, ops: box.filter(r.is) }))
    .filter((x) => x.ops.length)
    .map(({ r, ops }) => ({ key: r.key, f: ops.reduce((n, o) => n + effect(o), 0), ops, pick: { ...within, ...r.pick } }));

/**
 * Written down on a later day for the day of this count: the count held it already (its difference was made again with it), though the
 * book has it after the count — by the clock it was typed at. v1.154.1: the book stands by the count itself (domain/ledger.ts
 * `standByCounts`), and the cash after a count is the cash counted; only a feed of a garage's server from before has it otherwise.
 */
const heldBy = (o: FeedOp, count: FeedOp) => o.d === count.d && !o.t && !o.count && count.after !== count.count!.actual;

/** The cash of now: from the last count (none yet — from the beginning). */
export function cashNow(all: readonly FeedOp[], head: Pick<FeedHead, 'cash'>): CashSum {
  const box = all.filter(inBox);
  const i = box.findIndex((o) => o.count);
  const count = i >= 0 ? box[i] : undefined;
  const rows = cashRows(count ? box.slice(0, i).filter((o) => !heldBy(o, count)) : box, count ? { since: count.k } : {});
  return { from: head.cash.f - rows.reduce((n, r) => n + r.f, 0), rows, to: head.cash.f, ...(count ? { count } : {}) };
}

/** The cash of a day (YYYY-MM-DD) or a month (YYYY-MM): what it began with, what it ended with; no cash moved — nothing to say. */
export function cashOf(all: readonly FeedOp[], when: string): CashSum | undefined {
  // (`all` is the newest first; a day's operations are together)
  const box = all.filter((o) => inBox(o) && o.d.startsWith(when));
  if (!box.length) return undefined;
  const first = box[box.length - 1];
  return { from: first.after! - effect(first), rows: cashRows(box, when.length > 7 ? { d: when } : { m: when }), to: box[0].after! };
}

/* ---------------- What a month was ---------------- */

export interface Part {
  /** What the list is picked by. */
  key: string;
  name: string;
  f: number;
  ops: FeedOp[];
}
function parts(ops: readonly FeedOp[], key: (o: FeedOp) => string, name: (o: FeedOp) => string): Part[] {
  const by = new Map<string, Part>();
  for (const o of ops) {
    const k = key(o);
    const p = by.get(k) ?? { key: k, name: name(o), f: 0, ops: [] };
    p.f += o.f;
    p.ops.push(o);
    by.set(k, p);
  }
  return [...by.values()].sort((a, b) => b.f - a.f || a.name.localeCompare(b.name));
}
const WAY_ORDER: Way[] = ['cash', 'card', 'transfer', 'cheque', 'you', 'credit'];

/** What an operation was for: a debt paid back and a refund — their own; else the garage's category. */
export const purposeOf = (o: Pick<FeedOp, 'kind' | 'cat'>) => (o.kind === 'debt_paid' || o.kind === 'refund' ? o.kind : (o.cat ?? ''));
export const purposeName = (key: string, cats: FeedHead['cats'], lang: OwnerLang) => {
  const w = wordsOf(lang);
  return key === 'debt_paid' ? w.kind.debt_paid : key === 'refund' ? w.refunds : (cats[key]?.[lang] ?? w.other);
};
export const byPurpose = (ops: readonly FeedOp[], cats: FeedHead['cats'], lang: OwnerLang): Part[] =>
  parts(ops, purposeOf, (o) => purposeName(purposeOf(o), cats, lang));
export const byWay = (ops: readonly FeedOp[], lang: OwnerLang): Part[] =>
  parts(
    ops,
    (o) => o.way,
    (o) => (o.way === 'you' ? (o.dir === 'in' ? wordsOf(lang).way.youIn : wordsOf(lang).way.youOut) : wordsOf(lang).way[o.way]),
  ).sort((a, b) => WAY_ORDER.indexOf(a.key as Way) - WAY_ORDER.indexOf(b.key as Way));
/** «313.75 cash + 1,004.85 card»; one way — its word alone. */
export function splitText(ops: readonly FeedOp[], lang: OwnerLang): string {
  const w = wordsOf(lang).by;
  const word = (p: Part) => w[p.key === 'you' && p.ops[0].dir === 'in' ? 'youIn' : (p.key as Way)];
  const by = byWay(ops, lang);
  return by.length > 1 ? by.map((p) => `${sum(p.f)} ${word(p)}`).join(' + ') : by.map(word).join('');
}
/** By whose name an operation stands; of nobody — by what it was (in one language: it is a key). */
const whoKey = (o: FeedOp, cats: FeedHead['cats']) => o.who ?? `~${titleOf(o, cats, 'en')}`;
/** Who paid (income of no customer — by what it was). */
export const byWho = (ops: readonly FeedOp[], cats: FeedHead['cats'], lang: OwnerLang): Part[] =>
  parts(
    ops,
    (o) => whoKey(o, cats),
    (o) => o.who ?? titleOf(o, cats, lang),
  );

/* ---------------- Picked out ---------------- */

/** A part of the history: what every sum opens, what a search finds. */
export interface Picked {
  /** A month (YYYY-MM), a day (YYYY-MM-DD). */
  m?: string;
  d?: string;
  /** From this day on. */
  from?: string;
  /** After this operation (the last count of the cash). */
  since?: string;
  side?: Side | readonly Side[];
  /** Of the cash box: what came into it, what went out of it. */
  box?: 'in' | 'out';
  kind?: Kind;
  /** `purposeOf`. */
  cat?: string;
  way?: Way;
  /** Money of this person — or on a job of theirs: everything with them. */
  who?: string;
  /** This customer's (their id): of two with one name — the right one. */
  c?: string;
  /** Exactly the operations under this name (a line of `byWho`); '' — those with no name. */
  name?: string;
  /** Of the counts — those that did not match. */
  diff?: true;
  /** This car: its plate (its name, when it has none). */
  car?: string;
  q?: string;
}
export const carKey = (o: Pick<FeedOp, 'job'>) => o.job?.plate ?? o.job?.car;

export function pick(all: readonly FeedOp[], p: Picked, cats: FeedHead['cats'] = {}): FeedOp[] {
  const till = p.since ? all.findIndex((o) => o.k === p.since) : -1;
  const list = till >= 0 ? all.slice(0, till).filter((o) => !heldBy(o, all[till])) : all;
  const sides = p.side === undefined ? undefined : typeof p.side === 'string' ? [p.side] : p.side;
  return list.filter(
    (o) =>
      (!p.m || o.d.startsWith(p.m)) &&
      (!p.d || o.d === p.d) &&
      (!p.from || o.d >= p.from) &&
      (!sides || sides.includes(sideOf(o))) &&
      (!p.box || (inBox(o) && o.dir === p.box)) &&
      (!p.kind || o.kind === p.kind) &&
      (p.cat === undefined || purposeOf(o) === p.cat) &&
      (!p.way || (o.way === p.way && o.kind !== 'count')) &&
      (!p.who || o.who === p.who || o.owe === p.who || o.job?.who === p.who) &&
      (!p.c || o.c === p.c || o.job?.c === p.c) &&
      (p.name === undefined || (p.name ? whoKey(o, cats) === p.name : !o.who)) &&
      (!p.diff || !!o.count?.diff) &&
      (!p.car || carKey(o) === p.car) &&
      (!p.q || found(o, p.q, cats)),
  );
}

const MONTHS = 'january february march april may june july august september october november december января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

/** Every word he typed is somewhere in it: whose, what, which car, its plate, the job, the seller, the category — or it is its sum. */
function found(o: FeedOp, q: string, cats: FeedHead['cats']): boolean {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const c = o.cat ? cats[o.cat] : undefined;
  const text = plain(
    [o.who, o.owe, o.note, ...(o.lines ?? []).map((l) => l[0]), o.job?.car, o.job?.plate, o.job?.who, o.job?.n ? `№${o.job.n} #${o.job.n}` : '', c?.en, c?.ru, titleOf(o, cats, 'en'), titleOf(o, cats, 'ru'), ...(o.paid?.jobs ?? []).map((j) => `№${j.n} ${j.car ?? ''}`), o.count?.why].filter(Boolean).join(' '),
  );
  const days = [plain(dayText(o.d, 'en', o.d)), plain(dayText(o.d, 'ru', o.d)), `${Number(o.d.slice(8))}/${Number(o.d.slice(5, 7))}`, `${o.d.slice(8)}/${o.d.slice(5, 7)}`, o.d.slice(0, 4)];
  const amount = (o.f / 100).toFixed(2);
  // «17 december»: that day, not everything with a 17 in it.
  const date = plain(q).match(/(?:^|\s)(\d{1,2})\s+(\p{L}{3,})/u);
  const dated = date && MONTHS.some((m) => m.startsWith(date[2])) ? `${Number(date[1])} ${date[2]}` : undefined;
  if (dated && !days[0].startsWith(dated) && !days[1].startsWith(dated)) return false;
  return words.every((w) => {
    if (dated && date && (w === date[1] || w === date[2])) return true;
    if (text.includes(w) || days.some((d) => d === w || (w.length > 2 && d.split(' ').some((x) => x.startsWith(w))))) return true;
    // «1,240», «1240.5»: its sum.
    const n = w.replace(/,/g, '');
    return /^\d{2,}(\.\d*)?$/.test(n) && (n.includes('.') ? amount.startsWith(n) : amount.startsWith(`${n}.`));
  });
}

/** Whose names there are — customers, sellers, employees — for a choice: the most often met first. */
export function names(ops: readonly FeedOp[]): string[] {
  return [...new Set(ops.flatMap((o) => [o.who, o.owe]).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
}

/** How much of a customer's debt is past its term. */
export const lateOf = (d: FeedDebtor, today: string) => total(d.rows.filter((r) => r.due && r.due < today));

/** What was bought, as it is shown: the garage's capitals as words. */
export const bought = (o: FeedOp) => (o.lines ?? []).map(([name, qty, unit]) => ({ name: calm(name), qty, unit }));

/** The digits of an Arabic keyboard are digits. */
export const plainDigits = (text: string) => text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\u066b/g, '.').replace(/\u066c/g, ',');

/**
 * A sum he types, in fils: «1240», «1,240.50», «1.240,50», «1240,5» — the point of a Russian keyboard is a comma —, «500,» (not typed to its
 * end). Three digits after a sign are thousands. Not a sum — nothing: never another sum instead.
 */
export function filsOf(text: string): number | undefined {
  const m = /^(\d{1,3}(?:[.,]\d{3})+|\d{1,9})(?:[.,](\d{0,2}))?$/.exec(plainDigits(text).replace(/[\s\u00a0]/g, ''));
  return m ? Number(m[1].replace(/[.,]/g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : undefined;
}
