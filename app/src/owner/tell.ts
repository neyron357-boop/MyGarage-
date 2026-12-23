import type { Feed, FeedHead, FeedOp } from './types';
import { cameIn, splitText, total, wentOut } from './sums';
import { calm, catName, countWord, dayHead, dayText, didWord, fill, kindWord, sum, titleOf, wayWord, wordsOf, type OwnerLang } from './words';

/*
 * What the owner is told, and when (v1.109: «в это приложение приходит оповещение по каждой операции») — the garage's server asks this
 * file (server/src/owner.mjs), pure.
 *
 * Each operation once, with what it is about in it. Not at once: the manager types an operation in steps — the sum, then the way, then
 * the job (on the garage's own records: 45 of 47 corrections in the first 40 seconds), takes a wrong one back («Отменить», 8 s), and an
 * expense gets its category from the AI. So it is said when nothing about it has changed for `QUIET_MS`, at the latest after `MOST_MS`.
 * Said, then put right (another sum, way or day) — said again in the same notification, with what it was; cancelled — that too. A flood
 * (an import, a day's papers typed at once) — one notification for them all.
 */

export const QUIET_MS = 30_000;
export const MOST_MS = 3 * 60_000;
/** More than this at once — one notification for them together. */
export const MANY = 5;

/** What of an operation he was told, by which a change is told again. */
export const factsOf = (o: FeedOp) => [o.dir, o.f, o.kind === 'count' ? '' : o.way, o.d].join('|');
/** All that is still being typed: while it changes, nothing is said. */
export const draftOf = (o: FeedOp) => [factsOf(o), o.kind, o.cat ?? '', o.who ?? '', o.owe ?? '', o.note ?? '', o.job?.n ?? '', o.lines?.length ?? 0].join('|');

export interface Told {
  k: string;
  /** What he was told last (`factsOf`). */
  facts: string;
  /** The operation as it was then — to say what is cancelled. */
  op: FeedOp;
  /** Told, then put right: what he was told first, and when it changed (ISO). */
  first?: Pick<FeedOp, 'f' | 'way' | 'd' | 'dir' | 'count'>;
  fixedAt?: string;
}

/** What an operation's line says of its being put right: only what differs from what he was told first. */
export function wasOf(t: Told | undefined, op: FeedOp): FeedOp['was'] {
  if (!t?.first || !t.fixedAt) return undefined;
  const was = op.count
    ? { ...(t.first.count && t.first.count.diff !== op.count.diff ? { diff: t.first.count.diff } : {}) }
    : { ...(t.first.f !== op.f ? { f: t.first.f } : {}), ...(t.first.way !== op.way ? { way: t.first.way } : {}), ...(t.first.d !== op.d ? { d: t.first.d } : {}) };
  return Object.keys(was).length ? { ...was, at: t.fixedAt } : undefined;
}

export interface Waiting {
  draft: string;
  /** First seen, and last changed (ms). */
  since: number;
  at: number;
}

export interface News {
  fresh: FeedOp[];
  changed: { op: FeedOp; was: FeedOp }[];
  gone: FeedOp[];
}

/**
 * What to say now: the operations of the feed against what he was told. `waiting` — the ones being typed (kept between calls, changed
 * here). `next` — when to look again (ms from now), if something waits.
 */
export function whatIsNew(feed: Feed, told: ReadonlyMap<string, Told>, waiting: Map<string, Waiting>, now: number): { news: News; next?: number } {
  const news: News = { fresh: [], changed: [], gone: [] };
  let next: number | undefined;
  const live = new Set<string>();
  /** Whether it has been left alone long enough. */
  const settled = (k: string, draft: string): boolean => {
    const w = waiting.get(k);
    if (!w || w.draft !== draft) waiting.set(k, { draft, since: w?.since ?? now, at: now });
    const x = waiting.get(k)!;
    const due = Math.min(x.at + QUIET_MS, x.since + MOST_MS);
    if (due <= now) return true;
    next = Math.min(next ?? Infinity, due - now);
    return false;
  };
  for (const list of Object.values(feed.ops)) {
    for (const op of list) {
      live.add(op.k);
      const t = told.get(op.k);
      if (t && t.facts === factsOf(op)) waiting.delete(op.k);
      else if (settled(op.k, draftOf(op))) {
        if (t) news.changed.push({ op, was: t.op });
        else news.fresh.push(op);
      }
    }
  }
  for (const t of told.values()) if (!live.has(t.k) && settled(t.k, 'gone')) news.gone.push(t.op);
  // A flood still coming in (an import, the phone back after a day without the net): said once, when all of it is here.
  const waits = [...waiting].filter(([k]) => live.has(k) && !told.has(k) && !news.fresh.some((o) => o.k === k));
  if (waits.length && news.fresh.length + waits.length > MANY && news.fresh.some((o) => (waiting.get(o.k)?.since ?? now) + MOST_MS > now)) news.fresh = [];
  // Typed and taken back before it was said: nothing was.
  for (const k of [...waiting.keys()]) if (!live.has(k) && !told.has(k)) waiting.delete(k);
  news.fresh.sort((a, b) => a.at.localeCompare(b.at) || a.k.localeCompare(b.k));
  return { news, next };
}

export interface Message {
  title: string;
  body: string;
  /** The same operation again takes the place of its notification. */
  tag: string;
  /** The operation it opens (none — the list). */
  open?: string;
}

type Cats = FeedHead['cats'];
const join = (...x: (string | undefined | false)[]) => x.filter(Boolean).join(' · ');

/** The parts of an expense paid in several ways — one purchase. */
function together(list: FeedOp[]): FeedOp[][] {
  const out: FeedOp[][] = [];
  const by = new Map<string, FeedOp[]>();
  for (const o of list) {
    const had = o.split ? by.get(o.split) : undefined;
    if (had) {
      had.push(o);
      continue;
    }
    const g = [o];
    if (o.split) by.set(o.split, g);
    out.push(g);
  }
  return out;
}

const lines = (...x: (string | undefined | false)[]) => x.filter(Boolean).join('\n');
const comma = (...x: (string | undefined | false)[]) => x.filter(Boolean).join(', ');
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const paidOf = (g: FeedOp[]) => g.filter((o) => o.dir !== 'none');

/**
 * The operation in a few short lines (a locked phone shows three or four): what and from whom, for which car, and the cash after it.
 * `how` — an operation put right or taken back: how it was paid is said here (its first words do not), what its invoice was then is not.
 * `now` — what is in the cash now: an operation of
 * another day, or one put right, has another figure in the book after it.
 */
function under(g: FeedOp[], cats: Cats, lang: OwnerLang, today: string, now: number | undefined, how = false): string {
  const w = wordsOf(lang);
  const o = g[0];
  const day = o.d !== today && fill(w.forDay, { day: dayText(o.d, lang, today) });
  const moved = g.filter((x) => x.after !== undefined).at(-1);
  const cash = moved && `${w.cashNow}: ${sum(now ?? moved.after!)}`;
  if (o.kind === 'count') return lines(o.count?.why && calm(o.count.why), day, cash);
  if (o.kind === 'from_you' || o.kind === 'to_you' || o.kind === 'move' || o.kind === 'fix') return lines(o.note && calm(o.note), day, cash);
  const title = titleOf(o, cats, lang);
  const kind = o.kind === 'salary' || o.kind === 'refund' || o.kind === 'debt_paid' || (o.kind === 'customer' && (o.pre || o.paid)) ? kindWord(o, lang) : '';
  const cat = catName(o, cats, lang);
  const car = o.job && [o.job.car, o.job.plate].filter(Boolean).join(' · ');
  const owe = g.find((x) => x.owe)?.owe;
  return lines(
    comma(
      title,
      o.who !== title && o.who,
      kind && kind !== title && low(kind),
      !how && o.kind === 'customer' && !o.pre && o.inv && (o.inv.due > 0 ? fill(w.stillToPay, { sum: sum(o.inv.due) }) : w.paidFull),
      how && g.length === 1 && o.kind !== 'credit_buy' && o.way !== 'you' && w.by[o.way],
    ),
    // One purchase, several ways (v1.111: its part on credit — whom the garage owes, when another one paid for the shop).
    g.length > 1 && comma(splitText(g, lang), paidOf(g).length > 0 && owe && fill(w.owedTo, { who: owe })),
    o.kind === 'debt_paid' && o.note && calm(o.note),
    car || ((o.kind === 'expense' || o.kind === 'credit_buy') && cat !== title && cat),
    // v1.111: another one paid for the shop — whom the garage owes.
    o.kind === 'credit_buy' && !paidOf(g).length && comma(w.notPaid, owe && fill(w.owedTo, { who: owe })),
    day,
    cash,
  );
}

/** «Went out 300.00 AED» — partly from the cash, partly by the owner himself: not «you paid» all of it. */
function did(g: FeedOp[], lang: OwnerLang): string {
  const paid = paidOf(g);
  const of = paid.length ? paid : g;
  return didWord(of.some((o) => o.way !== of[0].way) ? { ...of[0], way: 'cash' } : of[0], lang, total(of));
}
/** The first words: what happened to the money, how much and how — a purchase in parts by what was paid, all on credit by what was bought. */
function headline(g: FeedOp[], lang: OwnerLang): string {
  const paid = paidOf(g);
  const of = paid.length ? paid : g;
  const ways = new Set(of.map((o) => o.way));
  const way = of[0].way;
  const how = ways.size === 1 && way !== 'you' && way !== 'credit' && of[0].kind !== 'count' && of[0].kind !== 'move' && of[0].kind !== 'fix' && wordsOf(lang).by[way];
  return comma(did(g, lang), how);
}

/** One operation as its notification says it. */
export const asTold = (o: FeedOp, cats: Cats, lang: OwnerLang, today: string) => ({ title: headline([o], lang), body: under([o], cats, lang, today, undefined) });

/** Put right, taken back: a part alone (the manager takes a purchase in parts back one by one) — a notification of its own, or the next part's would take its place. */
const tagOf = (g: FeedOp[]) => (g.length > 1 ? g[0].split! : g[0].k);

/** The notifications of what is new — each operation its own (a purchase in parts is one), a flood one. */
export function messagesOf(news: News, head: Pick<FeedHead, 'cats' | 'today' | 'cash'>, lang: OwnerLang): Message[] {
  const w = wordsOf(lang);
  const cash = head.cash.f;
  const inCash = (list: FeedOp[]) => list.some((o) => o.after !== undefined) && `${w.cashNow}: ${sum(cash)}`;
  const moved = (list: FeedOp[]) => join(total(list.filter(cameIn)) > 0 && `${w.in} ${sum(total(list.filter(cameIn)))}`, total(list.filter(wentOut)) > 0 && `${w.out} ${sum(total(list.filter(wentOut)))}`);
  const out: Message[] = [];

  const fresh = together(news.fresh);
  if (fresh.length > MANY)
    out.push({
      title: fill(w.many, { n: fresh.length }),
      body: lines(moved(news.fresh), ...fresh.slice(-3).map((g) => join(headline(g, lang), g[0].kind !== 'count' && titleOf(g[0], head.cats, lang))), fill(w.more, { n: fresh.length - 3 }), inCash(news.fresh)),
      tag: `many:${news.fresh.at(-1)!.k}`,
    });
  else for (const g of fresh) out.push({ title: headline(g, lang), body: under(g, head.cats, lang, head.today, cash), tag: g[0].split ?? g[0].k, open: g[0].k });

  const before = new Map(news.changed.map((x) => [x.op.k, x.was]));
  const changed = together(news.changed.map((x) => x.op));
  const gone = together(news.gone);
  const flood = changed.length + gone.length > MANY;
  if (flood && changed.length > 1)
    out.push({
      title: `${w.corrected}: ${fill(w.many, { n: changed.length })}`,
      body: lines(...changed.slice(-3).map((g) => join(g[0].count ? didWord(g[0], lang) : `${sum(total(g))} AED`, g[0].kind !== 'count' && titleOf(g[0], head.cats, lang))), changed.length > 3 && fill(w.more, { n: changed.length - 3 }), inCash(changed.flat())),
      tag: `many:${changed.at(-1)![0].k}`,
    });
  else
    for (const g of changed) {
      const [op] = g;
      const was = g.map((o) => before.get(o.k)!);
      const tag = tagOf(g);
      if (op.count) {
        // The cash was counted, and an operation of that day came or changed since: only the difference is another one.
        out.push({ title: didWord(op, lang), body: lines(`${w.corrected}, ${fill(w.was, { what: countWord(was[0].count!, lang).toLowerCase() })}`, under(g, head.cats, lang, head.today, cash)), tag, open: op.k });
        continue;
      }
      const other = join(was[0].way !== op.way && wayWord(was[0], lang), was[0].d !== op.d && dayText(was[0].d, lang, head.today));
      out.push({
        title: comma(`${w.corrected}: ${low(did(g, lang))}`, total(was) !== total(g) && fill(w.was, { what: sum(total(was)) })),
        body: lines(under(g, head.cats, lang, head.today, cash, true), other && fill(w.was, { what: other })),
        tag,
        open: op.k,
      });
    }
  if (flood && gone.length > 1)
    out.push({ title: `${w.cancelled}: ${fill(w.many, { n: gone.length })}`, body: lines(moved(news.gone), w.notCountedAll, inCash(news.gone)), tag: `many:${gone.at(-1)![0].k}` });
  else
    for (const g of gone) {
      const [op] = g;
      out.push({
        title: `${w.cancelled}: ${op.count ? `${low(w.kind.count)}, ${sum(op.count.actual)} AED` : low(did(g, lang))}`,
        body: lines(under(g, head.cats, lang, head.today, cash, true), !op.count && w.notCounted),
        tag: tagOf(g),
      });
    }
  return out;
}

/**
 * The evening in one notification — for an owner who wants only that: what came, what went, the cash. `since` — the moment of the
 * evening before (ISO): what was written down after it for days before today is said too. Nothing happened — nothing.
 */
export function dayMessage(feed: Feed, day: string, lang: OwnerLang, since?: string): Message | undefined {
  const w = wordsOf(lang);
  const ops = (feed.ops[day.slice(0, 7)] ?? []).filter((o) => o.d === day);
  const late = since ? Object.values(feed.ops).flatMap((l) => l.filter((o) => o.d < day && o.at > since)) : [];
  if (!ops.length && !late.length) return undefined;
  const said = (list: FeedOp[]) => {
    const i = total(list.filter(cameIn));
    const o = total(list.filter(wentOut));
    return comma(i > 0 && fill(w.dayIn, { sum: sum(i) }), o > 0 && fill(w.dayOut, { sum: sum(o) }));
  };
  const also = said(late) && fill(w.dayAlso, { what: said(late) });
  const both = [...late.sort((a, b) => a.at.localeCompare(b.at)), ...ops];
  const count = both.filter((o) => o.count).pop()?.count;
  const own = (k: 'from_you' | 'to_you') => total(both.filter((o) => o.kind === k));
  const name = dayHead(day, lang, feed.head.today);
  const what = said(ops);
  return {
    title: what ? fill(w.dayIs, { day: name, what }) : ops.length ? name : also || name,
    body: lines(
      ops.length > 0 && also,
      ...(['from_you', 'to_you'] as const).map((k) => own(k) > 0 && fill(k === 'from_you' ? w.did.fromYou : w.did.toYou, { sum: sum(own(k)) })), `${w.cashNow}: ${sum(feed.head.cash.f)}`, count && didWord({ kind: 'count', dir: 'none', way: 'cash', f: 0, count }, lang)),
    tag: `day:${day}`,
    open: `day:${day}`,
  };
}
