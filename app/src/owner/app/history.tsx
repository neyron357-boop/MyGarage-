import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { byPurpose, names, pick, purposeName, sideOf, type Picked, type Side } from '../sums';
import { lookOfPurpose } from '../looks';
import type { Way } from '../types';
import { dayText, fill, wordsOf } from '../words';
import { Avatar, Chip, Choose, Days, Head, monthName, Nothing, Pic, Scroll, SIDE_NAME, SIDES, SideTiles, Sign, Tile, useMoney, wayPic, type Choice, type Route } from './parts';
import { useNav, useOnTop } from './stack';

/* Everything that happened (v1.112): by its days, the newest first; a word typed, a sign tapped — only that, its sums over it. */

type Pop = 'when' | 'way' | 'cat' | 'who' | 'kind';
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The field a list is searched with. */
export function Search({ value, onChange, label, inputRef }: { value: string; onChange: (v: string) => void; label: string; inputRef?: React.RefObject<HTMLInputElement> }) {
  const { t } = useMoney();
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  const top = useOnTop();
  // Away from here: the keyboard goes.
  useEffect(() => void (!top && input.current?.blur()), [top, input]);
  return (
    <label className="field">
      {Sign.find}
      <input ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={label} aria-label={t.search} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {value && (
        <button aria-label={t.clear} onClick={(e) => (e.preventDefault(), onChange(''), input.current?.focus())}>
          {Sign.clear}
        </button>
      )}
    </label>
  );
}

export function History() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const [q, setQ] = useState('');
  const [f, setF] = useState<{ side?: Side; way?: Way; cat?: string; who?: string; when?: string }>({});
  const [pop, setPop] = useState<Pop>();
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
  const w = wordsOf(lang);
  const wayName = (x: Way) => (x === 'you' ? t.you : w.way[x]);
  const whens = [
    { v: 'today', name: w.today },
    { v: 'yesterday', name: w.yesterday },
    { v: 'week', name: t.week },
    ...head.months.map((x) => ({ v: x.m, name: monthName(x.m, lang, head.today) })),
  ];
  const put = (x: Partial<typeof f>) => setF((had) => Object.fromEntries(Object.entries({ ...had, ...x }).filter(([, v]) => v !== undefined)) as typeof f);
  const clear = () => {
    setQ('');
    setF({});
  };
  const other = f.side && f.side !== 'in' && f.side !== 'out' ? t[SIDE_NAME[f.side as (typeof SIDES)[number]]] : undefined;
  const list = (id: Pop): Choice[] => {
    const any = { v: '', name: t.any, on: (id === 'kind' ? other : f[id]) === undefined };
    const of = (l: Choice[]) => [any, ...l.map((x) => ({ ...x, on: x.v === (id === 'kind' ? f.side : f[id]) }))];
    if (id === 'when') return of(whens);
    if (id === 'way') return of((['cash', 'card', 'transfer', 'cheque', 'you', 'credit'] as Way[]).filter((x) => all.some((o) => o.way === x)).map((x) => ({ v: x, name: wayName(x), pic: <Tile n={wayPic(x)} /> })));
    if (id === 'cat') return of(byPurpose(all.filter((o) => ['out', 'credit'].includes(sideOf(o))), head.cats, lang).map((p) => ({ v: p.key, name: p.name, pic: <Tile look={lookOfPurpose(p.key, head.cats)} /> })));
    if (id === 'kind') return of((['fromYou', 'toYou', 'credit'] as const).filter((s) => all.some((o) => sideOf(o) === s)).map((s) => ({ v: s, name: t[s], pic: <Tile n={s === 'credit' ? 'credit' : 'you'} /> })));
    return of(names(all).map((n) => ({ v: n, name: n, pic: <Avatar name={n} /> })));
  };
  const name = query.trim() || other || (f.side ? t[f.side as 'in'] : '') || (f.cat !== undefined ? purposeName(f.cat, head.cats, lang) : '') || (f.way && wayName(f.way)) || f.who || whens.find((x) => x.v === f.when)?.name || t.tabHistory;
  const first = all[all.length - 1];
  return (
    <div className="fillpage history" ref={page}>
      <header className="bar" data-root>
        <Search value={q} onChange={setQ} label={t.find} />
      </header>
      <div className="chips" role="group">
        <Chip on={!on} onClick={clear} data-clear>
          {t.all}
        </Chip>
        <Chip on={f.side === 'in'} sign={<Pic n="in" />} onClick={() => put({ side: f.side === 'in' ? undefined : 'in' })} data-chip="in">
          {t.inShort}
        </Chip>
        <Chip on={f.side === 'out'} sign={<Pic n="out" />} onClick={() => put({ side: f.side === 'out' ? undefined : 'out' })} data-chip="out">
          {t.outShort}
        </Chip>
        <Chip on={!!f.when} sign={Sign.calendar} onClick={() => setPop('when')} data-chip="when">
          {whens.find((x) => x.v === f.when)?.name ?? t.when}
        </Chip>
        <Chip on={f.cat !== undefined} sign={<Pic n={f.cat !== undefined ? lookOfPurpose(f.cat, head.cats).sign : 'tag'} />} onClick={() => setPop('cat')} data-chip="cat">
          {f.cat !== undefined ? purposeName(f.cat, head.cats, lang) : t.what}
        </Chip>
        <Chip on={!!f.way} sign={<Pic n={f.way ? wayPic(f.way) : 'card'} />} onClick={() => setPop('way')} data-chip="way">
          {f.way ? wayName(f.way) : t.how}
        </Chip>
        <Chip on={!!f.who} sign={<Pic n="person" />} onClick={() => setPop('who')} data-chip="who">
          {f.who ?? t.who}
        </Chip>
        {all.some((o) => ['fromYou', 'toYou', 'credit'].includes(sideOf(o))) && (
          <Chip on={!!other} sign={<Pic n="you" />} onClick={() => setPop('kind')} data-chip="kind">
            {other ?? t.other}
          </Chip>
        )}
      </div>
      <Scroll>
        {!all.length ? (
          <Nothing sign={<Pic n="cash" />}>{t.nothing}</Nothing>
        ) : !ops.length ? (
          <Nothing
            sign={Sign.find}
            more={
              <button className="main small" onClick={clear}>
                {t.showAll}
              </button>
            }
          >
            {t.none}
          </Nothing>
        ) : (
          <>
            {on && <SideTiles ops={ops} p={picked} title={name} />}
            <Days
              ops={ops}
              link={!on}
              sums={!on}
              month={(m) => (
                <Head open={() => nav.open({ p: 'month', m })} data-month={m}>
                  {monthName(m, lang, head.today)}
                </Head>
              )}
            />
            {!on && first && <p className="end">{fill(t.begins, { day: dayText(first.d, lang, head.today) })}</p>}
          </>
        )}
      </Scroll>
      {pop && (
        <Choose
          title={{ when: t.when, way: t.how, cat: t.what, who: t.who, kind: t.other }[pop]}
          list={list(pop)}
          onPick={(v) => put(pop === 'kind' ? { side: (v || undefined) as Side | undefined } : { [pop]: v || undefined })}
          onClose={() => setPop(undefined)}
        />
      )}
    </div>
  );
}
