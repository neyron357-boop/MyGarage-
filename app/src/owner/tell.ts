import type { Feed, FeedHead, FeedOp } from './types';
import { cameIn, splitText, total, wentOut } from './sums';
import { calm, countWord, dayHead, dayText, fill, kindWord, sum, titleOf, wayWas, wayWord, wordsOf, type OwnerLang } from './words';
import { lookOf, type SignName } from './looks';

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
  /** The same operation again takes the place of its notification (an iPhone puts it beside the first: it knows no places). */
  tag: string;
  /** The operation it opens (none — the list). */
  open?: string;
}

type Cats = FeedHead['cats'];

/*
 * v1.114 («куча текста не делай. слева разные иконки в зависимости от типа транзакции, справа понятный, не загруженная информация»).
 * An iPhone draws the app's own icon on the left of every notification and «from <the app's name>» under the first line — a web app
 * changes neither (WebKit takes no `icon`, up to iOS 27). So the sign of what it is stands first in the title, as banks do it:
 *
 *   💰 +1,240.00 AED · Card          — the sign, the sum, how: what does not fit in one line is cut from the end, never the sum
 *   Ahmed Saleh · Toyota Camry       — who or what, and the car
 *   300.00 still to pay              — only when there is something to say: still to pay, owed to whom, in parts, another day
 */
const EMOJI: Record<SignName, string> = {
  part: '⚙️',
  oil: '🛢️',
  building: '🏢',
  person: '👷',
  bolt: '💡',
  pump: '⛽',
  wrench: '🔧',
  handshake: '🤝',
  truck: '🚚',
  cup: '☕',
  shield: '🛡️',
  bank: '🏦',
  paper: '📄',
  megaphone: '📣',
  phone: '📱',
  drop: '💧',
  alert: '⚠️',
  tag: '🏷️',
  back: '↩️',
  refund: '💸',
  in: '💰',
  you: '👤',
  swap: '🏦',
  pencil: '✏️',
  count: '🧮',
  credit: '⏳',
};
const CORRECTED = EMOJI.pencil;
const CANCELLED = '❌';
const SEVERAL = '📋';
const EVENING_SIGN = '🌙';

const dot = (...x: (string | undefined | false)[]) => x.filter(Boolean).join(' · ');
const lines = (...x: (string | undefined | false)[]) => x.filter(Boolean).join('\n');
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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

/** What of a purchase in parts was money: its part on credit is not. All of it on credit — all of it. */
const moneyOf = (g: FeedOp[]) => {
  const paid = g.filter((o) => o.dir !== 'none');
  return paid.length ? paid : g;
};
/** Between him and the garage, the garage and the bank, a correction, a count: what it is is the whole of it — no seller, no category. */
const own = (o: FeedOp) => o.kind === 'from_you' || o.kind === 'to_you' || o.kind === 'move' || o.kind === 'fix' || o.kind === 'count';

const signOf = (g: FeedOp[], cats: Cats) => EMOJI[moneyOf(g)[0].kind === 'credit_buy' ? 'credit' : lookOf(moneyOf(g)[0], cats).sign];
/** «+1,240.00 AED», «−126.00 AED»; with no sign — what is in neither sum, as in the app's own list (a correction says which way it went). */
function figure(g: FeedOp[]): string {
  const of = moneyOf(g);
  const plus = cameIn(of[0]) || (of[0].kind === 'fix' && of[0].dir === 'in');
  const minus = wentOut(of[0]) || (of[0].kind === 'fix' && of[0].dir === 'out');
  return `${plus ? '+' : minus ? '−' : ''}${sum(total(of))} AED`;
}
/** How it was paid; paid several ways — nothing (its second line says them); of his own hand-overs, the bank, a correction — what it is. */
function way(g: FeedOp[], lang: OwnerLang): string | undefined {
  const of = moneyOf(g);
  if (own(of[0])) return kindWord(of[0], lang);
  return of.every((o) => o.way === of[0].way) ? wayWord(of[0], lang) : undefined;
}
const headline = (g: FeedOp[], cats: Cats, lang: OwnerLang) => `${signOf(g, cats)} ${g[0].count ? dot(countWord(g[0].count, lang), kindWord(g[0], lang)) : dot(figure(g), way(g, lang))}`;

/** The car by its make and model; taken in by its plate alone — by that. */
const carOf = (o: FeedOp) => o.job?.car ?? o.job?.plate;
/** Whom the garage owes for it. */
const owed = (g: FeedOp[]) => {
  const o = g.find((x) => x.kind === 'credit_buy');
  // (in parts, for no car: the shop itself stands in the first line)
  return o && (o.owe ?? (g.length === 1 || carOf(g[0]) ? o.who : undefined));
};
const owesWho = (g: FeedOp[], lang: OwnerLang) => {
  const who = owed(g);
  return who && fill(wordsOf(lang).owedTo, { who });
};
/** His own money that did not go through the cash box: by the bank or how else. */
const byBank = (o: FeedOp, lang: OwnerLang) => (o.kind === 'from_you' || o.kind === 'to_you') && o.after === undefined && wayWord(o, lang);
/** Who or what, and the car (none — the shop): two things, no more. */
function what(g: FeedOp[], cats: Cats, lang: OwnerLang): string {
  const o = g[0];
  // (of the cash counted — why it did not match, when the garage knows)
  if (own(o)) return calm(o.count?.why ?? o.note ?? '');
  const name = titleOf(o, cats, lang);
  const kind = kindWord(o, lang);
  const rest = (o.kind === 'salary' || o.kind === 'debt_paid' || o.kind === 'refund') && name !== kind ? kind : (carOf(o) ?? (o.kind !== 'customer' && o.who !== owed(g) ? o.who : undefined));
  return dot(name, rest?.toLowerCase() !== name.toLowerCase() && rest);
}
const dayOf = (o: FeedOp, lang: OwnerLang, today: string) => o.d !== today && fill(wordsOf(lang).forDay, { day: dayText(o.d, lang, today) });
const inParts = (g: FeedOp[], lang: OwnerLang) => g.length > 1 && splitText(g, lang);

/** Of the cash itself — why, and of which day, in one line: the cash of now stands under it. */
const why = (g: FeedOp[], cats: Cats, lang: OwnerLang, today: string, first?: string) => {
  const day = dayOf(g[0], lang, today);
  const note = what(g, cats, lang);
  return up(dot(first, note, day && (first || note ? low(day) : day)));
};

/** Under the title. `cash` — what is in the cash now: said where the cash itself is what it is about. */
function under(g: FeedOp[], cats: Cats, lang: OwnerLang, today: string, cash: number): string {
  const w = wordsOf(lang);
  const o = g[0];
  if (own(o) && o.after !== undefined) return lines(why(g, cats, lang, today), `${w.cashNow}: ${sum(cash)}`);
  return lines(
    what(g, cats, lang),
    // (one line of facts, begun as a line is)
    up(dot(
      o.kind === 'customer' && (o.pre || o.paid) && titleOf(o, cats, lang) !== kindWord(o, lang) && kindWord(o, lang),
      o.kind === 'customer' && !o.pre && !!o.inv?.due && fill(w.stillToPay, { sum: sum(o.inv.due) }),
      byBank(o, lang),
      inParts(g, lang),
      owesWho(g, lang) || (g.length === 1 && o.kind === 'credit_buy' && w.notPaid),
      dayOf(o, lang, today),
    )),
  );
}

/** One operation as its notification says it. */
export const asTold = (o: FeedOp, cats: Cats, lang: OwnerLang, today: string) => ({ title: headline([o], cats, lang), body: under([o], cats, lang, today, o.after ?? 0) });

/** A part of a purchase told alone (typed, put right or taken back later than the other) — a notification of its own, or the next part's would take its place. */
const tagOf = (g: FeedOp[]) => (g.length > 1 ? g[0].split! : g[0].k);

/** The notifications of what is new — each operation its own (a purchase in parts is one), a flood one. */
export function messagesOf(news: News, head: Pick<FeedHead, 'cats' | 'today' | 'cash'>, lang: OwnerLang): Message[] {
  const w = wordsOf(lang);
  const cash = head.cash.f;
  const many = (n: number) => fill(w.many, { n });
  const moved = (list: FeedOp[]) => dot(...sumsOf(list, lang));
  /** Of many: two by their names, and how many more. */
  const names = (l: FeedOp[][]) => {
    const each = l.map((g) => titleOf(g[0], head.cats, lang));
    const said = [...new Set(each)].slice(0, 2);
    const more = each.filter((x) => !said.includes(x)).length;
    return dot(...said, more > 0 && fill(w.more, { n: more }));
  };
  const out: Message[] = [];

  const fresh = together(news.fresh);
  if (fresh.length > MANY) {
    // (what is in neither of the two sums is not hidden by them: his own money, a debt made, a cash that did not match)
    const beside = (['from_you', 'to_you', 'credit_buy'] as const).map((k) => [k, total(news.fresh.filter((o) => o.kind === k))] as const).filter(([, f]) => f > 0);
    const off = news.fresh.filter((o) => o.count?.diff).at(-1);
    out.push({
      title: `${SEVERAL} ${many(fresh.length)}`,
      body: lines(moved(news.fresh), ...beside.map(([k, f]) => `${w.kind[k]}: ${sum(f)}`), off && dot(kindWord(off, lang), countWord(off.count!, lang).toLowerCase())) || names(fresh),
      tag: `many:${news.fresh.at(-1)!.k}`,
    });
  } else for (const g of fresh) out.push({ title: headline(g, head.cats, lang), body: under(g, head.cats, lang, head.today, cash), tag: tagOf(g), open: g[0].k });

  const before = new Map(news.changed.map((x) => [x.op.k, x.was]));
  const changed = together(news.changed.map((x) => x.op));
  const gone = together(news.gone);
  const flood = changed.length + gone.length > MANY;
  if (flood && changed.length > 1) out.push({ title: `${CORRECTED} ${dot(w.corrected, many(changed.length))}`, body: names(changed), tag: `many:${changed.at(-1)![0].k}` });
  else
    for (const g of changed) {
      const [op] = g;
      const was = g.map((o) => before.get(o.k)!);
      const tag = tagOf(g);
      if (op.count) {
        // The cash was counted, and an operation of that day came or changed since: only the difference is another one.
        out.push({ title: `${CORRECTED} ${dot(countWord(op.count, lang), kindWord(op, lang))}`, body: lines(why(g, head.cats, lang, head.today, dot(w.corrected, fill(w.was, { what: countWord(was[0].count!, lang).toLowerCase() }))), `${w.cashNow}: ${sum(cash)}`), tag, open: op.k });
        continue;
      }
      // (in parts, and the parts are others now: as they were — a sum of money and debt together would say nothing)
      const parts = inParts(was, lang) !== inParts(g, lang) && inParts(was, lang);
      const old = [parts || (total(was) !== total(g) && sum(total(was))), !parts && was[0].way !== op.way && wayWas(was[0], lang), was[0].d !== op.d && dayText(was[0].d, lang, head.today)].filter(Boolean).join(', ');
      const on = dayOf(op, lang, head.today);
      out.push({
        title: `${CORRECTED} ${dot(w.corrected, figure(g))}`,
        body: lines(what(g, head.cats, lang), up(dot(inParts(g, lang) || way(g, lang), (op.kind === 'from_you' || op.kind === 'to_you') && (was[0].way !== op.way || op.after === undefined) && wayWord(op, lang), owesWho(g, lang), on && low(on), old && fill(w.was, { what: old })))),
        tag,
        open: op.k,
      });
    }
  if (flood && gone.length > 1) out.push({ title: `${CANCELLED} ${dot(w.cancelled, many(gone.length))}`, body: names(gone), tag: `many:${gone.at(-1)![0].k}` });
  else
    for (const g of gone) {
      const [op] = g;
      out.push({
        title: `${CANCELLED} ${dot(w.cancelled, op.count ? kindWord(op, lang) : figure(g))}`,
        body: lines(
          op.count ? `${w.cashNow}: ${sum(cash)}` : dot(own(op) && kindWord(op, lang), what(g, head.cats, lang)),
          // (a debt that is no more is said as it was: a figure with no sign, or its part that was money, does not say it)
          up(dot(...(g.some((o) => o.kind === 'credit_buy') ? [inParts(g, lang) || way(g, lang), owesWho(g, lang)] : []), dayOf(op, lang, head.today))),
        ),
        tag: tagOf(g),
      });
    }
  return out;
}

/** «Came in 500.00», «Went out 126.00» — what there was of the two. */
function sumsOf(list: FeedOp[], lang: OwnerLang): string[] {
  const w = wordsOf(lang);
  const i = total(list.filter(cameIn));
  const o = total(list.filter(wentOut));
  return [...(i > 0 ? [`${w.in} ${sum(i)}`] : []), ...(o > 0 ? [`${w.out} ${sum(o)}`] : [])];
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
  const both = [...late.sort((a, b) => a.at.localeCompare(b.at)), ...ops];
  const count = both.filter((o) => o.count).pop()?.count;
  const ofKind = (k: 'from_you' | 'to_you' | 'credit_buy') => total(both.filter((o) => o.kind === k));
  return {
    title: `${EVENING_SIGN} ${dayHead(day, lang, feed.head.today)}`,
    body: lines(
      dot(...sumsOf(ops, lang)),
      sumsOf(late, lang).length > 0 && fill(w.dayAlso, { what: dot(...sumsOf(late, lang).map(low)) }),
      ...(['from_you', 'to_you', 'credit_buy'] as const).map((k) => ofKind(k) > 0 && `${w.kind[k]}: ${sum(ofKind(k))}`),
      // (counted and it did not match: said beside the cash itself)
      dot(`${w.cashNow}: ${sum(feed.head.cash.f)}`, !!count?.diff && countWord(count, lang).toLowerCase()),
    ),
    tag: `day:${day}`,
    open: `day:${day}`,
  };
}
