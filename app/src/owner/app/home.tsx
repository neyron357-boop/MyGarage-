import { useMemo, useRef } from 'react';
import { invoiceSums } from '../invoices';
import { lateOf, pick } from '../sums';
import { countWord, fill, sum } from '../words';
import { Bars, barsLabel, daySums, Split } from './charts';
import { useLive } from './live';
import { Card, dayWord, Head, monthIn, monthName, OpRow, Pill, RoundButton, Scroll, Sign, Strokes, Sum, useMoney, whenText, type Route } from './parts';
import { useNav } from './stack';
import { count } from './text';

/*
 * The first screen (v1.112): where he stands, in one look — the cash on the black card, the month by its days, who owes whom, the
 * invoices, and what happened last. Each card is one figure and opens it.
 */

/** How many of the last operations stand here. */
const LAST = 6;

export function Home() {
  const { head, all, bills, lang, t } = useMoney();
  const nav = useNav<Route>();
  const online = useLive((s) => s.online);
  const asOf = useLive((s) => s.asOf);
  const page = useRef<HTMLDivElement>(null);
  const m = head.months[0];
  const days = useMemo(() => (m ? daySums(pick(all, { m: m.m }), m.m) : []), [all, m]);
  const { toUs, weOwe } = head.debts;
  const late = useMemo(() => toUs.list.reduce((s, d) => s + lateOf(d, head.today), 0), [toUs, head.today]);
  // (the cash counted is on the card itself)
  const last = useMemo(() => all.filter((o) => o.kind !== 'count').slice(0, LAST), [all]);
  const im = head.inv?.[0]?.m;
  const month = useMemo(() => (im ? bills?.filter((i) => i.d.startsWith(im)) : undefined), [bills, im]);
  const billed = useMemo(() => invoiceSums(month ?? []), [month]);
  // Out of touch — the sum says of when it is: an old figure never looks like a new one.
  const old = !online && asOf ? whenText(asOf, lang, head.today, t.today) : undefined;
  const c = head.cash.count;
  return (
    <div className="fillpage home" ref={page}>
      <header className="bar" data-root>
        <div className="swap">
          <h1>{head.garage || t.app}</h1>
          <h1>
            <small>{t.cashShort}</small> <Sum f={head.cash.f} />
          </h1>
        </div>
        <RoundButton sign={Sign.gear} name={t.settings} onClick={() => nav.open({ p: 'settings' })} data-settings />
      </header>
      <Scroll onScroll={(y) => page.current?.classList.toggle('gone', y > 78)}>
        <Card className="cash" open={() => nav.open({ p: 'cash' })} data-cash>
          <span className="cap">{old ? fill(t.cashAt, { when: old }) : t.cash}</span>
          <span className="big">
            <Sum f={head.cash.f} />
            <em>AED</em>
          </span>
          {c && (
            <span className="counted" data-bad={!!c.diff || undefined}>
              {/* (the tick is of this very sum: once money moved after the count, it says what was counted instead) */}
              {(!!c.diff || c.actual === head.cash.f) && <u>{c.diff ? '!' : Sign.tick}</u>}
              <span>
                {fill(t.countedOn, { day: dayWord(c.d, lang, head.today) })}
                {c.diff ? `, ${countWord(c, lang).toLowerCase()}` : c.actual === head.cash.f ? '' : `: ${sum(c.actual)}`}
              </span>
            </span>
          )}
        </Card>
        {m && (
          <Card className="month" open={() => nav.open({ p: 'month', m: m.m })} data-month-card>
            <span className="t">{monthName(m.m, lang, head.today)}</span>
            <span className="pair">
              <Sum f={days.reduce((n, x) => n + x.in, 0)} sign="+" tone="in" />
              <Sum f={days.reduce((n, x) => n + x.out, 0)} sign="−" />
            </span>
            <Bars days={days} today={head.today} high={72} label={barsLabel(days, lang, head.today, t)} />
          </Card>
        )}
        <div className="two">
          <Card className="owe" open={toUs.f > 0 ? () => nav.open({ p: 'debts' }) : undefined} data-debts="toUs">
            <span className="cap">{t.toUs}</span>
            {toUs.f > 0 ? (
              <>
                <Sum f={toUs.f} />
                <Split thin list={[{ key: 'late', f: late, tone: 'late' }, { key: 'wait', f: toUs.f - late, tone: 'wait' }]} />
                <span className={late ? 'sub late' : 'sub'}>{late ? fill(t.lateSum, { sum: sum(late) }) : count(t.customers, toUs.list.length, lang)}</span>
              </>
            ) : (
              <Pill tone="ok" sign={Sign.tick}>
                {t.nothingOwed}
              </Pill>
            )}
          </Card>
          <Card className="owe" open={weOwe.f > 0 ? () => nav.open({ p: 'debts' }) : undefined} data-debts="weOwe">
            <span className="cap">{t.weOwe}</span>
            {weOwe.f > 0 ? (
              <>
                <Sum f={weOwe.f} />
                <Split thin list={weOwe.list.map((x) => ({ key: x.id, f: x.f, tone: 'quiet' }))} />
                <span className="sub">{count(t.suppliers, weOwe.list.length, lang)}</span>
              </>
            ) : (
              <Pill tone="ok" sign={Sign.tick}>
                {t.nothingOwed}
              </Pill>
            )}
          </Card>
        </div>
        {month && month.length > 0 && (
          <Card className="billed" open={() => nav.tab('invoices', { p: 'invoices', m: im })} data-invoices-card>
            <span className="l">
              <span className="cap">{fill(t.invoicesOf, { month: monthIn(im!, lang, head.today) })}</span>
              <Sum f={billed.f} />
            </span>
            <span className="r">
              <Strokes list={month} today={head.today} />
              {billed.unpaid ? <span className="sub wait">{fill(t.nUnpaid, { n: billed.unpaid })}</span> : billed.free ? null : <span className="sub ok">{t.allPaid}</span>}
            </span>
          </Card>
        )}
        {last.length > 0 ? (
          <>
            <Head open={() => nav.tab('history', { p: 'history' })} data-last>
              {t.last}
            </Head>
            <Card className="rows">
              {last.map((o) => (
                <OpRow key={o.k} o={o} dated />
              ))}
            </Card>
          </>
        ) : (
          <p className="end">{t.nothing}</p>
        )}
      </Scroll>
    </div>
  );
}
