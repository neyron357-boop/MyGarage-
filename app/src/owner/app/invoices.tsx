import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { findInvoices, invoiceSums, sideOfInvoice, standOf, type InvoiceSide, type InvoiceSums } from '../invoices';
import { flushSync } from 'react-dom';
import type { FeedInvoice } from '../types';
import { calm, dayText, fill, sum, wayWord } from '../words';
import { useLive } from './live';
import { paperKey, paperNow, paperOf, sharePaper, wantPaper } from './papers';
import { Search } from './history';
import { Bar, BillRow, Card, CarPic, Cell, Chip, Choose, daysBetween, Head, monthName, Nothing, Pic, Pill, Plate, RoundButton, Scroll, shortDay, Sign, Strokes, Sum, Tile, useEnd, useMoney, wayPic, type Route } from './parts';
import { useNav, useRoot } from './stack';
import { count } from './text';

/*
 * The invoices given to customers (v1.112, «добавь туда же доступ к выпущенным инвойсам»): a month's, by how they stand; one opened — the
 * car, what it came to, what is paid and what is left, its lines, and the paper itself: the very PDF the customer has, to look at and to
 * send.
 */

type Pick = InvoiceSide | 'late';

export function Invoices({ m: m0 }: { m?: string }) {
  const { head, bills = [], lang, t } = useMoney();
  const root = useRoot();
  const months = head.inv ?? [];
  const [m, setM] = useState<string | undefined>(m0 ?? months[0]?.m);
  const [side, setSide] = useState<Pick>('all');
  const [choosing, setChoosing] = useState(false);
  const [q, setQ] = useState<string>();
  const query = useDeferredValue(q ?? '');
  const page = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const i = months.findIndex((x) => x.m === m);
  const go = (next?: string) => {
    setM(next);
    setSide('all');
  };
  // Looked for — in all months.
  const looking = query.trim() !== '';
  const base = useMemo(() => (looking ? findInvoices(bills, query) : m ? bills.filter((x) => x.d.startsWith(m)) : bills), [bills, m, query, looking]);
  const s = useMemo(() => invoiceSums(base), [base]);
  const late = useMemo(() => base.filter((x) => standOf(x, head.today) === 'late'), [base, head.today]);
  const list = useMemo(() => {
    if (side === 'all') return base;
    if (side === 'late') return late;
    const l = base.filter((x) => sideOfInvoice(x) === side);
    // To be paid: the late ones first, then by their day.
    return side === 'due' ? [...l].sort((a, b) => (a.by ?? '9').localeCompare(b.by ?? '9')) : l;
  }, [base, side, late]);
  useEffect(() => void page.current?.querySelector('.scroll')?.scrollTo(0, 0), [m, side, query]);
  const name = m ? monthName(m, lang, head.today) : t.allTime;
  const chips: { v: Pick; name: string; n: number }[] = [
    { v: 'all', name: t.all, n: s.n },
    { v: 'due', name: t.unpaid, n: s.unpaid },
    ...(late.length ? [{ v: 'late' as const, name: t.late, n: late.length }] : []),
    { v: 'paid', name: t.paidMany, n: s.paid },
    ...(s.free ? [{ v: 'free' as const, name: t.free, n: s.free }] : []),
  ];
  return (
    <div className="fillpage invoices" ref={page}>
      {q !== undefined ? (
        <header className="bar" data-root>
          <Search value={q} onChange={setQ} label={t.findInvoice} inputRef={input} />
          <button className="cancel" onClick={() => setQ(undefined)} data-cancel>
            {t.cancel}
          </button>
        </header>
      ) : (
        <header className="bar" data-root={root || undefined}>
          <h1>
            <button onClick={() => setChoosing(true)} disabled={!months.length} data-months>
              {name} {months.length > 0 && Sign.down}
            </button>
          </h1>
          <span className="end">
            <button className="ic" aria-label={months[i + 1] ? monthName(months[i + 1].m, lang, head.today) : t.month} disabled={i < 0 || !months[i + 1]} onClick={() => go(months[i + 1].m)} data-month-before>
              <span>{Sign.left}</span>
            </button>
            <button className="ic" aria-label={i > 0 ? monthName(months[i - 1].m, lang, head.today) : t.month} disabled={i < 1} onClick={() => go(months[i - 1].m)} data-month-next>
              <span>{Sign.right}</span>
            </button>
            <RoundButton
              sign={Sign.find}
              name={t.search}
              onClick={() => {
                // (an iPhone brings its keyboard only to a field that takes the focus in the very tap)
                flushSync(() => setQ(''));
                input.current?.focus();
              }}
              data-search
            />
          </span>
        </header>
      )}
      <Scroll>
        {base.length > 0 && (
          <Card className="billed top" data-billed>
            <span className="l">
              <span className="cap">{looking ? count(t.invoices, s.n, lang) : t.issued}</span>
              <Sum f={s.f} />
            </span>
            <Strokes list={base} today={head.today} />
            <Made s={s} />
          </Card>
        )}
        {base.length > 0 && !looking && (
          <div className="chips flat" role="group">
            {chips.map((c) => (
              <Chip key={c.v} on={side === c.v} onClick={() => setSide(c.v)} data-side={c.v}>
                {c.name} <em>{c.n}</em>
              </Chip>
            ))}
          </div>
        )}
        {list.length ? <Bills key={`${m}|${side}|${query}`} list={looking ? base : list} months={looking || !m} /> : <Nothing sign={looking ? Sign.find : <Pic n="paper" />}>{looking ? t.none : side === 'due' && base.length ? t.allPaid : t.noInvoices}</Nothing>}
      </Scroll>
      {choosing && (
        <Choose
          title={t.month}
          list={[...months.map((x) => ({ v: x.m, name: monthName(x.m, lang, head.today), on: x.m === m, say: <Sum f={x.f} /> })), ...(months.length > 1 ? [{ v: '', name: t.allTime, on: !m }] : [])]}
          onPick={(v) => go(v || undefined)}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}

/** What the sum is made of: paid, to be paid, let go — they add up to it. */
function Made({ s }: { s: InvoiceSums }) {
  const { t } = useMoney();
  const of = [
    { k: 'got', name: t.paidSum, f: s.got, tone: 'ok' },
    { k: 'due', name: t.leftToPay, f: s.due, tone: 'wait' },
    { k: 'gone', name: t.free, f: s.gone, tone: 'quiet' },
  ].filter((x) => x.f > 0);
  if (of.length < 2) return null;
  return (
    <span className="made">
      {of.map((x) => (
        <span key={x.k} data-tone={x.tone} data-made={x.k}>
          <i>{x.name}</i>
          <Sum f={x.f} />
        </span>
      ))}
    </span>
  );
}

/** Invoices one under another; `months` — each month under its name. */
export function Bills({ list, months, who = true }: { list: readonly FeedInvoice[]; months?: boolean; who?: boolean }) {
  const { head, lang } = useMoney();
  // (the list anew with every word from the garage: what is shown stays — another month or side is another list, by its `key`)
  const [n, setN] = useState(20);
  const end = useEnd(() => setN((x) => x + 30));
  const groups = useMemo(() => {
    const out: { m: string; list: FeedInvoice[] }[] = [];
    for (const i of list.slice(0, n)) {
      const m = months ? i.d.slice(0, 7) : '';
      if (out.at(-1)?.m === m) out.at(-1)!.list.push(i);
      else out.push({ m, list: [i] });
    }
    return out;
  }, [list, months, n]);
  return (
    <>
      {groups.map((g) => (
        <section key={g.m}>
          {g.m && <Head>{monthName(g.m, lang, head.today)}</Head>}
          <Card className="rows bills">
            {g.list.map((i) => (
              <BillRow key={i.id} i={i} who={who} />
            ))}
          </Card>
        </section>
      ))}
      {n < list.length && <div ref={end} className="more" aria-hidden />}
    </>
  );
}

/** What is paid of it and what is left, one bar. */
function PaidBar({ i }: { i: FeedInvoice }) {
  const { head, lang, t } = useMoney();
  const s = standOf(i, head.today);
  if (s === 'off') return <Pill tone="quiet">{t.cancelledSay}</Pill>;
  if (s === 'free')
    return (
      <>
        <Pill tone="quiet">{i.f ? t.freeSay : t.free}</Pill>
        {i.paid > 0 && (
          <div className="paidbar" data-stand={s}>
            <span className="row">
              <span className="ok">
                {Sign.tick} {fill(t.paidPart, { sum: sum(i.paid) })}
              </span>
            </span>
          </div>
        )}
      </>
    );
  const left = i.due > 0;
  const by = i.by && (s === 'late' ? fill(t.lateBy, { day: shortDay(i.by, lang, head.today), n: count(t.dayCount, daysBetween(i.by, head.today), lang) }) : fill(t.due, { day: shortDay(i.by, lang, head.today) }));
  return (
    <div className="paidbar" data-stand={s}>
      <span className="split" aria-hidden>
        {i.paid > 0 && <i data-tone="ok" style={{ flexGrow: i.paid }} />}
        {left && <i data-tone={s === 'late' ? 'late' : 'wait'} style={{ flexGrow: i.due }} />}
      </span>
      <span className="row">
        {i.paid > 0 && (
          <span className="ok">
            {Sign.tick} {left ? fill(t.paidPart, { sum: sum(i.paid) }) : i.you ? t.paidToYou : i.on ? fill(t.paidOn, { day: shortDay(i.on, lang, head.today) }) : t.paid}
          </span>
        )}
        {left && <span className={s === 'late' ? 'late' : 'wait'}>{fill(t.left, { sum: sum(i.due) })}</span>}
      </span>
      {left && (by || i.here) && <span className={s === 'late' ? 'sub late' : 'sub'}>{by ?? t.carHereSay}</span>}
    </div>
  );
}

export function InvoicePage({ id }: { id: string }) {
  const { bills, all, lang, head, t, fileKey } = useMoney();
  const nav = useNav<Route>();
  const online = useLive((s) => s.online);
  const i = bills?.find((x) => x.id === id);
  const [state, setState] = useState<'making' | 'ready' | 'failed'>('making');
  const [again, setAgain] = useState(false);
  const of = paperKey(i);
  // Its paper is made while he looks: «Share» opens the phone's sheet in the very tap.
  useEffect(() => {
    if (!i) return;
    let alive = true;
    setState(paperNow(id, of) ? 'ready' : 'making');
    paperOf(fileKey, id, of).then(
      () => alive && setState('ready'),
      () => alive && setState('failed'),
    );
    return () => {
      alive = false;
    };
    // (out of touch when it was opened: made once the garage is there again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, of, fileKey, online]);
  const paid = useMemo(() => (i ? all.filter((o) => (o.kind === 'customer' || o.kind === 'refund') && (o.job?.n === i.j || o.paid?.jobs.some((x) => x.n === i.j))) : []), [all, i]);
  if (!i)
    return (
      <>
        <Bar />
        {bills && <Nothing sign={<Pic n="paper" />}>{t.noInvoice}</Nothing>}
      </>
    );
  const share = async () => {
    const now = paperNow(id, of);
    // (not made yet: the phone lets the sheet open only in a tap — he taps once more when it is)
    if (!now) {
      wantPaper(id);
      return setAgain(true);
    }
    setAgain(false);
    if (!(await sharePaper(now.file))) setAgain(true);
  };
  const sections = [...new Set(i.lines.map((l) => l.s ?? ''))];
  return (
    <>
      <Bar title={i.n} />
      <Scroll className="docked">
        <Card className="invoice">
          {i.pic ? (
            <CarPic j={{ pic: i.pic }} size="card" className="wide">
              {i.plate && <Plate p={i.plate} />}
            </CarPic>
          ) : null}
          <div className="who">
            {!i.pic && <CarPic j={i} className="pic88" />}
            <button className="l" disabled={!i.who} onClick={() => nav.open({ p: 'client', id: i.c, who: i.who! })} data-client>
              <b>
                {i.who ?? t.noName}
                {i.who && <span className="chev">{Sign.chev}</span>}
              </b>
              <i>{[i.car, !i.pic && dayText(i.d, lang, head.today)].filter(Boolean).join(' · ')}</i>
              {!i.pic && i.plate && <Plate p={i.plate} />}
            </button>
            {i.pic && <i className="d">{dayText(i.d, lang, head.today)}</i>}
          </div>
          <p className="big">
            <Sum f={i.f} />
            <em>AED</em>
          </p>
          <PaidBar i={i} />
        </Card>
        {sections.map((s) => {
          const rows = i.lines.filter((l) => (l.s ?? '') === s);
          return (
            <section key={s}>
              {sections.length > 1 && <Head right={<Sum f={rows.reduce((n, l) => n + l.f, 0)} />}>{calm(s)}</Head>}
              <Card className="lines">
                {rows.map((l, k) => {
                  // «LABOUR CHARGES: FRONT BRAKE PADS» — its first words, what they are of under them.
                  const [head_, ...rest] = l.w ? l.n.split(/:\s+/) : [l.n];
                  const say = [rest.length ? calm(rest.join(': ')) : '', l.x ? l.x.split(' · ').map(calm).join(' · ') : ''].filter(Boolean).join(' · ');
                  return (
                    <div key={k} className="ln">
                      <span className="l">
                        <b>
                          {calm(head_)}
                          {l.q !== undefined && <em> × {l.q}</em>}
                        </b>
                        {say && <i>{say}</i>}
                      </span>
                      <Sum f={l.f} />
                    </div>
                  );
                })}
                {sections.length === 1 && <Totals i={i} />}
              </Card>
            </section>
          );
        })}
        {sections.length > 1 && (
          <Card className="lines">
            <Totals i={i} />
          </Card>
        )}
        {paid.length > 0 && (
          <>
            <Head>{t.payments_}</Head>
            <Card className="rows" data-payments>
              {paid.map((o) => {
                // (a debt paid for several cars at once: this one's part of it)
                const part = o.paid?.jobs.find((x) => x.n === i.j)?.f ?? o.f;
                return (
                  <Cell
                    key={o.k}
                    pic={<Tile n={wayPic(o.way)} />}
                    k={wayWord(o, lang)}
                    sub={[dayText(o.d, lang, head.today), part < o.f && fill(t.ofSum, { sum: sum(o.f) })].filter(Boolean).join(' · ')}
                    v={<Sum f={part} sign={o.dir === 'in' ? '+' : '−'} tone={o.dir === 'in' ? 'in' : undefined} />}
                    open={() => nav.open({ p: 'op', k: o.k })}
                    data-payment={o.k}
                  />
                );
              })}
            </Card>
          </>
        )}
      </Scroll>
      <div className="dock">
        {again && state !== 'ready' && <p>{state === 'failed' ? t.paperFailed : t.paperMaking}</p>}
        {head.can?.got && i.due > 0 ? (
          <>
            <button className="main" onClick={() => nav.open({ p: 'got', inv: id })} data-got>
              {t.got}
            </button>
            <button className="ic" aria-label={t.openPdf} onClick={() => nav.open({ p: 'paper', id }, { rise: true })} data-open-pdf>
              <span>{Sign.doc}</span>
            </button>
          </>
        ) : (
          <button className="main" onClick={() => nav.open({ p: 'paper', id }, { rise: true })} data-open-pdf>
            {Sign.doc} {t.openPdf}
          </button>
        )}
        <button className="ic" aria-label={t.share} onClick={() => void share()} data-share={state}>
          <span>{Sign.share}</span>
        </button>
      </div>
    </>
  );
}
function Totals({ i }: { i: FeedInvoice }) {
  const { t } = useMoney();
  return (
    <>
      {i.off && (
        <div className="ln small">
          <span className="l">{t.discount}</span>
          <Sum f={i.off} sign="−" />
        </div>
      )}
      <div className="ln small">
        <span className="l">{t.vat}</span>
        <Sum f={i.vat} />
      </div>
    </>
  );
}
