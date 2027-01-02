import { useMemo, useState, type ReactNode } from 'react';
import { bought, carKey, effect, pick, purposeName, purposeOf, sideOf, total, type Picked, type Side } from '../sums';
import { lookOf, lookOfPurpose } from '../looks';
import type { FeedOp } from '../types';
import { calm, countWord, dayHead, dayText, fill, isNumber, jobText, kindWord, sum, titleOf, wayWord, wordsOf } from '../words';
import { useLive } from './live';
import { Avatar, Bar, Card, CarPic, Cell, Days, Head, Hero, monthName, nOps, Nothing, Photo, Pic, Pill, Plate, Scroll, Seg, SIDE_NAME, SideTiles, signOf, Sign, Sum, Tile, toneOf, useMoney, useOpen, wasText, wayPic, whenText, type Route } from './parts';
import { TakeBack } from './got';
import { useNav } from './stack';
import type { Text } from './text';

/*
 * One operation (v1.112): what it was and how much, then the paper itself — it is what he opens an expense for —, then what it was for,
 * each thing a row that opens the rest of its own.
 */

export function OpPage({ k }: { k: string }) {
  const { head, all, bills, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const found = useMemo(() => all.find((x) => x.k === k), [all, k]);
  // (he is taking it back: gone from his money before the answer came, it is not «cancelled by the garage»)
  const [taking, setTaking] = useState<FeedOp>();
  const o = found ?? taking;
  const others = useMemo(() => (o?.split ? all.filter((x) => x.split === o.split && x.k !== o.k) : []), [all, o]);
  const online = useLive((s) => s.online);
  const lost = useLive((s) => s.lostAt !== undefined);
  // (opened from a notification before the money came: a moment of nothing, not «it is not here»)
  if (!o)
    return (
      <>
        <Bar />
        {(online || lost) && <Nothing sign={<Pic n="receipt" />} more={<p>{online ? t.notHereWhy : t.cannotReachSay}</p>}>{online ? t.notHere : t.cannotReach}</Nothing>}
      </>
    );
  const w = wordsOf(lang);
  const when = [dayHead(o.d, lang, head.today), o.t].filter(Boolean).join(', ');
  const title = titleOf(o, head.cats, lang);
  const side = sideOf(o);
  const kind = kindWord(o, lang);
  const bar = side === 'in' ? w.in : side === 'out' ? w.out : kind;
  const fixed = o.was && (
    <Pill tone="quiet" sign={<Pic n="pencil" />}>
      {fill(t.corrected, { when: whenText(Date.parse(o.was.at), lang, head.today, t.today) })}, {wasText({ was: o.was, dir: o.dir }, lang, head.today)}
    </Pill>
  );
  if (o.count)
    return (
      <>
        <Bar title={bar} />
        <Scroll>
          <Hero pic={<Tile n="count" className="big" />} f={o.count.actual} say={when}>
            <Pill tone={o.count.diff ? 'late' : 'ok'} sign={o.count.diff ? undefined : Sign.tick}>
              {countWord(o.count, lang)}
            </Pill>
            {fixed}
          </Hero>
          {o.count.diff !== 0 && (
            <Card className="rows sum">
              <Cell k={t.shouldBe} v={<Sum f={o.count.actual - o.count.diff} />} />
              <Cell k={<span className="late">{t.difference}</span>} sub={o.count.why && calm(o.count.why)} v={<Sum f={Math.abs(o.count.diff)} sign={o.count.diff < 0 ? '−' : '+'} tone="late" />} />
              <Cell k={<b>{t.counted}</b>} v={<Sum f={o.count.actual} />} data-whole />
            </Card>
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
  const car = carKey(o);
  const things = bought(o);
  // The paper's number alone is said as one.
  const number = o.note && isNumber(o.note) ? o.note.replace(/^#/, '') : undefined;
  const note = o.note && !number && calm(o.note) !== title ? calm(o.note) : undefined;
  const whoIs = side === 'credit' ? t.boughtFrom : o.dir === 'in' ? t.from : t.paidTo;
  const bill = o.job?.n && o.kind === 'customer' ? bills?.find((i) => i.j === o.job!.n && i.st !== 'off') : undefined;
  const who = (name: string) => (o.kind === 'customer' || o.kind === 'refund' ? () => nav.open({ p: 'client', who: name }) : open(name, { who: name }));
  const rows: ReactNode[] = [
    o.job && car && (
      <Cell
        key="car"
        pic={<CarPic j={o.job} className="pic88" />}
        k={o.job.car ?? o.job.plate}
        sub={
          <>
            {o.job.who && o.job.who !== title && <span>{o.job.who}</span>}
            {o.job.plate && o.job.car && <Plate p={o.job.plate} />}
          </>
        }
        open={open(o.job.car ?? car, { car })}
        data-car
      />
    ),
    bill && <Cell key="bill" pic={<Tile n="paper" />} k={bill.n} sub={bill.due ? <span className="wait">{fill(t.left, { sum: sum(bill.due) })}</span> : bill.st === 'paid' ? <span className="ok">{t.paid}</span> : bill.paid ? fill(t.paidPart, { sum: sum(bill.paid) }) : t.free} v={<Sum f={bill.f} />} open={() => nav.open({ p: 'invoice', id: bill.id })} data-to-bill />,
    !bill && o.inv && <Cell key="inv" pic={<Tile n="paper" />} k={t.invoice} sub={o.inv.due ? <span className="wait">{fill(t.left, { sum: sum(o.inv.due) })}</span> : <span className="ok">{t.paid}</span>} v={<Sum f={o.inv.total} />} />,
    o.who && o.who !== title && <Cell key="who" pic={<Avatar name={o.who} />} k={o.who} sub={whoIs} open={who(o.who)} data-who />,
    o.owe && <Cell key="owe" pic={<Avatar name={o.owe} />} k={o.owe} sub={t.owedTo} open={open(o.owe, { who: o.owe })} data-owe />,
    side !== 'credit' && <Cell key="way" pic={<Tile n={wayPic(o.way)} />} k={wayWord(o, lang)} sub={o.after !== undefined ? fill(t.cashAfterIt, { sum: sum(o.after) }) : o.got && w.way[o.got]} open={o.after !== undefined ? () => nav.open({ p: 'day', d: o.d }) : undefined} data-way />,
    side === 'credit' && !!o.left && <Cell key="left" pic={<Tile n="credit" />} k={t.leftToGive} v={<Sum f={o.left} />} />,
    cat !== undefined && cat !== 'debt_paid' && cat !== 'refund' && (
      <Cell key="cat" pic={<Tile look={lookOfPurpose(cat, head.cats)} />} k={purposeName(cat, head.cats, lang)} sub={monthName(m, lang, head.today)} v={<Sum f={total(pick(all, { m, side: 'out', cat }))} tone="quiet" />} open={open(monthName(m, lang, head.today), { m, side: 'out', cat }, purposeName(cat, head.cats, lang))} data-cat />
    ),
    number && <Cell key="number" pic={<Tile n="number" />} k={number} sub={o.dir === 'in' ? t.reference : t.number} />,
  ].filter(Boolean);
  return (
    <>
      <Bar title={bar} />
      <Scroll>
        <Hero pic={o.kind === 'salary' && o.who ? <Avatar name={o.who} className="big" /> : side === 'in' && o.who ? <Avatar name={o.who} className="big" /> : <Tile look={lookOf(o, head.cats)} className="big" />} f={o.f} sign={signOf(side)} tone={toneOf(side)} name={title === bar ? undefined : title} say={[named, when].filter(Boolean).join(' · ')}>
          {fixed}
        </Hero>
        {say && <p className="words">{say}</p>}
        {o.pics && (
          <div className="papercard" data-n={Math.min(o.pics.length, 3)}>
            {o.pics.map((id, i) => (
              <button key={id} aria-label={t.receipt} onClick={() => nav.open({ p: 'photo', ids: o.pics!, at: i, titles: o.pics!.map(() => title) }, { rise: true })} data-paper>
                <Photo id={id} />
              </button>
            ))}
          </div>
        )}
        {o.sign && (
          <Card className="sign" data-sign>
            <Photo id={o.sign} size="blob" />
            <span>{t.signature}</span>
          </Card>
        )}
        {rows.length > 0 && <Card className="rows">{rows}</Card>}
        {note && <Card className="notecard">{note}</Card>}
        {others.length > 0 && (
          <>
            <Head>{t.parts}</Head>
            <Card className="rows sum">
              <Cell pic={<Tile n={wayPic(o.way)} />} k={wayWord(o, lang)} v={<Sum f={o.f} />} />
              {others.map((x) => (
                <Cell key={x.k} pic={<Tile n={wayPic(x.way)} />} k={wayWord(x, lang)} v={<Sum f={x.f} />} open={() => nav.open({ p: 'op', k: x.k })} />
              ))}
              <Cell k={<b>{t.inAll}</b>} v={<Sum f={o.f + total(others)} />} data-whole />
            </Card>
          </>
        )}
        {o.paid && (
          <>
            <Head>{t.whatPaid}</Head>
            <Card className="rows">
              {o.paid.jobs.map((j) => {
                const i = bills?.find((x) => x.j === j.n && x.st !== 'off');
                return <Cell key={j.n} pic={i ? <CarPic j={i} className="pic88" /> : <Tile n="paper" />} k={i?.car ?? j.car ?? jobText({ job: j })} sub={i?.n ?? fill(t.job, { n: j.n })} v={<Sum f={j.f} />} open={i ? () => nav.open({ p: 'invoice', id: i.id }) : undefined} />;
              })}
              {o.paid.old && <Cell pic={<Tile n="paper" />} k={t.oldInvoices} v={<Sum f={o.paid.old} />} />}
            </Card>
          </>
        )}
        {things.length > 1 && (
          <>
            <Head>{t.bought}</Head>
            <Card className="lines">
              {things.map((x, i) => (
                <div key={i} className="ln">
                  <span className="l">
                    <b>
                      {x.name}
                      {x.qty !== 1 && <em> × {x.qty}</em>}
                    </b>
                  </span>
                </div>
              ))}
            </Card>
          </>
        )}
        {o.got && head.can?.got && <TakeBack k={o.k} onGoing={(on) => setTaking(on ? o : undefined)} />}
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
  const pic = p.cat !== undefined ? <Tile look={lookOfPurpose(p.cat, head.cats)} className="big" /> : p.way ? <Tile n={wayPic(p.way)} className="big" /> : p.name && !p.name.startsWith('~') ? <Avatar name={p.name} className="big" /> : p.who ? <Avatar name={p.who} className="big" /> : undefined;
  return (
    <>
      <Bar title={title} />
      <Scroll>
        {one ? (
          <Hero pic={pic} f={total(ops)} sign={signOf(side)} tone={toneOf(side)} name={cap ?? t[SIDE_NAME[side as Exclude<Side, 'rest'>]]} say={say} />
        ) : sides.has('rest') && sides.size === 1 ? (
          <Hero pic={pic} f={Math.abs(moved)} sign={moved < 0 ? '−' : '+'} name={cap} say={say} />
        ) : (
          <SideTiles ops={ops} p={p} title={title} />
        )}
        {people.length > 1 && <Seg value={by} list={[{ v: 'day', name: t.byDay }, { v: 'name', name: t.byName }]} onPick={setBy} />}
        {by === 'name' && people.length > 1 ? (
          <Card className="rows" data-people>
            {people.map((x) => (
              <Cell key={x.key} pic={x.key ? <Avatar name={x.name} /> : <Tile n="tag" />} k={x.name} sub={x.ops.length > 1 ? nOps(x.ops.length, t, lang) : undefined} v={<Sum f={total(x.ops)} />} open={x.ops.length === 1 ? () => nav.open({ p: 'op', k: x.ops[0].k }) : open(x.key ? x.name : title, { ...p, name: x.key }, x.key ? cap : x.name)} />
            ))}
          </Card>
        ) : (
          <Days ops={ops} after={!!p.box} />
        )}
      </Scroll>
    </>
  );
}
/** By whose name each stands; those with no name — last, together. */
function sellers(ops: readonly FeedOp[], t: Text): { key: string; name: string; ops: FeedOp[] }[] {
  const by = new Map<string, { key: string; name: string; ops: FeedOp[] }>();
  for (const o of ops) {
    const key = o.who ?? '';
    const x = by.get(key) ?? { key, name: key || t.noSeller, ops: [] };
    x.ops.push(o);
    by.set(key, x);
  }
  return [...by.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || total(b.ops) - total(a.ops));
}
