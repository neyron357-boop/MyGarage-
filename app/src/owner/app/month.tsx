import { useEffect, useMemo, useRef, useState } from 'react';
import { byPurpose, byWay, byWho, cashOf, daysOf, pick, sideOf, total, type Part, type Picked } from '../sums';
import { lookOfPurpose } from '../looks';
import type { FeedOp, Way } from '../types';
import { dayHead, dayText, fill, titleOf } from '../words';
import { Bars, barsLabel, daySums, monthSums, PartTile, Split, type DaySum } from './charts';
import { CashLines } from './cash';
import { Avatar, Bar, Card, Cell, Choose, Head, monthIn, monthName, Nothing, PaperPic, Photo, Pic, Scroll, shortHead, Sign, Sum, Tile, useMoney, useOpen, wayPic, type PicName, type Route } from './parts';
import { useNav, useRoot } from './stack';
import { count } from './text';

/*
 * A month (v1.112): what came in and what went out — the one chosen is what everything under it is of —, its days, what the money was
 * for or who paid it, how it was paid. Each part opens its operations, the same figure over them.
 */

/** A list longer than this shows its first ones, and the rest together. */
const MANY = 8;

export function MonthPage({ m: m0, s: s0 = 'out' }: { m?: string; s?: 'out' | 'in' }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const root = useRoot();
  const [m, setM] = useState<string | undefined>(m0 ?? head.months[0]?.m);
  const [side, setSide] = useState(s0);
  const [choosing, setChoosing] = useState(false);
  const [day, setDay] = useState<string>();
  const page = useRef<HTMLDivElement>(null);
  const name = m ? monthName(m, lang, head.today) : t.allTime;
  const i = head.months.findIndex((x) => x.m === m);
  const go = (next?: string) => {
    setM(next);
    setDay(undefined);
    page.current?.querySelector('.scroll')?.scrollTo(0, 0);
  };
  const ops = useMemo(() => pick(all, { m }), [all, m]);
  const mine = useMemo(() => ops.filter((o) => sideOf(o) === side), [ops, side]);
  const [cameIn, wentOut] = useMemo(() => [total(ops.filter((o) => sideOf(o) === 'in')), total(ops.filter((o) => sideOf(o) === 'out'))], [ops]);
  const days = useMemo<DaySum[]>(() => (m ? daySums(ops, m) : monthSums(ops, head.months.map((x) => x.m))), [ops, m, head]);
  // The day its sums are said of: the one under the finger, else the last one something happened on.
  const shown = day ?? (m ? (ops[0]?.d ?? head.today) : head.months[0]?.m);
  const of = days.find((x) => x.d === shown);
  const sides = [
    { v: 'out' as const, name: t.out, f: wentOut, sign: '−' as const },
    { v: 'in' as const, name: t.in, f: cameIn, sign: '+' as const },
  ];
  return (
    <div className="fillpage" ref={page}>
      <header className="bar" data-root={root || undefined}>
        {!root && (
          <button className="ic" aria-label={t.back} onClick={() => nav.back()} data-back>
            <span>{Sign.back}</span>
          </button>
        )}
        <h1>
          <button onClick={() => setChoosing(true)} disabled={!head.months.length} data-months>
            {head.months.length ? name : t.month} {head.months.length > 0 && Sign.down}
          </button>
        </h1>
        {head.months.length > 1 && (
        <span className="end">
          <button className="ic" aria-label={head.months[i + 1] ? monthName(head.months[i + 1].m, lang, head.today) : t.month} disabled={i < 0 || !head.months[i + 1]} onClick={() => go(head.months[i + 1].m)} data-month-before>
            <span>{Sign.left}</span>
          </button>
          <button className="ic" aria-label={i > 0 ? monthName(head.months[i - 1].m, lang, head.today) : t.month} disabled={i < 1} onClick={() => go(head.months[i - 1].m)} data-month-next>
            <span>{Sign.right}</span>
          </button>
        </span>
        )}
      </header>
      {/* (a garage with nothing written down yet) */}
      {!head.months.length && <Nothing sign={<Pic n="cash" />}>{t.nothing}</Nothing>}
      {head.months.length > 0 && (
      <Scroll>
        <div className="two sides" role="tablist">
          {sides.map((x) => (
            <button key={x.v} role="tab" aria-selected={side === x.v} className="card owe" onClick={() => setSide(x.v)} data-side={x.v}>
              <span className="cap">
                {x.name}
                <Tile n={x.v} className="bare" />
              </span>
              <Sum f={x.f} sign={x.sign} tone={x.v === 'in' ? 'in' : undefined} />
            </button>
          ))}
        </div>
        {days.length > 0 && (
          <Card className="days">
            <button className="picked" onClick={() => shown && (m ? nav.open({ p: 'day', d: shown }) : go(shown))} data-picked-day={shown}>
              <span className="t">
                {shown && (m ? shortHead(shown, lang, head.today) : monthName(shown, lang, head.today))}
                <span className="chev">{Sign.chev}</span>
              </span>
              <span className="sums">
                <Sum f={of?.in ?? 0} sign="+" tone={of?.in ? 'in' : 'quiet'} />
                <Sum f={of?.out ?? 0} sign="−" tone={of?.out ? undefined : 'quiet'} />
              </span>
            </button>
            <Bars days={days} today={m ? head.today : head.today.slice(0, 7)} high={112} picked={day} onPick={setDay} label={barsLabel(days, lang, head.today, t)} />
          </Card>
        )}
        {side === 'out' ? <Out m={m} name={name} ops={mine} /> : <In m={m} name={name} ops={mine} />}
        <Ways m={m} name={name} ops={mine} side={side} />
        {side === 'out' && <Papers m={m} ops={ops} />}
        <Beside m={m} name={name} ops={ops} side={side} />
        {m && <CashOf m={m} name={name} />}
      </Scroll>
      )}
      {choosing && <Choose title={t.month} list={[...head.months.map((x) => ({ v: x.m, name: monthName(x.m, lang, head.today), on: x.m === m })), ...(head.months.length > 1 ? [{ v: '', name: t.allTime, on: !m }] : [])]} onPick={(v) => go(v || undefined)} onClose={() => setChoosing(false)} />}
    </div>
  );
}

/** What the money was for: the bar, and each part with its sign. */
function Out({ m, name, ops }: { m?: string; name: string; ops: FeedOp[] }) {
  const { head, lang, t } = useMoney();
  const open = useOpen();
  const [allOf, setAllOf] = useState(false);
  useEffect(() => setAllOf(false), [m]);
  const parts = useMemo(() => byPurpose(ops, head.cats, lang), [ops, head, lang]);
  if (!parts.length) return null;
  const cut = !allOf && parts.length > MANY ? MANY - 1 : parts.length;
  const rest = parts.slice(cut);
  const look = (p: Part) => lookOfPurpose(p.key, head.cats);
  return (
    <>
      <Head>{t.whatFor}</Head>
      <Card className="parts" data-parts="what">
        {parts.length > 1 && <Split list={[...parts.slice(0, cut).map((p) => ({ key: p.key, f: p.f, hue: look(p).hue })), ...(rest.length ? [{ key: '…', f: total(rest.flatMap((p) => p.ops)), hue: 'grey' as const }] : [])]} />}
        <div className="grid">
          {parts.slice(0, cut).map((p) => (
            <PartTile key={p.key} p={p} pic={<Tile look={look(p)} />} open={open(name, { m, side: 'out', cat: p.key }, p.name)} />
          ))}
          {rest.length > 0 && <PartTile p={{ key: '…', name: fill(t.more, { n: rest.length }), f: rest.reduce((s, p) => s + p.f, 0), ops: [] }} pic={<Tile n="tag" />} open={() => setAllOf(true)} />}
        </div>
      </Card>
    </>
  );
}

/** Who paid. */
function In({ m, name, ops }: { m?: string; name: string; ops: FeedOp[] }) {
  const { head, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const [allOf, setAllOf] = useState(false);
  useEffect(() => setAllOf(false), [m]);
  const who = useMemo(() => byWho(ops, head.cats, lang), [ops, head, lang]);
  if (!who.length) return null;
  const cut = !allOf && who.length > MANY + 1 ? MANY : who.length;
  return (
    <>
      <Head>{t.whoPaid}</Head>
      <Card className="rows" data-parts="who">
        {who.slice(0, cut).map((p) => {
          const no = p.key.startsWith('~');
          return (
            <Cell
              key={p.key}
              pic={no ? <Tile n="in" hue="green" /> : <Avatar name={p.name} />}
              k={p.name}
              sub={p.ops.length > 1 ? count(t.payments, p.ops.length, lang) : undefined}
              v={<Sum f={p.f} />}
              open={p.ops.length === 1 ? () => nav.open({ p: 'op', k: p.ops[0].k }) : open(no ? name : p.name, { m, side: 'in', name: p.key }, no ? p.name : t.in)}
            />
          );
        })}
        {cut < who.length && (
          <button className="all" onClick={() => setAllOf(true)} data-all>
            {fill(t.showAllOf, { n: who.length })}
          </button>
        )}
      </Card>
    </>
  );
}

const WAY_TONE = ['a', 'b', 'c', 'd', 'e'];
function Ways({ m, name, ops, side }: { m?: string; name: string; ops: FeedOp[]; side: 'in' | 'out' }) {
  const { lang, t } = useMoney();
  const open = useOpen();
  const ways = useMemo(() => byWay(ops, lang), [ops, lang]);
  if (!ways.length) return null;
  return (
    <>
      <Head>{t.howPaid}</Head>
      <Card className="parts ways" data-parts="how">
        {ways.length > 1 && (
          <span className="split" aria-hidden>
            {ways.map((p, i) => (
              <i key={p.key} data-way={WAY_TONE[i]} style={{ flexGrow: p.f }} />
            ))}
          </span>
        )}
        <div className="grid">
          {ways.map((p, i) => (
            <PartTile
              key={p.key}
              p={p}
              pic={
                <span className="tile" data-way={WAY_TONE[i]}>
                  <Pic n={wayPic(p.key as Way)} />
                </span>
              }
              open={open(name, { m, side, way: p.key as Way }, p.name)}
            />
          ))}
        </div>
      </Card>
    </>
  );
}

/** The month's papers: the last few, all of them behind. */
function Papers({ m, ops }: { m?: string; ops: FeedOp[] }) {
  const { t } = useMoney();
  const nav = useNav<Route>();
  const withPics = useMemo(() => ops.filter((o) => o.pics?.length), [ops]);
  if (!withPics.length) return null;
  return (
    <>
      <Head open={() => nav.open({ p: 'receipts', m })} right={<span className="count">{withPics.reduce((n, o) => n + o.pics!.length, 0)}</span>} data-receipts>
        {t.receipts}
      </Head>
      <Card className="strip" open={() => nav.open({ p: 'receipts', m })} name={t.receipts}>
        {withPics.slice(0, 5).map((o) => (
          <span key={o.k} className="paperpic">
            <Photo id={o.pics![0]} size="thumb" />
          </span>
        ))}
      </Card>
    </>
  );
}

/** What is not in the sums over it: his own cash, bought on credit. And what is, past the garage's cash: by his own hands. */
function Beside({ m, name, ops, side }: { m?: string; name: string; ops: FeedOp[]; side: 'in' | 'out' }) {
  const { t } = useMoney();
  const open = useOpen();
  const rows = (
    side === 'out'
      ? [
          { k: t.toYou, say: t.notSpending, p: { side: 'toYou' }, n: 'you' },
          { k: t.credit, say: t.creditWhy, p: { side: 'credit' }, n: 'credit' },
        ]
      : [{ k: t.fromYou, say: t.notIncome, p: { side: 'fromYou' }, n: 'you' }]
  ) as { k: string; say: string; p: Picked; n: PicName }[];
  const list = rows.map((r) => ({ ...r, ops: pick(ops, r.p) })).filter((r) => r.ops.length);
  if (!list.length) return null;
  return (
    <>
      <Head>{t.notIn}</Head>
      <Card className="rows" data-beside>
        {list.map((r) => (
          <Cell key={r.k} pic={<Tile n={r.n} />} k={r.k} sub={r.say} v={<Sum f={total(r.ops)} tone="quiet" />} open={open(name, { m, ...r.p }, r.k)} />
        ))}
      </Card>
    </>
  );
}

function CashOf({ m, name }: { m: string; name: string }) {
  const { head, all, lang, t } = useMoney();
  const c = useMemo(() => cashOf(all, m), [all, m]);
  if (!c?.rows.length) return null;
  const first = all[all.length - 1]?.d;
  return (
    <>
      <Head>{t.cash}</Head>
      <CashLines c={c} title={name} from={fill(t.monthFrom, { day: dayText(first?.startsWith(m) ? first : `${m}-01`, lang, head.today) })} to={m === head.today.slice(0, 7) ? t.nowIn : t.monthTo} />
    </>
  );
}

/** All the papers of a month, by their days. */
export function Receipts({ m }: { m?: string }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const ops = useMemo(() => pick(all, { m }).filter((o) => o.pics?.length), [all, m]);
  const flat = useMemo(() => ops.flatMap((o) => o.pics!.map((id) => ({ id, o }))), [ops]);
  const nameOf = (o: FeedOp) => titleOf(o, head.cats, lang);
  const show = (id: string) => () => nav.open({ p: 'photo', ids: flat.map((x) => x.id), at: flat.findIndex((x) => x.id === id), titles: flat.map((x) => nameOf(x.o)) }, { rise: true });
  return (
    <>
      <Bar title={m ? `${t.receipts}, ${monthIn(m, lang, head.today)}` : t.receipts} />
      <Scroll>
        {daysOf(ops).map((d) => (
          <section key={d.d}>
            <Head>{dayHead(d.d, lang, head.today)}</Head>
            <div className="papers">
              {d.ops.flatMap((o) =>
                o.pics!.map((id) => (
                  <button key={id} className="paperpic" onClick={show(id)} aria-label={nameOf(o)} data-receipt={o.k}>
                    <PaperPic id={id} />
                    <Sum f={o.f} sign={o.dir === 'out' ? '−' : o.dir === 'in' ? '+' : ''} />
                  </button>
                )),
              )}
            </div>
          </section>
        ))}
      </Scroll>
    </>
  );
}
