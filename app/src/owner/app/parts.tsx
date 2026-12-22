import { createContext, type CSSProperties, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FeedHead, FeedOp } from '../types';
import { cameIn, daysOf, sideOf, total, wentOut, type Day, type Picked } from '../sums';
import { calm, countWord, dayHead, dayText, jobText, kindWord, monthShort, sum, titleOf, wayWord, wordsOf, type OwnerLang } from '../words';
import { photo } from './net';
import { over, useNav, useOnTop, useRoot } from './stack';
import { count, type Text } from './text';

/* What every screen of the owner's app is made of (v1.109): a sum, a line, an operation, the list by days. */

export type Route =
  | { p: 'home' }
  | { p: 'cash' }
  | { p: 'day'; d: string }
  | { p: 'month'; m?: string; s: 'out' | 'in' | 'you' }
  | { p: 'slice'; title: string; cap?: string; pick: Picked }
  | { p: 'op'; k: string }
  | { p: 'debts' }
  | { p: 'owes'; id: string }
  | { p: 'owed'; id: string }
  | { p: 'find' }
  | { p: 'settings' }
  | { p: 'begin' }
  | { p: 'photo'; ids: string[]; at: number; title: string };

export interface Money {
  head: FeedHead;
  /** The newest first. */
  all: FeedOp[];
  fresh: ReadonlySet<string>;
  lang: OwnerLang;
  t: Text;
  fileKey: string;
}
export const MoneyContext = createContext<Money | null>(null);
export const useMoney = () => useContext(MoneyContext)!;

/* ---------------- Signs ---------------- */

const svg = (d: ReactNode, size = 24, w = 1.8) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
export const Sign = {
  back: svg(<path d="M15 5l-7 7 7 7" />, 24, 2.2),
  chev: svg(<path d="M9 5l7 7-7 7" />, 14, 2.6),
  down: svg(<path d="M6 9l6 6 6-6" />, 16, 2.4),
  find: svg(<path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.3 15.3L20 20" />, 24, 2),
  left: svg(<path d="M14 6l-6 6 6 6" />, 24, 2),
  right: svg(<path d="M10 6l6 6-6 6" />, 24, 2),
  gear: svg(
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2.2" />
      <circle cx="9" cy="17" r="2.2" />
    </>,
    24,
    1.9,
  ),
  /* the three places */
  money: svg(<path d="M4 7h9M17 7h3M4 12h6M15 12h5M4 17h9M16 17h4" />, 26, 2),
  month: svg(<path d="M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4" />, 26, 1.8),
  close: svg(<path d="M6 6l12 12M18 6L6 18" />, 24, 2),
  clear: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="11" fill="currentColor" opacity=".55" />
      <path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  check: svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, 22, 2.2),
  dots: svg(<path d="M5 12h.01M12 12h.01M19 12h.01" />, 24, 3.2),
  dotsUp: svg(<path d="M12 5v.01M12 12v.01M12 19v.01" />, 24, 3.2),
  share: svg(<path d="M12 15V3.5M8 7l4-3.5L16 7M7 11H5.5v9.5h13V11H17" />, 24, 1.8),
  add: svg(<path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM12 8v8M8 12h8" />, 24, 1.8),
  menu: svg(<path d="M5 6h14v5H5zM5 15h14M5 19h9" />, 24, 1.8),
  app: (
    <svg viewBox="112 130 288 252" fill="currentColor" aria-hidden>
      <rect x="112" y="150" width="164" height="36" rx="18" />
      <rect x="340" y="150" width="60" height="36" rx="18" />
      <rect x="112" y="238" width="120" height="36" rx="18" opacity=".55" />
      <rect x="310" y="238" width="90" height="36" rx="18" opacity=".55" />
      <rect x="112" y="326" width="164" height="36" rx="18" />
      <rect x="300" y="326" width="100" height="36" rx="18" />
    </svg>
  ),
};

/* ---------------- Money ---------------- */

/** «1,240.00»: the fils a step quieter. `sign` — '+' or '−'. */
export function Sum({ f, sign = '', tone }: { f: number; sign?: '+' | '−' | ''; tone?: 'in' | 'quiet' | 'late' | 'cut' }) {
  const s = sum(f);
  return (
    <span className="m" data-tone={tone}>
      {f ? sign : ''}
      {s.slice(0, -3)}
      <s>{s.slice(-3)}</s>
    </span>
  );
}
/** An operation's sum: + came in, − went out; what is counted in neither (his own cash, what is not paid yet) — grey, with no sign. `box` — in the cash's own arithmetic every sum has its sign. */
export function OpSum({ o, box }: { o: FeedOp; box?: boolean }) {
  const side = sideOf(o);
  const counted = side === 'in' || side === 'out';
  const sign = o.dir === 'in' ? '+' : o.dir === 'out' ? '−' : '';
  return <Sum f={o.f} sign={counted || box ? sign : ''} tone={side === 'in' ? 'in' : side === 'out' ? undefined : 'quiet'} />;
}

/* ---------------- Lines ---------------- */

export function Bar({ title, mid, right }: { title?: ReactNode; mid?: ReactNode; right?: ReactNode }) {
  const nav = useNav<Route>();
  const root = useRoot();
  const { t } = useMoney();
  return (
    <header className="bar">
      {!root && (
        <button className="ic" aria-label={t.back} onClick={() => nav.back()} data-back>
          {Sign.back}
        </button>
      )}
      <div className="mid">{mid ?? <h1 data-long={(typeof title === 'string' && title.length > 28) || undefined}>{title}</h1>}</div>
      <span className="grow" />
      {right}
    </header>
  );
}

/** What a screen shows, scrolled under its bar (a line under the bar once it moved). */
export function Scroll({ children, onScroll, className = '' }: { children: ReactNode; onScroll?: (y: number) => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onScroll);
  cb.current = onScroll;
  useEffect(() => {
    const el = ref.current!;
    const page = el.closest('.page');
    const on = () => {
      page?.classList.toggle('up', el.scrollTop > 2);
      cb.current?.(el.scrollTop);
    };
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);
  return (
    <div className={`scroll ${className}`} ref={ref}>
      {children}
    </div>
  );
}

export function Hero({ cap, f, sign, tone, name, say, open, side }: { cap?: ReactNode; f: number; sign?: '+' | '−' | ''; tone?: 'in' | 'cut'; name?: ReactNode; say?: ReactNode; open?: () => void; side?: ReactNode }) {
  const inner = (
    <>
      {cap && (
        <span className={open ? 'cap after' : 'cap'}>
          {cap}
          {open && <span className="chev">{Sign.chev}</span>}
        </span>
      )}
      <span className="big">
        <Sum f={f} sign={sign} tone={tone} />
        <em>AED</em>
      </span>
      {name && <span className="name">{name}</span>}
      {say && <span className="say">{say}</span>}
    </>
  );
  if (side)
    return (
      <div className="hero" data-side>
        <div>{inner}</div>
        {side}
      </div>
    );
  return open ? (
    <button className="hero" onClick={open}>
      {inner}
    </button>
  ) : (
    <div className="hero">{inner}</div>
  );
}

/** One fact: its words left, its figure right — all the figures in one column. With a list behind it — it opens (the arrow is by the words). */
export function Line({ k, sub, v, open, kind = '', share, late }: { k: ReactNode; sub?: ReactNode; v?: ReactNode; open?: () => void; kind?: 'whole' | ''; share?: number; late?: boolean }) {
  const inner = (
    <>
      <span className="k">
        <span className={open ? 'after' : undefined}>
          {k}
          {open && <span className="chev">{Sign.chev}</span>}
        </span>
        {sub && <small className={late ? 'late' : undefined}>{sub}</small>}
      </span>
      {v !== undefined && <span className="v">{v}</span>}
      {!!share && share > 0 && <u style={{ transform: `scaleX(${Math.max(share, 0.02)})` }} />}
    </>
  );
  const cls = `line ${kind}`;
  return open ? (
    <button className={cls} onClick={open}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** One fact of an operation: its name, small, and what it is — one under another in two columns. */
export function Fact({ k, v, sub, open }: { k: ReactNode; v: ReactNode; sub?: ReactNode; open?: () => void }) {
  const inner = (
    <>
      <span className="k">{k}</span>
      <span className="v">
        {v}
        {sub && <small>{sub}</small>}
      </span>
      {open && <span className="chev">{Sign.chev}</span>}
    </>
  );
  return open ? (
    <button className="fact" onClick={open}>
      {inner}
    </button>
  ) : (
    <div className="fact">{inner}</div>
  );
}

export function Seg<T extends string>({ value, list, onPick }: { value: T; list: { v: T; name: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="seg" role="tablist" style={{ '--n': list.length } as CSSProperties}>
      <span className="thumb" style={{ transform: `translateX(${list.findIndex((x) => x.v === value) * 100}%)` }} />
      {list.map((x) => (
        <button key={x.v} role="tab" aria-selected={x.v === value} onClick={() => onPick(x.v)} data-seg={x.v}>
          {x.name}
        </button>
      ))}
    </div>
  );
}

/* ---------------- One operation in a list ---------------- */

/** «Toyota Camry · Dubai A 11111»: a plate is not torn in two. */
/** The car and its plate: in one line, or one under another. */
export const Car = ({ j }: { j: { car?: string; plate?: string } }) =>
  j.car && j.plate ? (
    <span className="car">
      <span>
        <span>{j.car} </span>
        <span>{j.plate}</span>
      </span>
    </span>
  ) : (
    <>{j.car ?? j.plate}</>
  );
export const carName = (j?: { car?: string; plate?: string }) => [j?.car, j?.plate?.replace(/ /g, '\u00a0')].filter(Boolean).join(' · ');

/** The line under its first words: for which car, else from whom, else what for. `car` — may be cut, the plate after it never. */
export function underOf(o: FeedOp, head: FeedHead, lang: OwnerLang, title: string): { text?: string; plate?: string } {
  const cat = o.cat ? head.cats[o.cat]?.[lang] : undefined;
  const pick = (...x: (string | undefined | false)[]) => x.find((s) => s && s !== title) || undefined;
  const car = o.job?.car || o.job?.plate ? { text: o.job.car, plate: o.job.plate } : undefined;
  switch (o.kind) {
    case 'count':
      return { text: o.count?.why && calm(o.count.why) };
    case 'from_you':
    case 'to_you':
    case 'move':
    case 'fix':
      return { text: o.note ? calm(o.note) : undefined };
    case 'salary':
    case 'debt_paid':
      return { text: pick(kindWord(o, lang)) };
    case 'refund':
      return { text: car?.plate ? pick(kindWord(o, lang)) : pick([kindWord(o, lang), car?.text].filter(Boolean).join(' · ')), plate: car?.plate };
    case 'customer':
      // (its kind and the plate: with the car's name too it would not fit)
      if (o.pre || o.paid) return { text: car?.plate ? kindWord(o, lang) : [kindWord(o, lang), car?.text].filter(Boolean).join(' · '), plate: car?.plate };
      return car ?? { text: pick(jobText(o), kindWord(o, lang)) };
    default:
      return car ?? { text: pick(o.who, cat, kindWord(o, lang)) };
  }
}

export const OpRow = memo(function OpRow({ o, after }: { o: FeedOp; after?: boolean }) {
  const nav = useNav<Route>();
  const { head, lang, fresh } = useMoney();
  const title = titleOf(o, head.cats, lang);
  const under = underOf(o, head, lang, title);
  const w = wordsOf(lang);
  return (
    <button className="op" onClick={() => nav.open({ p: 'op', k: o.k })} data-op={o.k}>
      <span className="l">
        <b>
          {fresh.has(o.k) && <i className="dot" aria-hidden />}
          {title}
        </b>
        {(under.text || under.plate) && (
          <i className="u">
            {under.text && <span>{under.text}</span>}
            {under.plate && (
              <span className="p">
                {under.text && <span className="d">{' · '}</span>}
                {under.plate}
              </span>
            )}
          </i>
        )}
        {o.was && (
          <i>
            {w.corrected} · {w.was.replace('{what}', wasText({ was: o.was, dir: o.dir }, lang, head.today))}
          </i>
        )}
      </span>
      <span className="r">
        {o.count ? (
          <>
            <Sum f={o.count.actual} tone="quiet" />
            <i className={o.count.diff ? 'late' : undefined}>{countWord(o.count, lang)}</i>
          </>
        ) : (
          <>
            <OpSum o={o} box={after} />
            <i>
              {after && o.after !== undefined ? (
                sum(o.after)
              ) : (
                <>
                  {wayShort(o, lang)}
                  {o.t && (
                    <span className="t">
                      <span className="d">{' · '}</span>
                      {o.t}
                    </span>
                  )}
                </>
              )}
            </i>
          </>
        )}
      </span>
    </button>
  );
});
/** «Cash», «Card», «Transfer»; by his own hands — «By you», «To you». */
export const wayShort = (o: FeedOp, lang: OwnerLang) =>
  o.way === 'you' ? (lang === 'ru' ? (o.dir === 'in' ? 'Вам' : 'Вы') : o.dir === 'in' ? 'To you' : 'By you') : o.way === 'transfer' ? (lang === 'ru' ? 'Перевод' : 'Transfer') : wayWord(o, lang);
export const wasText = ({ was, dir }: { was: NonNullable<FeedOp['was']>; dir: FeedOp['dir'] }, lang: OwnerLang, today: string) =>
  [was.f !== undefined && sum(was.f), was.diff !== undefined && countWord({ diff: was.diff }, lang).toLowerCase(), was.way && wayWord({ way: was.way, dir }, lang), was.d && dayText(was.d, lang, today)].filter(Boolean).join(' · ');

/** The operations by their days; a long list comes as it is scrolled. `months` — each month under its name, with its sums. */
export function Days({ ops, after, link, month, sums }: { ops: readonly FeedOp[]; after?: boolean; link?: boolean; month?: (m: string) => ReactNode; sums?: boolean }) {
  const { head, lang, t } = useMoney();
  const nav = useNav<Route>();
  const days = useMemo(() => daysOf(ops), [ops]);
  const [n, more] = useMore(days);
  return (
    <>
      {days.slice(0, n).map((d, i) => (
        <section key={d.d}>
          {month && i > 0 && days[i - 1].d.slice(0, 7) !== d.d.slice(0, 7) && month(d.d.slice(0, 7))}
          {link ? (
            <button className="day" onClick={() => nav.open({ p: 'day', d: d.d })}>
              <span className="after">
                {dayHead(d.d, lang, head.today)}
                <span className="chev">{Sign.chev}</span>
              </span>
              {after && <em>{t.after}</em>}
              {sums && <DaySums ops={d.ops} />}
            </button>
          ) : (
            <div className="day">
              <span>{dayHead(d.d, lang, head.today)}</span>
              {after && <em>{t.after}</em>}
            </div>
          )}
          <div className="group">
            {d.ops.map((o) => (
              <OpRow key={o.k} o={o} after={after} />
            ))}
          </div>
        </section>
      ))}
      {n < days.length && <div ref={more} className="more" aria-hidden />}
    </>
  );
}
/** What a day brought, beside its name. */
function DaySums({ ops }: { ops: readonly FeedOp[] }) {
  const i = total(ops.filter(cameIn));
  const o = total(ops.filter(wentOut));
  return (
    <em>
      {i > 0 && <span className="in">+{sum(i)}</span>} {o > 0 && <span className="out">−{sum(o)}</span>}
    </em>
  );
}
/** How many days are shown: about forty operations at first, more before the end comes on the screen. */
function useMore(days: readonly Day[]): [number, (el: HTMLElement | null) => void] {
  const upTo = (ops: number, from = 0) => {
    let i = from;
    for (let left = ops; i < days.length && left > 0; i++) left -= days[i].ops.length;
    return i;
  };
  const [n, setN] = useState(() => upTo(40));
  const box = useRef<IntersectionObserver | null>(null);
  const next = useRef(() => {});
  next.current = () => setN((x) => upTo(60, x));
  return [
    Math.max(n, Math.min(1, days.length)),
    (el) => {
      box.current?.disconnect();
      if (!el) return;
      box.current = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && next.current(), { root: el.closest('.scroll'), rootMargin: '1200px' });
      box.current.observe(el);
    },
  ];
}

export const nOps = (n: number, t: Text, lang: OwnerLang) => count(t.ops, n, lang);
export const monthName = (m: string, lang: OwnerLang, today: string) => monthShort(m, lang, today);

/* ---------------- A choice from below ---------------- */

export interface Choice {
  v: string;
  name: string;
  on?: boolean;
}
export function Choose({ title, list, onPick, onClose }: { title: string; list: Choice[]; onPick: (v: string) => void; onClose: () => void }) {
  const { t } = useMoney();
  const box = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLButtonElement>(null);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const top = useOnTop();
  useLayoutEffect(() => {
    if (still) return;
    box.current!.animate([{ transform: 'translate3d(0,100%,0)' }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.32,.72,0,1)' });
    dim.current!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }, [still]);
  const close = (then?: () => void) => {
    then?.();
    if (still) return onClose();
    dim.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
    box.current!.animate([{ transform: 'none' }, { transform: 'translate3d(0,100%,0)' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }).finished.then(onClose, onClose);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    };
    addEventListener('keydown', key, true);
    // The phone's «Back» closes it, not the screen under it.
    const mine = () => close();
    over.close = mine;
    (box.current?.querySelector('[aria-checked=true]') as HTMLElement | null)?.scrollIntoView({ block: 'center' });
    return () => {
      removeEventListener('keydown', key, true);
      if (over.close === mine) over.close = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A notification opened something over it: it goes with its screen.
  useEffect(() => {
    if (!top) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top]);
  return createPortal(
    <div className="sheet" role="dialog" aria-modal aria-label={title}>
      <button className="dim" ref={dim} aria-label={t.close} onClick={() => close()} />
      <div className="box" ref={box}>
        <span className="grab" />
        <p className="t">{title}</p>
        <div className="items" role="radiogroup">
          {list.map((c) => (
            <button key={c.v} className="line" role="radio" aria-checked={!!c.on} onClick={() => close(() => onPick(c.v))}>
              <span className="k">{c.name}</span>
              {c.on && <span className="v">{Sign.check}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.getElementById('app')!,
  );
}

/* ---------------- Photos ---------------- */

/** A photo of a paper: the middle size, the small one under it while it comes; not there yet — nothing is said, it comes later. */
export function Photo({ id, size = 'card', className }: { id: string; size?: 'thumb' | 'card' | 'blob'; className?: string }) {
  const { fileKey } = useMoney();
  const [got, setGot] = useState<{ id: string; u: string }>();
  const src = got?.id === id ? got.u : undefined;
  const top = useOnTop();
  useEffect(() => {
    let alive = true;
    // (the small one only where nothing is shown yet: closer to a paper, its sharp one stays until the whole one is here)
    if (size !== 'thumb') photo(fileKey, id, 'thumb').then((u) => alive && setGot((had) => (had?.id === id ? had : { id, u })), () => undefined);
    photo(fileKey, id, size).then(
      (u) => {
        if (!alive) return;
        const i = new Image();
        i.src = u;
        const put = () => alive && setGot({ id, u });
        i.decode().then(put, put);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
    // (asked again when he is back on the screen: it may have come meanwhile)
  }, [fileKey, id, size, top]);
  return src ? <img src={src} alt="" className={className} draggable={false} /> : <span className={className} data-wait />;
}
