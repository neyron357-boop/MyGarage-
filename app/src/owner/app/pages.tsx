import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bought, byPurpose, byWay, byWho, carKey, cashNow, cashOf, daysOf, effect, lateOf, names, pick, purposeName, purposeOf, sideOf, splitText, total, type CashSum, type Part, type Picked, type Side } from '../sums';
import { asTold } from '../tell';
import type { FeedDebtor, FeedOp, Way } from '../types';
import { calm, countWord, dayHead, dayText, fill, isNumber, jobText, kindWord, sum, titleOf, wayWord, wordsOf } from '../words';
import { installed, isAndroid, isIos } from './link';
import { setLang, useLive } from './live';
import { Bar, Car, carName, Choose, Days, Fact, Hero, Line, monthName, nOps, OpRow, Photo, Scroll, Seg, Sign, Sum, useMoney, wasText, type Choice, type Route } from './parts';
import { pushState, setMode, turnOn, type PushState } from './push';
import { useNav, useOnTop, useRoot } from './stack';
import { count, type Text } from './text';

/*
 * The owner's screens (v1.109). Two kinds in the whole app — a sum with the operations it is made of, and one operation — and four rules
 * that hold on each: a figure opened is the figure at the top of what opens; a line under a column is drawn only when everything over it
 * gives the figure below; green with «+» is money that came in, black with «−» — that went out, grey with no sign — counted in neither
 * (his own cash, what is not paid yet); one thing has one name everywhere, in the notifications too.
 */

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const SIDE_NAME: Record<Exclude<Side, 'rest'>, 'in' | 'out' | 'fromYou' | 'toYou' | 'credit'> = { in: 'in', out: 'out', fromYou: 'fromYou', toYou: 'toYou', credit: 'credit' };
const SIDES = ['in', 'out', 'fromYou', 'toYou', 'credit'] as const;
const signOf = (side?: Side) => (side === 'in' ? '+' : side === 'out' ? '−' : '') as '+' | '−' | '';
const toneOf = (side?: Side) => (side === 'in' ? ('in' as const) : undefined);
/** A sum of one kind: green and +, black and −, grey with no sign. */
const SideSum = ({ f, side }: { f: number; side?: Side }) => <Sum f={f} sign={signOf(side)} tone={toneOf(side) ?? (side === 'out' || !side ? undefined : 'quiet')} />;

/** What a sum opens: its operations. */
function useOpen() {
  const nav = useNav<Route>();
  return (title: string, p: Picked, cap?: string) => () => nav.open({ p: 'slice', title, cap, pick: p });
}

/* ---------------- Money: where he stands, and everything that happened ---------------- */

export function Home() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const online = useLive((s) => s.online);
  const asOf = useLive((s) => s.asOf);
  const page = useRef<HTMLDivElement>(null);
  const first = all[all.length - 1];
  const counted = head.cash.count;
  const { toUs, weOwe } = head.debts;
  const late = useMemo(() => toUs.list.reduce((s, d) => s + lateOf(d, head.today), 0), [toUs, head.today]);
  // Out of touch — the sum says of when it is: an old figure never looks like a new one.
  const cap = online || !asOf ? t.cashNow : fill(t.cashAt, { when: whenText(asOf, lang, head.today, t.today) });
  return (
    <div className="fillpage" ref={page}>
      <header className="bar home">
        <div className="swap">
          <h1>{head.garage || t.app}</h1>
          <h1>
            <small>{t.cashShort}</small> <Sum f={head.cash.f} />
          </h1>
        </div>
        <button className="ic" aria-label={t.settings} onClick={() => nav.open({ p: 'settings' })} data-settings>
          {Sign.gear}
        </button>
      </header>
      <Scroll onScroll={(y) => page.current?.classList.toggle('gone', y > 62)}>
        <Hero
          cap={cap}
          f={head.cash.f}
          open={() => nav.open({ p: 'cash' })}
          say={counted && <CountSay c={counted} />}
        />
        <div className="group rule">
          {toUs.f > 0 ? <Line k={t.toUs} sub={late > 0 ? fill(t.lateSum, { sum: sum(late) }) : undefined} late v={<Sum f={toUs.f} />} open={() => nav.open({ p: 'debts' })} /> : <Line k={t.noDebtsUs} />}
          {weOwe.f > 0 ? <Line k={t.weOwe} v={<Sum f={weOwe.f} />} open={() => nav.open({ p: 'debts' })} /> : <Line k={t.noDebtsWe} />}
        </div>
        <Days ops={all} link sums month={(m) => <MonthHead m={m} />} />
        {first ? <p className="end">{fill(t.begins, { day: dayText(first.d, lang, head.today) })}</p> : <p className="end">{t.nothing}</p>}
      </Scroll>
    </div>
  );
}
/** «Counted yesterday, it matched» — or by how much it did not. */
function CountSay({ c }: { c: { d: string; diff: number } }) {
  const { head, lang, t } = useMoney();
  return (
    <>
      {fill(t.countedOn, { day: dayWord(c.d, lang, head.today) })}, {c.diff ? <span className="late">{countWord(c, lang).toLowerCase()}</span> : t.itMatched}
    </>
  );
}
/** Where a month begins in the history: its name, opening what it was. */
function MonthHead({ m }: { m: string }) {
  const { head, lang } = useMoney();
  const nav = useNav<Route>();
  return (
    <button className="mon" onClick={() => nav.open({ p: 'month', m, s: 'out' })}>
      <span className="after">
        {monthName(m, lang, head.today)}
        <span className="chev">{Sign.chev}</span>
      </span>
    </button>
  );
}
/** «today», «yesterday», «17 December». */
const dayWord = (d: string, lang: 'en' | 'ru', today: string) => (daysBetween(d, today) < 2 ? dayHead(d, lang, today).toLowerCase() : dayText(d, lang, today));

function whenText(ms: number, lang: 'en' | 'ru', today: string, todayWord: string) {
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (k: string) => at.find((p) => p.type === k)?.value ?? '';
  const d = `${g('year')}-${g('month')}-${g('day')}`;
  return `${d === today ? todayWord : dayText(d, lang, today)} ${g('hour')}:${g('minute')}`;
}

/* ---------------- The cash, as a sum under a line ---------------- */

/** From one figure to another: every line opens what it is, and together they give the last one — a pencil can check it. */
function CashLines({ c, from, to, title, first }: { c: CashSum; from: ReactNode; to: ReactNode; title: string; first?: () => void }) {
  const { t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const name = (r: CashSum['rows'][number]) => (r.key === 'diff' ? (r.f < 0 ? t.row.short : t.row.over) : t.row[r.key]);
  return (
    <div className="group sum">
      <Line k={from} v={<Sum f={c.from} />} open={first} />
      {c.rows.map((r) => (
        <Line
          key={r.key}
          k={name(r)}
          sub={r.key === 'diff' ? r.ops.flatMap((o) => (o.count!.why ? [calm(o.count!.why)] : [])).join(', ') || undefined : undefined}
          v={<Sum f={Math.abs(r.f)} sign={r.f < 0 ? '−' : '+'} tone={r.key === 'diff' ? 'late' : undefined} />}
          open={r.ops.length === 1 ? () => nav.open({ p: 'op', k: r.ops[0].k }) : open(title, r.pick, name(r))}
        />
      ))}
      <Line kind="whole" k={to} v={<Sum f={c.to} />} />
    </div>
  );
}

export function Cash() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const c = useMemo(() => cashNow(all, head), [all, head]);
  const box = useMemo(() => all.filter((o) => o.after !== undefined), [all]);
  return (
    <>
      <Bar title={t.cash} />
      <Scroll>
        <Hero cap={t.nowIn} f={c.to} say={!c.rows.length && head.cash.count ? <CountSay c={head.cash.count} /> : undefined} />
        {/* (nothing since it was counted: there is no sum to make) */}
        {(c.rows.length > 0 || !c.count) && (
          <CashLines c={c} title={t.cash} from={c.count ? fill(t.countedOn, { day: dayWord(c.count.d, lang, head.today) }) : t.start} first={c.count && (() => nav.open({ p: 'op', k: c.count!.k }))} to={t.nowIn} />
        )}
        <div className="gap" />
        <Days ops={box} after link />
      </Scroll>
    </>
  );
}

/* ---------------- One day ---------------- */

/** The sums of a mixed list, each with its operations behind it — and how it was paid, where that was several ways. */
function Sums({ ops, p, title }: { ops: readonly FeedOp[]; p: Picked; title: string }) {
  const { t, lang } = useMoney();
  const open = useOpen();
  const rows = SIDES.map((side) => ({ side, list: ops.filter((o) => sideOf(o) === side) })).filter((s) => s.list.length);
  return (
    <div className="group">
      {rows.map(({ side, list }) => (
        <Line key={side} k={t[SIDE_NAME[side]]} sub={(side === 'in' || side === 'out') && !p.way ? splitText(list, lang) : undefined} v={<SideSum f={total(list)} side={side} />} open={rows.length > 1 || list.length < ops.length ? open(title, { ...p, side }, t[SIDE_NAME[side]]) : undefined} />
      ))}
    </div>
  );
}

export function DayPage({ d }: { d: string }) {
  const { head, all, lang, t } = useMoney();
  const ops = useMemo(() => pick(all, { d }), [all, d]);
  const c = useMemo(() => cashOf(all, d), [all, d]);
  const name = dayHead(d, lang, head.today);
  const title = daysBetween(d, head.today) < 2 ? `${name}, ${dayText(d, lang, head.today)}` : name;
  return (
    <>
      <Bar title={title} />
      <Scroll>
        <Sums ops={ops} p={{ d }} title={title} />
        {c && c.rows.length > 0 && (
          <>
            <h3>{t.cash}</h3>
            <CashLines c={c} title={title} from={t.morning} to={d === head.today ? t.nowIn : t.evening} />
          </>
        )}
        <h3>{nOps(ops.length, t, lang)}</h3>
        <div className="group">
          {ops.map((o) => (
            <OpRow key={o.k} o={o} />
          ))}
        </div>
      </Scroll>
    </>
  );
}

/* ---------------- A sum and what it is made of ---------------- */

export function Slice({ title, cap, pick: p }: { title: string; cap?: string; pick: Picked }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const [by, setBy] = useState<'day' | 'name'>('day');
  const ops = useMemo(() => pick(all, p, head.cats), [all, p, head]);
  const sides = useMemo(() => new Set(ops.map(sideOf)), [ops]);
  const side = sides.size === 1 ? [...sides][0] : undefined;
  const one = side !== undefined && side !== 'rest';
  const when = p.d ? dayText(p.d, lang, head.today) : p.m ? monthName(p.m, lang, head.today) : '';
  const say = [when !== title && when, nOps(ops.length, t, lang)].filter(Boolean).join(' · ');
  // Between the cash and the bank, corrected, a count that did not match: what it did to the cash.
  const moved = ops.reduce((n, o) => n + effect(o), 0);
  // Who got the money of it — where there are several of them.
  const people = useMemo(() => (one && !p.who && p.name === undefined ? sellers(ops, t) : []), [one, p, ops, t]);
  return (
    <>
      <Bar title={title} />
      <Scroll>
        {one ? <Hero cap={cap ?? t[SIDE_NAME[side as Exclude<Side, 'rest'>]]} f={total(ops)} sign={signOf(side)} tone={toneOf(side)} say={say} /> : sides.has('rest') && sides.size === 1 ? <Hero cap={cap} f={Math.abs(moved)} sign={moved < 0 ? '−' : '+'} say={say} /> : <><Sums ops={ops} p={p} title={title} /><p className="count">{say}</p></>}
        {people.length > 1 && <Seg value={by} list={[{ v: 'day', name: t.byDay }, { v: 'name', name: t.byName }]} onPick={setBy} />}
        {by === 'name' && people.length > 1 ? (
          <Parts list={people} whole={total(ops)} open={(x) => (x.ops.length === 1 ? () => nav.open({ p: 'op', k: x.ops[0].k }) : open(x.key ? x.name : title, { ...p, name: x.key }, x.key ? cap : x.name))} />
        ) : (
          <Days ops={ops} after={!!p.box} />
        )}
      </Scroll>
    </>
  );
}
/** By whose name each stands; those with no name — last, together. */
function sellers(ops: readonly FeedOp[], t: Text): Part[] {
  const by = new Map<string, Part>();
  for (const o of ops) {
    const key = o.who ?? '';
    const x = by.get(key) ?? { key, name: key || t.noSeller, f: 0, ops: [] };
    x.f += o.f;
    x.ops.push(o);
    by.set(key, x);
  }
  return [...by.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || b.f - a.f);
}

/* ---------------- A month ---------------- */

type MonthTab = 'out' | 'in' | 'days' | 'you';
export function MonthPage({ m: m0, s: s0 }: { m?: string; s: MonthTab }) {
  const { head, lang, t } = useMoney();
  const root = useRoot();
  const [m, setM] = useState<string | undefined>(m0 ?? head.months[0]?.m);
  const [s, setS] = useState(s0);
  const [choosing, setChoosing] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const name = m ? monthName(m, lang, head.today) : t.allTime;
  const i = head.months.findIndex((x) => x.m === m);
  const go = (next?: string) => {
    setM(next);
    page.current?.querySelector('.scroll')?.scrollTo(0, 0);
  };
  return (
    <div className="fillpage" ref={page}>
      <header className="bar">
        {root ? (
          <button className="ic" aria-label={head.months[i + 1] ? monthName(head.months[i + 1].m, lang, head.today) : undefined} disabled={i < 0 || !head.months[i + 1]} onClick={() => go(head.months[i + 1].m)} data-month-before>
            {Sign.left}
          </button>
        ) : (
          <BackButton />
        )}
        <div className="mid">
          <button onClick={() => setChoosing(true)} data-months>
            {name} {Sign.down}
          </button>
        </div>
        <span className="grow" />
        {root && (
          <button className="ic" aria-label={i > 0 ? monthName(head.months[i - 1].m, lang, head.today) : undefined} disabled={i < 1} onClick={() => go(head.months[i - 1].m)} data-month-next>
            {Sign.right}
          </button>
        )}
      </header>
      <Scroll>
        <Seg value={s} list={[{ v: 'out', name: t.out }, { v: 'in', name: t.in }, { v: 'days', name: m ? t.days : t.months }, { v: 'you', name: t.you }]} onPick={setS} />
        {s === 'out' ? <MonthOut m={m} name={name} /> : s === 'in' ? <MonthIn m={m} name={name} /> : s === 'days' ? <MonthDays m={m} name={name} onMonth={go} /> : <MonthYou m={m} name={name} />}
      </Scroll>
      {choosing && <Choose title={t.month} list={[...head.months.map((x) => ({ v: x.m, name: monthName(x.m, lang, head.today), on: x.m === m })), { v: '', name: t.allTime, on: !m }]} onPick={(v) => go(v || undefined)} onClose={() => setChoosing(false)} />}
    </div>
  );
}
function BackButton() {
  const nav = useNav<Route>();
  const { t } = useMoney();
  return (
    <button className="ic" aria-label={t.back} onClick={() => nav.back()} data-back>
      {Sign.back}
    </button>
  );
}

/** Each part of a whole — the stroke under it is how much of the whole it is —, and the whole under a line. */
function Parts({ list, whole, open }: { list: Part[]; whole: number; open: (p: Part) => (() => void) | undefined }) {
  const { t } = useMoney();
  return (
    <div className="group share">
      {list.map((p) => (
        <Line key={p.key} k={p.name} v={<Sum f={p.f} />} share={whole ? p.f / whole : 0} open={open(p)} />
      ))}
      {list.length > 1 && <Line kind="whole" k={t.inAll} v={<Sum f={whole} />} />}
    </div>
  );
}

function MonthOut({ m, name }: { m?: string; name: string }) {
  const { head, all, lang, t } = useMoney();
  const open = useOpen();
  const ops = useMemo(() => pick(all, { m, side: 'out' }), [all, m]);
  const credit = useMemo(() => pick(all, { m, side: 'credit' }), [all, m]);
  const mine = useMemo(() => pick(all, { m, side: 'toYou' }), [all, m]);
  const whole = total(ops);
  return (
    <>
      <Hero cap={t.out} f={whole} sign={signOf('out')} open={ops.length ? open(name, { m, side: 'out' }, t.out) : undefined} />
      {ops.length > 0 && (
        <>
          <h3>{t.whatFor}</h3>
          <Parts list={byPurpose(ops, head.cats, lang)} whole={whole} open={(p) => open(name, { m, side: 'out', cat: p.key }, p.name)} />
          <h3>{t.howPaid}</h3>
          <Parts list={byWay(ops, lang)} whole={whole} open={(p) => open(name, { m, side: 'out', way: p.key as Way }, p.name)} />
        </>
      )}
      {(credit.length > 0 || mine.length > 0) && (
        <>
          <h3>{t.notIn}</h3>
          <div className="group">
            {mine.length > 0 && <Line k={t.toYou} sub={t.toYouWhy} v={<Sum f={total(mine)} tone="quiet" />} open={open(name, { m, side: 'toYou' }, t.toYou)} />}
            {credit.length > 0 && <Line k={t.credit} sub={t.creditWhy} v={<Sum f={total(credit)} tone="quiet" />} open={open(name, { m, side: 'credit' }, t.credit)} />}
          </div>
        </>
      )}
    </>
  );
}
function MonthIn({ m, name }: { m?: string; name: string }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const ops = useMemo(() => pick(all, { m, side: 'in' }), [all, m]);
  const mine = useMemo(() => pick(all, { m, side: 'fromYou' }), [all, m]);
  const who = useMemo(() => byWho(ops, head.cats, lang), [ops, head, lang]);
  const whole = total(ops);
  return (
    <>
      <Hero cap={t.in} f={whole} sign={signOf('in')} tone="in" open={ops.length ? open(name, { m, side: 'in' }, t.in) : undefined} />
      {ops.length > 0 && (
        <>
          <h3>{t.howPaid}</h3>
          <Parts list={byWay(ops, lang)} whole={whole} open={(p) => open(name, { m, side: 'in', way: p.key as Way }, p.name)} />
          <h3>{t.whoPaid}</h3>
          <Parts list={who} whole={whole} open={(p) => (p.ops.length === 1 ? () => nav.open({ p: 'op', k: p.ops[0].k }) : open(p.key.startsWith('~') ? name : p.name, { m, side: 'in', name: p.key }, p.key.startsWith('~') ? p.name : t.in))} />
        </>
      )}
      {mine.length > 0 && (
        <>
          <h3>{t.notIn}</h3>
          <div className="group">
            <Line k={t.fromYou} sub={t.fromYouWhy} v={<Sum f={total(mine)} tone="quiet" />} open={open(name, { m, side: 'fromYou' }, t.fromYou)} />
          </div>
        </>
      )}
    </>
  );
}
/** The month day by day — all months, month by month —, and how its cash came about. */
function MonthDays({ m, name, onMonth }: { m?: string; name: string; onMonth: (m: string) => void }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const c = useMemo(() => (m ? cashOf(all, m) : undefined), [all, m]);
  const rows = useMemo(() => {
    if (!m) return head.months.map((x) => ({ key: x.m, name: monthName(x.m, lang, head.today), sub: '', ops: pick(all, { m: x.m }), week: false }));
    const days = daysOf(pick(all, { m }));
    return days.map((d, i) => ({ key: d.d, name: String(Number(d.d.slice(8))), sub: weekday(d.d, lang), ops: d.ops, week: i > 0 && monday(days[i - 1].d) !== monday(d.d) }));
  }, [all, head, lang, m]);
  return (
    <>
      <div className="tab" role="table">
        <div className="tr th" role="row">
          <span />
          <span>{t.in}</span>
          <span>{t.out}</span>
        </div>
        {rows.map((r) => {
          const i = total(r.ops.filter((o) => sideOf(o) === 'in'));
          const o = total(r.ops.filter((x) => sideOf(x) === 'out'));
          return (
            <button key={r.key} className="tr" role="row" data-week={r.week || undefined} onClick={() => (m ? nav.open({ p: 'day', d: r.key }) : onMonth(r.key))}>
              <span>
                <b>{r.name}</b> {r.sub}
              </span>
              <span>{i > 0 && <Sum f={i} sign="+" tone="in" />}</span>
              <span>{o > 0 && <Sum f={o} sign="−" />}</span>
            </button>
          );
        })}
      </div>
      {m && c && c.rows.length > 0 && (
        <>
          <h3>{t.cash}</h3>
          <CashLines c={c} title={name} from={fill(t.monthFrom, { day: dayText(rows.length ? firstDay(all, m) : `${m}-01`, lang, head.today) })} to={m === head.today.slice(0, 7) ? t.nowIn : t.monthTo} />
        </>
      )}
    </>
  );
}
/** The month's first day — the history's first, when it begins within the month. */
const firstDay = (all: readonly FeedOp[], m: string) => {
  const first = all[all.length - 1]?.d;
  return first?.startsWith(m) ? first : `${m}-01`;
};
const monday = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  return new Date(x.getTime() - ((x.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
};
const weekday = (d: string, lang: 'en' | 'ru') => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

/** Between him and the garage: his own cash, given and handed back — and what went past the garage's cash, counted already. */
function MonthYou({ m, name }: { m?: string; name: string }) {
  const { all, t } = useMoney();
  const open = useOpen();
  const part = (cap: string, say: string, rows: { k: string; p: Picked; side?: Side }[]) => {
    const list = rows.map((r) => ({ ...r, f: total(pick(all, { m, ...r.p })) })).filter((r) => r.f);
    if (!list.length) return null;
    return (
      <>
        <h3>{cap}</h3>
        <div className="group">
          {list.map((r) => (
            <Line key={r.k} k={r.k} v={<SideSum f={r.f} side={r.side} />} open={open(name, { m, ...r.p }, r.k)} />
          ))}
        </div>
        <p className="count">{say}</p>
      </>
    );
  };
  const cash = part(t.youAndCash, t.notCounted, [
    { k: t.fromYou, p: { side: 'fromYou' }, side: 'fromYou' },
    { k: t.toYou, p: { side: 'toYou' }, side: 'toYou' },
  ]);
  const past = part(t.pastCash, t.pastCashSay, [
    { k: t.paidToYou, p: { side: 'in', way: 'you' }, side: 'in' },
    { k: t.paidByYou, p: { side: 'out', way: 'you' }, side: 'out' },
  ]);
  return cash || past ? (
    <>
      {cash}
      {past}
    </>
  ) : (
    <div className="none">
      <b>{t.nothing}</b>
    </div>
  );
}

/* ---------------- One operation ---------------- */

export function OpPage({ k }: { k: string }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const o = useMemo(() => all.find((x) => x.k === k), [all, k]);
  const others = useMemo(() => (o?.split ? all.filter((x) => x.split === o.split && x.k !== o.k) : []), [all, o]);
  const online = useLive((s) => s.online);
  const lost = useLive((s) => s.lostAt !== undefined);
  // (opened from a notification before the money came: a moment of nothing, not «it is not here»)
  if (!o)
    return (
      <>
        <Bar />
        {(online || lost) && (
          <div className="none">
            <b>{online ? t.notHere : t.cannotReach}</b>
            {online ? t.notHereWhy : t.cannotReachSay}
          </div>
        )}
      </>
    );
  const w = wordsOf(lang);
  const when = [dayHead(o.d, lang, head.today), o.t].filter(Boolean).join(', ');
  const title = titleOf(o, head.cats, lang);
  const side = sideOf(o);
  const kind = kindWord(o, lang);
  const bar = side === 'in' ? w.in : side === 'out' ? w.out : kind;
  if (o.count)
    return (
      <>
        <Bar title={bar} />
        <Scroll>
          <Hero cap={when} f={o.count.actual} say={o.count.diff ? undefined : countWord(o.count, lang)} />
          {o.count.diff !== 0 && (
            <div className="group rule">
              <Fact k={t.shouldBe} v={<Sum f={o.count.actual - o.count.diff} />} />
              <Fact k={t.counted} v={<Sum f={o.count.actual} />} />
              <Fact k={t.difference} v={<span className="late">{countWord(o.count, lang)}</span>} />
              {o.count.why && <Fact k={t.why} v={calm(o.count.why)} />}
            </div>
          )}
        </Scroll>
      </>
    );
  const m = o.d.slice(0, 7);
  const cat = o.cat !== undefined && side === 'out' ? purposeOf(o) : undefined;
  const say =
    side === 'toYou'
      ? t.sayToYou
      : side === 'fromYou'
        ? t.sayFromYou
        : o.kind === 'move'
          ? t.sayMove
          : side === 'credit'
            ? o.left === 0
              ? t.sayCreditPaid
              : (o.left ?? o.f) < o.f
                ? fill(t.sayCreditPart, { paid: sum(o.f - o.left!), sum: sum(o.f) })
                : t.sayCredit
            : o.way === 'you'
              ? o.dir === 'in'
                ? t.sayYouGot
                : t.sayYouPaid
              : undefined;
  const named = kind !== title && (o.kind === 'salary' || o.kind === 'debt_paid' || o.kind === 'refund' || o.pre || o.paid) ? kind : undefined;
  const fixed = o.was && `${fill(t.corrected, { when: whenText(Date.parse(o.was.at), lang, head.today, t.today) })}, ${fill(t.was, { what: wasText({ was: o.was, dir: o.dir }, lang, head.today) })}`;
  const car = carKey(o);
  const things = bought(o);
  // The paper's number alone is said as one.
  const number = o.note && isNumber(o.note) ? o.note.replace(/^#/, '') : undefined;
  const note = o.note && !number && calm(o.note) !== title ? calm(o.note) : undefined;
  const whoIs = side === 'credit' ? t.boughtFrom : o.dir === 'in' ? t.from : t.paidTo;
  return (
    <>
      <Bar title={bar} />
      <Scroll>
        <Hero
          cap={when}
          f={o.f}
          sign={signOf(side)}
          tone={toneOf(side)}
          name={title === bar ? undefined : title}
          say={[named, say, fixed].filter(Boolean).join('\n') || undefined}
          side={
            o.pics && (
              <button className="paper" aria-label={t.receipt} onClick={() => nav.open({ p: 'photo', ids: o.pics!, at: 0, title }, { rise: true })} data-paper>
                <Photo id={o.pics[0]} />
                <small>{o.pics.length > 1 ? count(t.papers, o.pics.length, lang) : t.receipt}</small>
              </button>
            )
          }
        />
        <div className="group rule">
          {side !== 'credit' && <Fact k={t.how} v={o.way === 'you' ? wayWord(o, lang) : w.way[o.way]} />}
          {o.who && o.who !== title && <Fact k={whoIs} v={o.who} open={open(o.who, { who: o.who })} />}
          {o.owe && <Fact k={t.owedTo} v={o.owe} open={open(o.owe, { who: o.owe })} />}
          {car ? (
            <Fact k={t.car} v={<Car j={o.job!} />} sub={o.job!.n ? fill(t.job, { n: o.job!.n }) : undefined} open={open(o.job!.car ?? car, { car })} />
          ) : o.job?.n ? (
            <Fact k={t.car} v={fill(t.job, { n: o.job.n })} />
          ) : null}
          {o.job?.who && o.job.who !== o.who && o.job.who !== title && <Fact k={t.customer} v={o.job.who} open={open(o.job.who, { who: o.job.who })} />}
          {o.inv && <Fact k={t.invoice} v={<Sum f={o.inv.total} />} sub={o.inv.due ? fill(t.toPay, { sum: sum(o.inv.due) }) : t.paidFull} />}
          {cat !== undefined && cat !== 'debt_paid' && cat !== 'refund' && <Fact k={t.what} v={purposeName(cat, head.cats, lang)} open={open(monthName(m, lang, head.today), { m, side: 'out', cat }, purposeName(cat, head.cats, lang))} />}
          {side === 'credit' && !!o.left && <Fact k={t.leftToPay} v={<Sum f={o.left} />} />}
          {o.after !== undefined && <Fact k={t.cashAfter} v={<Sum f={o.after} />} open={() => nav.open({ p: 'day', d: o.d })} />}
          {number && <Fact k={o.dir === 'in' ? t.reference : t.number} v={number} />}
          {note && <p className="words">{note}</p>}
        </div>
        {others.length > 0 && (
          <>
            <h3>{t.parts}</h3>
            <div className="group sum">
              <Line k={wayWord(o, lang)} v={<Sum f={o.f} />} />
              {others.map((x) => (
                <Line key={x.k} k={wayWord(x, lang)} v={<Sum f={x.f} />} open={() => nav.open({ p: 'op', k: x.k })} />
              ))}
              <Line kind="whole" k={t.inAll} v={<Sum f={o.f + total(others)} />} />
            </div>
          </>
        )}
        {o.paid && (
          <>
            <h3>{t.whatPaid}</h3>
            <div className="group">
              {o.paid.jobs.map((j) => (
                <Line key={j.n} k={jobText({ job: j })} v={<Sum f={j.f} />} />
              ))}
              {o.paid.old && <Line k={t.oldInvoices} v={<Sum f={o.paid.old} />} />}
            </div>
          </>
        )}
        {things.length > 1 && (
          <>
            <h3>{t.bought}</h3>
            <div className="group">
              {things.map((x, i) => (
                <Line key={i} k={x.name} v={x.qty !== 1 ? `× ${x.qty}` : ''} />
              ))}
            </div>
          </>
        )}
        {o.sign && (
          <>
            <h3>{t.signature}</h3>
            <div className="sign">
              <Photo id={o.sign} size="blob" />
            </div>
          </>
        )}
      </Scroll>
    </>
  );
}

/* ---------------- Who owes whom ---------------- */

export function Debts() {
  const { head, lang, t } = useMoney();
  const nav = useNav<Route>();
  const { toUs, weOwe } = head.debts;
  return (
    <>
      <Bar title={t.debts} />
      <Scroll>
        {toUs.f > 0 ? <Hero cap={t.toUs} f={toUs.f} /> : <p className="count">{t.noDebtsUs}</p>}
        <div className="group rule">
          {toUs.list.map((d) => (
            <Line key={d.id} k={d.who || t.noName} sub={<DebtSay d={d} />} late={!!d.late} v={<Sum f={d.f} />} open={() => nav.open({ p: 'owes', id: d.id })} />
          ))}
        </div>
        <div className="gap" />
        {weOwe.f > 0 ? <Hero cap={t.weOwe} f={weOwe.f} /> : <p className="count">{t.noDebtsWe}</p>}
        <div className="group rule">
          {weOwe.list.map((c) => (
            <Line key={c.id} k={c.who ?? t.noName} sub={count(t.purchases, c.items.length, lang)} v={<Sum f={c.f} />} open={() => nav.open({ p: 'owed', id: c.id })} />
          ))}
        </div>
      </Scroll>
    </>
  );
}
function DebtSay({ d }: { d: FeedDebtor }) {
  const { head, lang, t } = useMoney();
  const late = d.rows.filter((r) => r.due && r.due < head.today);
  if (late.length) return <>{late.length < d.rows.length ? fill(t.lateSum, { sum: sum(total(late)) }) : fill(t.lateAll, { n: count(t.dayCount, d.late ?? 0, lang) })}</>;
  const next = d.rows.map((r) => r.due).filter((x): x is string => !!x).sort()[0];
  return <>{next ? fill(t.due, { day: dayText(next, lang, head.today) }) : d.rows.length ? dayText(d.rows.flatMap((r) => r.jobs.map((j) => j.d)).sort()[0], lang, head.today) : ''}</>;
}

export function Owes({ id }: { id: string }) {
  const { head, all, lang, t } = useMoney();
  const open = useOpen();
  const d = head.debts.toUs.list.find((x) => x.id === id);
  if (!d) return <Bar title={t.debts} />;
  const name = d.who || t.noName;
  type Job = FeedDebtor['rows'][number]['jobs'][number];
  const car = (j: Job) => (j.car || j.plate ? <Car j={j} /> : j.n ? fill(t.job, { n: j.n }) : t.oldInvoices);
  const job = (j: Job) => [j.n && (j.car || j.plate) && fill(t.job, { n: j.n }), dayText(j.d, lang, head.today)].filter(Boolean).join(' · ');
  const paid = d.who ? pick(all, { who: d.who }) : [];
  return (
    <>
      <Bar title={name} />
      <Scroll>
        <Hero cap={t.owes} f={d.f} />
        {d.rows.map((r, i) => {
          const late = r.due && r.due < head.today;
          const term = r.due ? (late ? fill(t.late, { day: dayText(r.due, lang, head.today), n: count(t.dayCount, daysBetween(r.due, head.today), lang) }) : fill(t.due, { day: dayText(r.due, lang, head.today) })) : undefined;
          return r.m ? (
            <div className="group rule apart" key={i}>
              <Line k={<b>{monthName(r.m, lang, head.today)}</b>} sub={term} late={!!late} v={<Sum f={r.f} />} />
              {r.jobs.map((j, n) => (
                <Line key={n} k={car(j)} sub={job(j)} v={<Sum f={j.f} tone="quiet" />} />
              ))}
            </div>
          ) : (
            <div className={i ? 'group' : 'group rule'} key={i}>
              {r.jobs.map((j, n) => (
                <Line key={n} k={car(j)} sub={<>{job(j)}{term && <span className={late ? 'late' : undefined}>{`\n${term}`}</span>}</>} v={<Sum f={j.f} />} />
              ))}
            </div>
          );
        })}
        {paid.length > 0 && (
          <div className="group rule apart">
            <Line k={t.everything} open={open(name, { who: d.who })} />
          </div>
        )}
      </Scroll>
    </>
  );
}

export function Owed({ id }: { id: string }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const c = head.debts.weOwe.list.find((x) => x.id === id);
  if (!c) return <Bar title={t.debts} />;
  return (
    <>
      <Bar title={c.who ?? t.noName} />
      <Scroll>
        <Hero cap={t.weOweOne} f={c.f} />
        <div className="group rule sum">
          {c.items.map((i) => {
            const o = all.find((x) => x.k === i.k);
            const title = o ? titleOf(o, head.cats, lang) : i.what ? calm(i.what) : t.credit;
            const under = [i.shop && `${t.boughtFrom}: ${i.shop}`, o && carName(o.job), dayText(i.d, lang, head.today), i.left < i.f && fill(t.sayCreditPart, { paid: sum(i.f - i.left), sum: sum(i.f) }).replace(/\.$/, '')].filter(Boolean).join('\n');
            return <Line key={i.k} k={title} sub={under} v={<Sum f={i.left} />} open={o ? () => nav.open({ p: 'op', k: i.k }) : undefined} />;
          })}
          {c.items.length > 1 && <Line kind="whole" k={t.inAll} v={<Sum f={c.f} />} />}
        </div>
        {c.who && pick(all, { who: c.who }).length > 0 && (
          <div className="group rule apart">
            <Line k={t.everything} open={open(c.who, { who: c.who })} />
          </div>
        )}
      </Scroll>
    </>
  );
}

/* ---------------- Search: the whole history ---------------- */

type Chip = 'side' | 'way' | 'cat' | 'who' | 'when';
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export function Find() {
  const { head, all, lang, t } = useMoney();
  const onTop = useOnTop();
  const [q, setQ] = useState('');
  const [f, setF] = useState<{ side?: Side; way?: Way; cat?: string; who?: string; when?: string }>({});
  const [chip, setChip] = useState<Chip>();
  const input = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const query = useDeferredValue(q);
  const picked = useMemo<Picked>(() => {
    const { when, ...rest } = f;
    const p: Picked = { ...rest, ...(query.trim() ? { q: query } : {}) };
    if (when === 'today') p.d = head.today;
    else if (when === 'yesterday') p.d = plus(head.today, -1);
    else if (when === 'week') p.from = plus(head.today, -6);
    else if (when) p.m = when;
    return p;
  }, [f, query, head.today]);
  const ops = useMemo(() => pick(all, picked, head.cats), [all, picked, head]);
  const on = Object.keys(picked).length > 0;
  useEffect(() => void page.current?.querySelector('.scroll')?.scrollTo(0, 0), [picked]);
  // Away from here: the keyboard goes.
  useEffect(() => void (!onTop && input.current?.blur()), [onTop]);
  const w = wordsOf(lang);
  const wayName = (x: Way) => (x === 'you' ? t.you : w.way[x]);
  const whens = [
    { v: 'today', name: w.today },
    { v: 'yesterday', name: w.yesterday },
    { v: 'week', name: t.week },
    ...head.months.map((x) => ({ v: x.m, name: monthName(x.m, lang, head.today) })),
  ];
  const chips: { id: Chip; name: string; value?: string }[] = [
    { id: 'when', name: t.when, value: f.when && whens.find((x) => x.v === f.when)?.name },
    { id: 'side', name: t.inOrOut, value: f.side && f.side !== 'rest' ? t[SIDE_NAME[f.side]] : undefined },
    { id: 'way', name: t.how, value: f.way && wayName(f.way) },
    { id: 'cat', name: t.what, value: f.cat !== undefined ? purposeName(f.cat, head.cats, lang) : undefined },
    { id: 'who', name: t.who, value: f.who },
  ];
  // What is chosen stands first.
  const shown = [...chips.filter((c) => c.value), ...chips.filter((c) => !c.value)];
  const list = (id: Chip): Choice[] => {
    const any = { v: '', name: t.any, on: f[id] === undefined };
    const of = (l: { v: string; name: string }[]) => [any, ...l.map((x) => ({ ...x, on: x.v === f[id] }))];
    if (id === 'when') return of(whens);
    if (id === 'side') return of(SIDES.map((s) => ({ v: s, name: t[SIDE_NAME[s]] })));
    if (id === 'way') return of((['cash', 'card', 'transfer', 'cheque', 'you', 'credit'] as Way[]).filter((x) => all.some((o) => o.way === x)).map((x) => ({ v: x, name: wayName(x) })));
    if (id === 'cat') return of(byPurpose(all.filter((o) => ['out', 'credit'].includes(sideOf(o))), head.cats, lang).map((p) => ({ v: p.key, name: p.name })));
    return of(names(all).map((n) => ({ v: n, name: n })));
  };
  const clear = () => {
    setQ('');
    setF({});
  };
  return (
    <div className="fillpage" ref={page}>
      <header className="bar find">
        <label className="field">
          {Sign.find}
          <input ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={t.find} aria-label={t.search} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          {q && (
            <button aria-label={t.clear} onClick={(e) => (e.preventDefault(), setQ(''), input.current?.focus())}>
              {Sign.clear}
            </button>
          )}
        </label>
      </header>
      <div className="chips">
        {on && (
          <button className="chip x" aria-label={t.clear} onClick={clear} data-clear>
            <span>{Sign.close}</span>
          </button>
        )}
        {shown.map((c) => (
          <button key={c.id} className="chip" data-on={c.value !== undefined || undefined} onClick={() => (input.current?.blur(), setChip(c.id))} data-chip={c.id}>
            <span>
              {c.value ?? c.name} {Sign.down}
            </span>
          </button>
        ))}
      </div>
      <Scroll>
        {!ops.length ? (
          <div className="none">
            <b>{t.none}</b>
            <button className="quiet" onClick={clear}>
              {t.showAll}
            </button>
          </div>
        ) : (
          <>
            {on && <Sums ops={ops} p={picked} title={query.trim() || (shown[0].value ?? t.search)} />}
            <p className="count">{nOps(ops.length, t, lang)}</p>
            <Days ops={ops} />
          </>
        )}
      </Scroll>
      {chip && <Choose title={chips.find((c) => c.id === chip)!.name} list={list(chip)} onPick={(v) => setF((x) => { const next = { ...x, [chip]: v || undefined }; if (!v) delete next[chip]; return next; })} onClose={() => setChip(undefined)} />}
    </div>
  );
}

/* ---------------- Notifications, the language ---------------- */

export function Settings() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const me = useLive((s) => s.me);
  const [state, setState] = useState<PushState>(pushState);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  useEffect(() => setState(pushState()), [me]);
  const on = async () => {
    // (the permission is asked in the tap itself: nothing before it)
    const said = turnOn();
    setBusy(true);
    setBad(false);
    setBad((await said) === 'failed');
    setState(pushState());
    setBusy(false);
  };
  const mode = me?.mode ?? 'all';
  const put = (m: 'all' | 'day' | 'off') => setMode(m).then(() => setBad(false), () => setBad(true));
  const modes = [
    { v: 'all', k: t.modeAll, sub: t.modeAllSay },
    { v: 'day', k: t.modeDay, sub: t.modeDaySay },
    { v: 'off', k: t.modeOff, sub: t.modeOffSay },
  ] as const;
  // What it looks like — of his own last operation.
  const last = all.find((o) => sideOf(o) === 'in' || sideOf(o) === 'out');
  const said = last && asTold(last, head.cats, lang, last.d);
  return (
    <>
      <Bar title={t.settings} />
      <Scroll>
        <h3>{t.notifications}</h3>
        {state === 'on' ? (
          <div className="group" role="radiogroup" aria-label={t.notifications}>
            {modes.map((x) => (
              <button key={x.v} className="line" role="radio" aria-checked={mode === x.v} onClick={() => void put(x.v)} data-mode={x.v}>
                <span className="k">
                  {x.k}
                  <small>{x.sub}</small>
                </span>
                {mode === x.v && <span className="v">{Sign.check}</span>}
              </button>
            ))}
          </div>
        ) : (
          <div className="ask">
            <p>{state === 'can' ? t.askShort : state === 'install' ? t.onlyApp : state === 'denied' ? (isAndroid() ? t.deniedAndroid : t.denied) : t.noPush}</p>
            {last && (state === 'can' || state === 'install') && (
              <div className="push" aria-hidden>
                <span className="appicon">{Sign.app}</span>
                <span className="c">
                  <b>
                    {said!.title}
                    <em>{last.t}</em>
                  </b>
                  <p>{said!.body}</p>
                </span>
              </div>
            )}
            {state === 'can' && (
              <button className="main" onClick={() => void on()} disabled={busy} data-turn-on>
                {t.turnOn}
              </button>
            )}
            {state === 'install' && (
              <button className="main" onClick={() => nav.open({ p: 'begin' }, { rise: true })}>
                {t.putOn}
              </button>
            )}
          </div>
        )}
        {bad && <p className="note late">{t.failed}</p>}
        <h3>{t.language}</h3>
        <div className="group" role="radiogroup" aria-label={t.language}>
          {(['en', 'ru'] as const).map((l) => (
            <button key={l} className="line" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} data-lang={l}>
              <span className="k">{l === 'en' ? 'English' : 'Русский'}</span>
              {lang === l && <span className="v">{Sign.check}</span>}
            </button>
          ))}
        </div>
        {!installed() && state !== 'install' && (isIos() || isAndroid()) && (
          <div className="group rule apart">
            <Line k={t.putOn} open={() => nav.open({ p: 'begin' }, { rise: true })} />
          </div>
        )}
        <p className="note">{t.only}</p>
      </Scroll>
    </>
  );
}
