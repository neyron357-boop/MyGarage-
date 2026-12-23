import { useMemo, type ReactNode } from 'react';
import { cashNow, cashOf, pick, type CashSum } from '../sums';
import { calm, dayHead, dayText, fill } from '../words';
import { Bar, Card, Cell, daysBetween, Days, dayWord, Head, nOps, OpRow, Scroll, SideTiles, Sign, Sum, Tile, useMoney, useOpen, type PicName, type Route } from './parts';
import { useNav } from './stack';

/* The cash in the garage, and one day (v1.109; v1.112). */

const ROW: Record<CashSum['rows'][number]['key'], { n: PicName; hue?: 'green' }> = {
  in: { n: 'in', hue: 'green' },
  fromYou: { n: 'you' },
  fromBank: { n: 'bank' },
  out: { n: 'out' },
  toYou: { n: 'you' },
  toBank: { n: 'bank' },
  fix: { n: 'pencil' },
  diff: { n: 'count' },
};
/** From one figure to another: every line opens what it is, and together they give the last one — a pencil can check it. */
export function CashLines({ c, from, to, title, first }: { c: CashSum; from: ReactNode; to: ReactNode; title: string; first?: () => void }) {
  const { t } = useMoney();
  const nav = useNav<Route>();
  const open = useOpen();
  const name = (r: CashSum['rows'][number]) => (r.key === 'diff' ? (r.f < 0 ? t.row.short : t.row.over) : t.row[r.key]);
  return (
    <Card className="rows sum" data-cash-sum>
      <Cell pic={<Tile n="count" />} k={from} v={<Sum f={c.from} />} open={first} />
      {c.rows.map((r) => (
        <Cell
          key={r.key}
          pic={<Tile {...ROW[r.key]} />}
          k={name(r)}
          sub={r.key === 'diff' ? r.ops.flatMap((o) => (o.count!.why ? [calm(o.count!.why)] : [])).join(', ') || undefined : undefined}
          v={<Sum f={Math.abs(r.f)} sign={r.f < 0 ? '−' : '+'} tone={r.key === 'diff' ? 'late' : r.key === 'in' ? 'in' : undefined} />}
          open={r.ops.length === 1 ? () => nav.open({ p: 'op', k: r.ops[0].k }) : open(title, r.pick, name(r))}
        />
      ))}
      <Cell k={<b>{to}</b>} v={<Sum f={c.to} />} data-whole />
    </Card>
  );
}

export function Cash() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const c = useMemo(() => cashNow(all, head), [all, head]);
  const box = useMemo(() => all.filter((o) => o.after !== undefined), [all]);
  const day = c.count && fill(t.countedOn, { day: dayWord(c.count.d, lang, head.today) });
  return (
    <>
      <Bar title={t.cash} />
      <Scroll>
        <Card className="cash still">
          <span className="cap">{t.nowIn}</span>
          <span className="big">
            <Sum f={c.to} />
            <em>AED</em>
          </span>
          {!c.rows.length && day && !c.count!.count!.diff && (
            <span className="counted">
              <u>{Sign.tick}</u>
              <span>{day}</span>
            </span>
          )}
        </Card>
        {/* (nothing since it was counted: there is no sum to make) */}
        {(c.rows.length > 0 || !c.count) && <CashLines c={c} title={t.cash} from={day ?? t.start} first={c.count && (() => nav.open({ p: 'op', k: c.count!.k }))} to={t.nowIn} />}
        <Days ops={box} after link />
      </Scroll>
    </>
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
        <SideTiles ops={ops} p={{ d }} title={title} />
        {ops.length > 0 && (
          <>
            <Head>{nOps(ops.length, t, lang)}</Head>
            <Card className="rows">
              {ops.map((o) => (
                <OpRow key={o.k} o={o} />
              ))}
            </Card>
          </>
        )}
        {c && c.rows.length > 0 && (
          <>
            <Head>{t.cash}</Head>
            <CashLines c={c} title={title} from={t.morning} to={d === head.today ? t.nowIn : t.evening} />
          </>
        )}
      </Scroll>
    </>
  );
}
