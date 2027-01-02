import { useMemo } from 'react';
import { invoiceSums, sideOfInvoice } from '../invoices';
import { lateOf, pick } from '../sums';
import type { FeedDebtor } from '../types';
import { calm, dayText, fill, sum, titleOf } from '../words';
import { Split } from './charts';
import { Bills } from './invoices';
import { Avatar, Bar, Card, CarPic, Cell, daysBetween, Head, Hero, monthName, OpPic, Pill, Scroll, shortDay, shortPlate, Sign, Sum, Tile, useMoney, useOpen, type Route } from './parts';
import { useNav } from './stack';
import { count } from './text';

/* Who owes whom (v1.109; v1.112): the late first; a customer opened — what they owe, for which cars, and every invoice of theirs. */

/** Late — first, then by the day it is due. */
const termOf = (d: FeedDebtor) => d.rows.map((r) => r.due).filter((x): x is string => !!x).sort()[0] ?? '9';

export function Debts() {
  const { head, lang, t } = useMoney();
  const nav = useNav<Route>();
  const { toUs, weOwe } = head.debts;
  const list = useMemo(() => [...toUs.list].sort((a, b) => Number(lateOf(b, head.today) > 0) - Number(lateOf(a, head.today) > 0) || termOf(a).localeCompare(termOf(b)) || b.f - a.f), [toUs, head.today]);
  const late = list.reduce((n, d) => n + lateOf(d, head.today), 0);
  return (
    <>
      <Bar title={t.debts} />
      <Scroll>
        <Card className="rows debts" data-debts="toUs">
          <div className="sumhead">
            <span className="cap">{t.toUs}</span>
            <Sum f={toUs.f} />
            {toUs.f > 0 ? (
              <Split list={[{ key: 'late', f: late, tone: 'late' }, { key: 'wait', f: toUs.f - late, tone: 'wait' }]} />
            ) : (
              <Pill tone="ok" sign={Sign.tick}>
                {t.noDebtsUs}
              </Pill>
            )}
          </div>
          {list.map((d) => (
            <Cell key={d.id} pic={<Avatar name={d.who || t.noName} />} k={d.who || t.noName} sub={<Term d={d} />} v={<Sum f={d.f} />} open={() => nav.open({ p: 'client', id: d.id, who: d.who })} data-debtor={d.id} />
          ))}
        </Card>
        <Card className="rows debts" data-debts="weOwe">
          <div className="sumhead">
            <span className="cap">{t.weOwe}</span>
            <Sum f={weOwe.f} />
            {weOwe.f > 0 ? (
              <Split list={weOwe.list.map((x) => ({ key: x.id, f: x.f, tone: 'quiet' }))} />
            ) : (
              <Pill tone="ok" sign={Sign.tick}>
                {t.noDebtsWe}
              </Pill>
            )}
          </div>
          {weOwe.list.map((c) => (
            <Cell key={c.id} pic={c.who ? <Avatar name={c.who} /> : <Tile n="tag" />} k={c.who ?? t.noName} sub={count(t.purchases, c.items.length, lang)} v={<Sum f={c.f} />} open={() => nav.open({ p: 'owed', id: c.id })} data-creditor={c.id} />
          ))}
        </Card>
      </Scroll>
    </>
  );
}
/** «264.60 late», «Due 25 Dec»; a day far off — quietly. */
function Term({ d }: { d: FeedDebtor }) {
  const { head, lang, t } = useMoney();
  const late = lateOf(d, head.today);
  if (late)
    return (
      <Pill tone="late" sign={Sign.clock}>
        {late < d.f ? fill(t.lateSum, { sum: sum(late) }) : fill(t.lateAll, { n: count(t.dayCount, d.late ?? 0, lang) })}
      </Pill>
    );
  const next = d.rows.map((r) => r.due).filter((x): x is string => !!x).sort()[0];
  if (next) return <Pill tone={daysBetween(head.today, next) > 14 ? 'quiet' : 'wait'}>{fill(t.due, { day: shortDay(next, lang, head.today) })}</Pill>;
  const from = d.rows.flatMap((r) => r.jobs.map((j) => j.d)).sort()[0];
  return from ? <Pill tone="wait">{fill(t.since, { day: shortDay(from, lang, head.today) })}</Pill> : null;
}

/** A customer: what they owe and for what, then every invoice of theirs. */
export function Client({ id, who }: { id?: string; who: string }) {
  const { head, all, bills, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const d = head.debts.toUs.list.find((x) => (id ? x.id === id : x.who === who));
  const c = id ?? d?.id;
  const mine = useMemo(() => bills?.filter((i) => (c ? i.c === c : i.who === who)) ?? [], [bills, c, who]);
  const name = d?.who || who || t.noName;
  // (by their id: of two customers with one name — the right one; a server from before says no ids)
  const by = useMemo(() => (c && all.some((o) => o.c || o.job?.c) ? { c } : { who }), [all, c, who]);
  const paid = useMemo(() => (by.c || by.who ? pick(all, by) : []), [all, by]);
  type Job = FeedDebtor['rows'][number]['jobs'][number];
  const billOf = (j: Job) => (j.n ? mine.find((i) => i.j === j.n && sideOfInvoice(i) === 'due') : undefined);
  // Those said among the debts are not said twice.
  const said = new Set(d?.rows.flatMap((r) => r.jobs.map((j) => billOf(j)?.id)));
  const rest = mine.filter((i) => !said.has(i.id));
  const s = invoiceSums(rest);
  const toPay = invoiceSums(mine).due;
  const can = d && !!head.can?.got;
  return (
    <>
      <Bar title={name} />
      <Scroll className={can ? 'docked' : ''}>
        {d ? (
          <Hero pic={<Avatar name={name} className="big" />} f={d.f} name={t.owes}>
            <Term d={d} />
          </Hero>
        ) : (
          // (a car still in the garage is no debt yet — but its invoice is not paid)
          <>
            {toPay > 0 ? (
              <Hero pic={<Avatar name={name} className="big" />} f={toPay} name={t.leftToPay} say={mine.some((i) => i.here) ? t.carHereSay : undefined} />
            ) : (
              <div className="hero">
                <Avatar name={name} className="big" />
                <Pill tone="ok" sign={Sign.tick}>
                  {t.owesNothing}
                </Pill>
              </div>
            )}
          </>
        )}
        {d?.rows.map((r, i) => {
          const late = !!r.due && r.due < head.today;
          const term = r.due ? (late ? fill(t.lateBy, { day: shortDay(r.due, lang, head.today), n: count(t.dayCount, daysBetween(r.due, head.today), lang) }) : fill(t.due, { day: shortDay(r.due, lang, head.today) })) : undefined;
          return (
            <section key={i}>
              {(r.m || (term && d.rows.length > 1)) && (
                <Head right={r.m ? <Sum f={r.f} /> : undefined}>
                  {r.m && monthName(r.m, lang, head.today)} {term && d.rows.length > 1 && <small className={late ? 'late' : undefined}>{term}</small>}
                </Head>
              )}
              <Card className="rows" data-owed-row>
                {r.jobs.map((j, n) => {
                  const b = billOf(j);
                  return (
                    <Cell
                      key={n}
                      pic={b ? <CarPic j={b} className="pic88" /> : j.car ? <span className="carpic pic88" data-none><span className="ph">{Sign.car}</span></span> : <Tile n="paper" />}
                      k={j.car ?? j.plate ?? t.oldInvoices}
                      sub={[j.plate && j.car && shortPlate(j.plate), shortDay(j.d, lang, head.today)].filter(Boolean).join(' · ')}
                      v={<Sum f={j.f} />}
                      open={b ? () => nav.open({ p: 'invoice', id: b.id }) : undefined}
                      data-owed={j.n}
                    />
                  );
                })}
              </Card>
            </section>
          );
        })}
        {rest.length > 0 && (
          <>
            <Head right={<Sum f={s.f} />}>{rest.every((i) => sideOfInvoice(i) === 'paid') ? t.paidMany : t.tabInvoices}</Head>
            <Bills list={rest} who={false} />
          </>
        )}
        {paid.length > 0 && (
          <Card className="rows">
            <Cell pic={<Tile n="cash" />} k={t.everything} open={open(name, by)} data-everything />
          </Card>
        )}
      </Scroll>
      {can && (
        <div className="dock">
          <button className="main" onClick={() => nav.open({ p: 'got', c: d.id })} data-got>
            {t.got}
          </button>
        </div>
      )}
    </>
  );
}

export function Owed({ id }: { id: string }) {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const c = head.debts.weOwe.list.find((x) => x.id === id);
  if (!c) return <Bar title={t.debts} />;
  const name = c.who ?? t.noName;
  return (
    <>
      <Bar title={name} />
      <Scroll>
        <Hero pic={<Avatar name={name} className="big" />} f={c.f} name={t.weOweOne} />
        <Card className="rows">
          {c.items.map((i) => {
            const o = all.find((x) => x.k === i.k);
            const title = o ? titleOf(o, head.cats, lang) : i.what ? calm(i.what) : t.credit;
            return (
              <Cell
                key={i.k}
                pic={o ? <OpPic o={o} /> : <Tile n="credit" />}
                k={title}
                sub={
                  <>
                    <span>{[i.shop, dayText(i.d, lang, head.today)].filter(Boolean).join(' · ')}</span>
                    {i.left < i.f && <span className="ok">{fill(t.paidPart, { sum: sum(i.f - i.left) })}</span>}
                  </>
                }
                v={<Sum f={i.left} />}
                open={o ? () => nav.open({ p: 'op', k: i.k }) : undefined}
              />
            );
          })}
        </Card>
        {c.who && pick(all, { who: c.who }).length > 0 && (
          <Card className="rows">
            <Cell pic={<Tile n="cash" />} k={t.everything} open={open(c.who, { who: c.who })} data-everything />
          </Card>
        )}
      </Scroll>
    </>
  );
}
