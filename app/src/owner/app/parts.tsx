import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FeedHead, FeedInvoice, FeedJob, FeedOp } from '../types';
import { invoiceSums, standOf, type Stand } from '../invoices';
import { initials, isCompany, lookOf, type Hue, type Look } from '../looks';
import { cameIn, daysOf, sideOf, total, wentOut, type Day, type Picked, type Side } from '../sums';
import { calm, countWord, dayHead, dayText, fill, jobText, kindWord, monthShort, sum, titleOf, wayWas, wayWord, wordsOf, type OwnerLang } from '../words';
import { Pic, Sign, type PicName } from './icons';
import { NoFile, modelNow, modelPhoto, photo, photoNow, type Size } from './net';
import { useLive } from './live';
import { over, useNav, useOnTop, useRoot } from './stack';
import { still as calmly } from './motion';
import { project, springPath, translateYNow, Velocity } from '../../ui/fling';
import { count, type Text } from './text';

export { Pic, Sign, type PicName } from './icons';

/*
 * What every screen of the owner's app is made of (v1.109; v1.112 — made anew: «кажется, что это не приложение, а какой-то документ
 * открыл»): white cards on the phone's grey, a car by its photo, a person by the initials, what money was for by a sign of its own
 * colour, how a thing stands by a coloured word. Words only where a picture does not say it.
 */

export type Route =
  | { p: 'home' }
  | { p: 'cash' }
  | { p: 'day'; d: string }
  | { p: 'month'; m?: string; s?: 'out' | 'in' }
  | { p: 'slice'; title: string; cap?: string; pick: Picked }
  | { p: 'op'; k: string }
  | { p: 'debts' }
  | { p: 'client'; id?: string; who: string }
  | { p: 'owed'; id: string }
  | { p: 'history' }
  | { p: 'invoices'; m?: string }
  | { p: 'invoice'; id: string }
  | { p: 'paper'; id: string }
  | { p: 'got'; inv?: string; c?: string }
  | { p: 'receipts'; m?: string }
  | { p: 'settings' }
  | { p: 'begin' }
  | { p: 'photo'; ids: string[]; at: number; titles: string[] };

export interface Money {
  head: FeedHead;
  /** The newest first. */
  all: FeedOp[];
  /** The invoices, the newest first; none — a garage's server from before them. */
  bills?: FeedInvoice[];
  fresh: ReadonlySet<string>;
  lang: OwnerLang;
  t: Text;
  fileKey: string;
}
export const MoneyContext = createContext<Money | null>(null);
export const useMoney = () => useContext(MoneyContext)!;

/* ---------------- Money ---------------- */

/** «1,240.00»: the fils a step quieter. `sign` — '+' or '−'. */
export function Sum({ f, sign = '', tone }: { f: number; sign?: '+' | '−' | ''; tone?: 'in' | 'quiet' | 'late' }) {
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

/* ---------------- The screen ---------------- */

export function Bar({ title, right }: { title?: ReactNode; right?: ReactNode }) {
  const nav = useNav<Route>();
  const root = useRoot();
  const { t } = useMoney();
  return (
    <header className="bar" data-root={root || undefined}>
      {!root && (
        <button className="ic" aria-label={t.back} onClick={() => nav.back()} data-back>
          <span>{Sign.back}</span>
        </button>
      )}
      <h1 data-long={(typeof title === 'string' && title.length > 24) || undefined}>{title}</h1>
      <span className="end">{right}</span>
    </header>
  );
}
export const RoundButton = ({ sign, name, onClick, ...rest }: { sign: ReactNode; name: string; onClick: () => void } & Record<`data-${string}`, unknown>) => (
  <button className="ic" aria-label={name} onClick={onClick} {...rest}>
    <span>{sign}</span>
  </button>
);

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

/** A white card; it opens something — the whole of it is the button. */
export function Card({ children, open, className = '', style, name, ...rest }: { children: ReactNode; open?: () => void; className?: string; style?: CSSProperties; name?: string } & Record<`data-${string}`, unknown>) {
  const cls = `card ${className}`;
  return open ? (
    <button className={cls} style={style} onClick={open} aria-label={name} {...rest}>
      {children}
    </button>
  ) : (
    <div className={cls} style={style} {...rest}>
      {children}
    </div>
  );
}
/** A section's name over its card, what is on its right; with a place behind it — it opens. */
export function Head({ children, right, open, ...rest }: { children: ReactNode; right?: ReactNode; open?: () => void } & Record<`data-${string}`, unknown>) {
  const inner = (
    <>
      <span className="h">
        {children}
        {open && <span className="chev">{Sign.chev}</span>}
      </span>
      {right}
    </>
  );
  return open ? (
    <button className="head" onClick={open} {...rest}>
      {inner}
    </button>
  ) : (
    <div className="head" {...rest}>
      {inner}
    </div>
  );
}

/** The figure a screen is about, in the middle: what it is by a picture over it, by a word under it. */
export function Hero({ pic, f, sign, tone, name, say, children }: { pic?: ReactNode; f: number; sign?: '+' | '−' | ''; tone?: 'in'; name?: ReactNode; say?: ReactNode; children?: ReactNode }) {
  return (
    <div className="hero">
      {pic}
      <p className="big">
        <Sum f={f} sign={sign} tone={tone} />
        <em>AED</em>
      </p>
      {name && <p className="name">{name}</p>}
      {say && <p className="say">{say}</p>}
      {children}
    </div>
  );
}

/* ---------------- Pictures ---------------- */

export const Tile = ({ look, n, hue, className = '' }: { look?: Look; n?: PicName; hue?: Hue; className?: string }) => (
  <span className={`tile ${className}`} data-hue={look?.hue ?? hue ?? 'grey'}>
    <Pic n={(n ?? look?.sign)!} />
  </span>
);
/** A person — a circle, a company — a square; grey: a colour here says how a thing stands. */
export const Avatar = ({ name, className = '' }: { name: string; className?: string }) => (
  <span className={`avatar ${className}`} data-company={isCompany(name) || undefined} aria-hidden>
    {initials(name) || <Pic n="person" />}
  </span>
);

/** Near the screen (it is worth bringing). */
function useNear(ref: { current: HTMLElement | null }, skip: boolean): boolean {
  const [near, setNear] = useState(skip);
  const top = useOnTop();
  useEffect(() => {
    if (near || !top) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setNear(true), io.disconnect()), { root: ref.current!.closest('.scroll'), rootMargin: '500px' });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [near, top, ref]);
  return near;
}
/** For what did not come: another number each time the garage has answered since — it is asked for again then. */
const useAgain = (missed: boolean) => useLive((s) => (missed && s.online ? (s.asOf ?? 0) : 0));

/** A car: its own photo of that visit; never photographed — its model's; no model known — a sign. */
export function CarPic({ j, size = 'thumb', className = '', children }: { j?: Pick<FeedJob, 'pic' | 'model'>; size?: Size; className?: string; children?: ReactNode }) {
  const { fileKey } = useMoney();
  const { pic, model } = j ?? {};
  const [got, setGot] = useState<{ u: string; own: boolean } | undefined>(() => {
    const own = pic && (photoNow(pic, size) ?? photoNow(pic, 'thumb'));
    const u = own || (!pic && model && modelNow(model));
    return u ? { u, own: !!own } : undefined;
  });
  const [none, setNone] = useState(!pic && !model);
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNear(ref, !!got || none);
  // (not brought — the garage away, no internet: asked for again when the garage has answered; its model stands in for it meanwhile)
  const [later, setLater] = useState(false);
  const again = useAgain(later);
  useEffect(() => {
    if (!near || (!pic && !model)) return;
    let alive = true;
    const own = (u: string) => {
      if (!alive) return;
      setLater(false);
      setGot((had) => (had?.own && had.u === u ? had : { u, own: true }));
    };
    const missed = (e?: unknown) => alive && !(e instanceof NoFile) && setLater(true);
    const byModel = () =>
      model
        ? modelPhoto(model).then(
            (u) => alive && setGot((had) => had ?? { u, own: false }),
            (e) => (alive && setNone(true), missed(e)),
          )
        : void (alive && setNone(true));
    if (!pic) void byModel();
    else {
      if (size !== 'thumb' && !photoNow(pic, size)) photo(fileKey, pic, 'thumb').then((u) => alive && setGot((had) => (had?.own ? had : { u, own: true })), () => undefined);
      photo(fileKey, pic, size).then(own, (e) => (missed(e), alive && !photoNow(pic, 'thumb') && byModel()));
    }
    return () => {
      alive = false;
    };
  }, [near, pic, model, size, fileKey, again]);
  return (
    <span className={`carpic ${className}`} ref={ref} data-none={(none && !got) || undefined}>
      {got ? <img src={got.u} alt="" draggable={false} /> : none ? <span className="ph">{Sign.car}</span> : null}
      {children}
    </span>
  );
}

const EMIRATES = /^(Dubai|Abu Dhabi|Sharjah|Ajman|Umm Al Quwain|Ras Al Khaimah|Fujairah)\s+(.+)$/i;
/** «Dubai L 49470» as it is on the car. */
export function Plate({ p }: { p: string }) {
  const m = EMIRATES.exec(p);
  return (
    <span className="plate">
      {m && <small>{m[1]}</small>}
      {m ? m[2] : p}
    </span>
  );
}
/** Without its emirate, where there is little room. */
export const shortPlate = (p: string) => EMIRATES.exec(p)?.[2] ?? p;

/* ---------------- How a thing stands ---------------- */

export const Pill = ({ tone, sign, children }: { tone: 'ok' | 'wait' | 'late' | 'quiet'; sign?: ReactNode; children: ReactNode }) => (
  <span className="pill" data-tone={tone}>
    {sign}
    <span>{children}</span>
  </span>
);
export const TONE: Record<Stand, 'ok' | 'wait' | 'late' | 'quiet'> = { paid: 'ok', part: 'wait', due: 'wait', late: 'late', open: 'wait', free: 'quiet', off: 'quiet' };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** «25 Dec»: a day in little room. */
// (another year is said only of a day far off: «Due 15 Jan», said in December, is the next one)
export const shortDay = (d: string, lang: OwnerLang, today: string) => dayText(d, lang, Math.abs(daysBetween(d, today)) < 200 ? d : today).replace(/^(\d+) (\p{L}{3})\p{L}*/u, '$1\u00a0$2');
/** «Paid», «1,064.50 left», «Due 25 Dec», «Late since 22 Dec». */
export function StandPill({ i }: { i: FeedInvoice }) {
  const { head, lang, t } = useMoney();
  const s = standOf(i, head.today);
  const say = {
    paid: t.paid,
    part: fill(t.left, { sum: sum(i.due) }),
    due: fill(t.due, { day: i.by ? shortDay(i.by, lang, head.today) : '' }),
    late: fill(t.lateSince, { day: i.by ? shortDay(i.by, lang, head.today) : '' }),
    open: i.here ? t.carHere : t.notPaid,
    free: t.free,
    off: t.cancelled,
  }[s];
  return (
    <Pill tone={TONE[s]} sign={s === 'paid' ? Sign.tick : s === 'late' ? Sign.clock : undefined}>
      {say}
    </Pill>
  );
}

/* ---------------- Rows ---------------- */

/** One thing: its picture, its words, its figure. */
export function Cell({ pic, k, sub, v, vsub, open, late, ...rest }: { pic?: ReactNode; k: ReactNode; sub?: ReactNode; v?: ReactNode; vsub?: ReactNode; open?: () => void; late?: boolean } & Record<`data-${string}`, unknown>) {
  const inner = (
    <>
      {pic}
      <span className="l">
        <b>{k}</b>
        {sub && <i className={late ? 'late' : undefined}>{sub}</i>}
      </span>
      {(v !== undefined || vsub) && (
        <span className="r">
          {v}
          {vsub && <i>{vsub}</i>}
        </span>
      )}
      {open && <span className="chev">{Sign.chev}</span>}
    </>
  );
  return open ? (
    <button className="cell" onClick={open} {...rest}>
      {inner}
    </button>
  ) : (
    <div className="cell" {...rest}>
      {inner}
    </div>
  );
}

const WAY_PIC: Record<FeedOp['way'], PicName> = { cash: 'cash', card: 'card', transfer: 'transfer', cheque: 'cheque', you: 'you', credit: 'credit' };
export const WaySign = ({ way }: { way: FeedOp['way'] }) => <Pic n={WAY_PIC[way]} />;
export const wayPic = (way: FeedOp['way']) => WAY_PIC[way];

/** The app's own icon, as the phone shows it. */
export const AppIcon = () => <span className="appicon">{Sign.app}</span>;
/** A notification as it stands on a locked phone. */
export const Push = ({ title, body, when }: { title: string; body: string; when?: string }) => (
  <div className="push" aria-hidden>
    <AppIcon />
    <span className="c">
      <b>
        {title}
        <em>{when}</em>
      </b>
      <p>{body}</p>
    </span>
  </div>
);

/** The line under its first words: for which car, else from whom, else what for. */
export function underOf(o: FeedOp, head: FeedHead, lang: OwnerLang, title: string): string | undefined {
  const cat = o.cat ? head.cats[o.cat]?.[lang] : undefined;
  const first = (...x: (string | undefined | false)[]) => x.find((s) => s && s.toLowerCase() !== title.toLowerCase()) || undefined;
  const car = o.job && (o.job.car || o.job.plate) ? [o.job.car, o.job.plate && shortPlate(o.job.plate)].filter(Boolean).join(' · ') : undefined;
  switch (o.kind) {
    case 'count':
      return o.count?.why && calm(o.count.why);
    case 'from_you':
    case 'to_you':
    case 'move':
    case 'fix':
      return o.note ? calm(o.note) : undefined;
    case 'salary':
    case 'debt_paid':
    case 'refund':
      return first(kindWord(o, lang));
    case 'customer':
      return o.pre || o.paid ? first(kindWord(o, lang), car) : first(car, jobText(o), kindWord(o, lang));
    default:
      return first(car, o.who, cat, kindWord(o, lang));
  }
}
/** What stands for an operation: the car it was for; a person or a company; else the sign of what it was. */
export function OpPic({ o }: { o: FeedOp }) {
  const { head } = useMoney();
  if (o.job && (o.job.pic || o.job.model)) return <CarPic j={o.job} className="pic88" />;
  if ((o.kind === 'salary' || sideOf(o) === 'in') && o.who) return <Avatar name={o.who} className="pic88" />;
  return <Tile look={lookOf(o, head.cats)} className="pic88" />;
}

export const OpRow = memo(function OpRow({ o, after, dated }: { o: FeedOp; after?: boolean; dated?: boolean }) {
  const nav = useNav<Route>();
  const { head, lang, fresh } = useMoney();
  const title = titleOf(o, head.cats, lang);
  const under = underOf(o, head, lang, title);
  const when = [dated && o.d !== head.today ? shortHead(o.d, lang, head.today) : undefined, o.t].filter(Boolean).join(', ');
  return (
    <button className="cell op" onClick={() => nav.open({ p: 'op', k: o.k })} data-op={o.k}>
      <OpPic o={o} />
      <span className="l">
        <span className="row">
          <b>
            {fresh.has(o.k) && <u className="dot" aria-hidden />}
            {title}
          </b>
          {o.count ? <Sum f={o.count.actual} tone="quiet" /> : <OpSum o={o} box={after} />}
        </span>
        <span className="row low">
          <span className="l">
            {o.job?.car && o.job.plate && under?.startsWith(o.job.car) ? (
              <i className="car">
                <span>{o.job.car}</span>
                <span>{shortPlate(o.job.plate)}</span>
              </i>
            ) : (
              under && <i className="u">{under}</i>
            )}
            {o.count ? (
              <i className={o.count.diff ? 'when late' : 'when ok'}>
                {!o.count.diff && Sign.tick}
                {countWord(o.count, lang)}
              </i>
            ) : (
              <i className="when">
                {/* (nothing was paid: said in a word — a clock beside a time says nothing) */}
                {o.way === 'credit' ? <span>{wayWord(o, lang)},</span> : <WaySign way={o.way} />}
                {when}
                {o.way !== 'credit' && <span className="sr">{wayWord(o, lang)}</span>}
              </i>
            )}
            {o.was && (
              <i className="when was">
                <Pic n="pencil" />
                {wasText({ was: o.was, dir: o.dir }, lang, head.today)}
              </i>
            )}
          </span>
          {after && o.after !== undefined && !o.count ? <i className="after">= {sum(o.after)}</i> : o.count ? <i className="after">{when}</i> : o.pics ? <PaperThumb id={o.pics[0]} n={o.pics.length} /> : null}
        </span>
      </span>
    </button>
  );
});
/** A paper's small picture, asked for when it comes near the screen (a month has a hundred of them). */
function useThumb(id: string) {
  const { fileKey } = useMoney();
  const [src, setSrc] = useState(() => photoNow(id, 'thumb'));
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNear(ref, !!src);
  const [later, setLater] = useState(false);
  const again = useAgain(later);
  useEffect(() => {
    if (!near || src) return;
    let alive = true;
    photo(fileKey, id, 'thumb').then((u) => alive && setSrc(u), (e) => alive && !(e instanceof NoFile) && setLater(true));
    return () => {
      alive = false;
    };
  }, [near, src, id, fileKey, again]);
  return { src, ref };
}
/** The paper itself, small: there is one, and it opens with the operation. */
function PaperThumb({ id, n }: { id: string; n: number }) {
  const { src, ref } = useThumb(id);
  return (
    <span className="paperlet" ref={ref} data-many={n > 1 || undefined}>
      {src ? <img src={src} alt="" draggable={false} /> : <Pic n="receipt" />}
    </span>
  );
}
/** The same among the month's papers. */
export function PaperPic({ id }: { id: string }) {
  const { src, ref } = useThumb(id);
  return (
    <span className="pagepic" ref={ref}>
      {src ? <img src={src} alt="" draggable={false} /> : <Pic n="receipt" />}
    </span>
  );
}
/** «Yesterday», «Mon 21», «17 Nov»: a day in little room. */
export const shortHead = (d: string, lang: OwnerLang, today: string) => {
  const n = daysBetween(d, today);
  if (n < 2) return dayHead(d, lang, today);
  if (n < 7) return `${weekday(d, lang)} ${Number(d.slice(8))}`;
  return shortDay(d, lang, today);
};
export const weekday = (d: string, lang: OwnerLang) => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
export const wasText = ({ was, dir }: { was: NonNullable<FeedOp['was']>; dir: FeedOp['dir'] }, lang: OwnerLang, today: string) =>
  fill(wordsOf(lang).was, { what: [was.f !== undefined && sum(was.f), was.diff !== undefined && countWord({ diff: was.diff }, lang).toLowerCase(), was.way && wayWas({ way: was.way, dir }, lang), was.d && dayText(was.d, lang, today)].filter(Boolean).join(', ') });

/** The operations by their days; a long list comes as it is scrolled. `link` — a day opens; `sums` — what it brought beside its name. */
export function Days({ ops, after, link, sums, month }: { ops: readonly FeedOp[]; after?: boolean; link?: boolean; sums?: boolean; month?: (m: string) => ReactNode }) {
  const { head, lang } = useMoney();
  const nav = useNav<Route>();
  const days = useMemo(() => daysOf(ops), [ops]);
  const [n, more] = useMore(days);
  return (
    <>
      {days.slice(0, n).map((d, i) => (
        <section key={d.d}>
          {month && i > 0 && days[i - 1].d.slice(0, 7) !== d.d.slice(0, 7) && month(d.d.slice(0, 7))}
          <Head open={link ? () => nav.open({ p: 'day', d: d.d }) : undefined} right={sums && <DaySums ops={d.ops} />} data-day={d.d}>
            {dayHead(d.d, lang, head.today)}
          </Head>
          <Card className="rows">
            {d.ops.map((o) => (
              <OpRow key={o.k} o={o} after={after} />
            ))}
          </Card>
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
    <span className="sums">
      {i > 0 && <Sum f={i} sign="+" tone="in" />} {o > 0 && <Sum f={o} sign="−" />}
    </span>
  );
}
/** How many days are shown: about thirty operations at first, more before the end comes on the screen. */
function useMore(days: readonly Day[]): [number, (el: HTMLElement | null) => void] {
  const upTo = (ops: number, from = 0) => {
    let i = from;
    for (let left = ops; i < days.length && left > 0; i++) left -= days[i].ops.length;
    return i;
  };
  const [n, setN] = useState(() => upTo(30));
  const next = useRef(() => {});
  next.current = () => setN((x) => upTo(50, x));
  return [Math.max(n, Math.min(1, days.length)), useEnd(() => next.current())];
}
/** Its end comes near the screen: `on` is called. */
export function useEnd(on: () => void): (el: HTMLElement | null) => void {
  const box = useRef<IntersectionObserver | null>(null);
  const cb = useRef(on);
  cb.current = on;
  return (el) => {
    box.current?.disconnect();
    if (!el) return;
    box.current = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && cb.current(), { root: el.closest('.scroll'), rootMargin: '1200px' });
    box.current.observe(el);
  };
}

/** An invoice in a list: the car, whose it is, how it stands. */
export const BillRow = memo(function BillRow({ i, who = true }: { i: FeedInvoice; who?: boolean }) {
  const nav = useNav<Route>();
  const { head, lang, t } = useMoney();
  const car = (
    <span className="car">
      <span>{i.car ?? t.noName}</span>
      {i.plate && <span>{shortPlate(i.plate)}</span>}
    </span>
  );
  return (
    <button className="cell bill" onClick={() => nav.open({ p: 'invoice', id: i.id })} data-bill={i.j} data-off={i.st === 'off' || undefined}>
      <CarPic j={i} className="pic88">
        <span className="no">{i.j}</span>
      </CarPic>
      <span className="l">
        <b>{who ? (i.who ?? t.noName) : car}</b>
        <span className="row">
          <i>{who ? car : i.n}</i>
          <i className="d">{shortHead(i.d, lang, head.today)}</i>
        </span>
        <span className="row">
          <StandPill i={i} />
          <Sum f={i.f} />
        </span>
      </span>
    </button>
  );
});
const ORDER: Stand[] = ['late', 'due', 'open', 'part', 'paid', 'free', 'off'];
const MANY_STROKES = 36;
/** How the invoices of a list stand, one stroke each: red late, orange to pay — taller —, green paid. */
export function Strokes({ list, today }: { list: readonly FeedInvoice[]; today: string }) {
  const { t } = useMoney();
  const s = invoiceSums(list);
  const say = [`${t.paid} ${s.paid}`, `${t.unpaid} ${s.unpaid}`, s.free && `${t.free} ${s.free}`].filter(Boolean).join(', ');
  // (a busy month, all the months: a stroke for each would run out of the card — one bar, by how many)
  if (s.n > MANY_STROKES) {
    const n = new Map<string, number>();
    for (const i of list) if (i.st !== 'off') n.set(TONE[standOf(i, today)], (n.get(TONE[standOf(i, today)]) ?? 0) + 1);
    return (
      <span className="split" role="img" aria-label={say}>
        {['late', 'wait', 'ok', 'quiet'].flatMap((k) => (n.has(k) ? [<i key={k} data-tone={k} style={{ flexGrow: n.get(k) }} />] : []))}
      </span>
    );
  }
  return (
    <span className="strokes" role="img" aria-label={say}>
      {list
        .filter((i) => i.st !== 'off')
        .sort((a, b) => ORDER.indexOf(standOf(a, today)) - ORDER.indexOf(standOf(b, today)))
        .map((i) => (
          <i key={i.id} data-tone={TONE[standOf(i, today)]} style={i.st === 'part' ? ({ '--paid': `${Math.round((100 * i.paid) / i.f)}%` } as CSSProperties) : undefined} />
        ))}
    </span>
  );
}

export const nOps = (n: number, t: Text, lang: OwnerLang) => count(t.ops, n, lang);
export const monthName = (m: string, lang: OwnerLang, today: string) => monthShort(m, lang, today);
/** The same after other words: «Чеки, декабрь». */
export const monthIn = (m: string, lang: OwnerLang, today: string) => (lang === 'ru' ? monthName(m, lang, today).toLowerCase() : monthName(m, lang, today));

export function Chip({ on, sign, children, onClick, ...rest }: { on?: boolean; sign?: ReactNode; children?: ReactNode; onClick: () => void } & Record<`data-${string}`, unknown>) {
  return (
    <button className="chip" data-on={on || undefined} aria-pressed={!!on} onClick={onClick} {...rest}>
      <span>
        {sign}
        {children}
      </span>
    </button>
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
export const Nothing = ({ sign, children, more }: { sign: ReactNode; children: ReactNode; more?: ReactNode }) => (
  <div className="none">
    <span className="tile big">{sign}</span>
    <b>{children}</b>
    {more}
  </div>
);

/* ---------------- A choice from below ---------------- */

export interface Choice {
  v: string;
  name: string;
  on?: boolean;
  pic?: ReactNode;
  say?: ReactNode;
}
export function Choose({ title, list, onPick, onClose }: { title: string; list: Choice[]; onPick: (v: string) => void; onClose: () => void }) {
  const { t } = useMoney();
  const box = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLButtonElement>(null);
  const still = calmly();
  const top = useOnTop();
  const moves = useRef<Animation[]>([]);
  const clock = useRef<ReturnType<typeof setTimeout>>();
  const gone = useRef(false);
  const done = useRef(onClose);
  done.current = onClose;
  /** The sheet `y` below its place. */
  const stand = (y: number) => {
    const b = box.current!;
    b.style.transform = y ? `translate3d(0,${y}px,0)` : '';
    dim.current!.style.opacity = y ? String(Math.max(0, 1 - y / b.offsetHeight)) : '';
  };
  const stop = () => {
    clearTimeout(clock.current);
    for (const a of moves.current) {
      a.onfinish = null;
      a.cancel();
    }
    moves.current = [];
  };
  /** From where it is to its place, or off the screen — then it is closed; let go of by a finger: with its speed. */
  const go = (from: number, to: number, v?: number) => {
    stop();
    const h = box.current!.offsetHeight;
    const path = v === undefined ? undefined : springPath(from, to, v, 0.36);
    const ys = path?.at ?? [from, to];
    const ms = path?.ms ?? (to ? 280 : 380);
    stand(to);
    const ease = path ? {} : { easing: 'cubic-bezier(.32,.72,0,1)' };
    const over = () => {
      stop();
      if (to) done.current();
    };
    moves.current = [
      box.current!.animate(ys.map((y) => ({ transform: `translate3d(0,${y}px,0)`, ...ease })), { duration: ms }),
      dim.current!.animate(ys.map((y) => ({ opacity: Math.max(0, 1 - y / h), ...ease })), { duration: ms }),
    ];
    moves.current[0].onfinish = over;
    clock.current = setTimeout(over, ms + 160);
  };
  useLayoutEffect(() => {
    if (!still) go(box.current!.offsetHeight, 0);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = (then?: () => void) => {
    if (gone.current) return;
    gone.current = true;
    if (still) {
      then?.();
      return onClose();
    }
    go(translateYNow(box.current!), box.current!.offsetHeight);
    // (what was chosen draws the list behind anew: once the sheet is on its way, not before)
    if (then) setTimeout(then, 40);
  };
  // Pulled down by a finger — by its head, or by the list that stands at its top.
  useEffect(() => {
    const b = box.current!;
    const items = b.querySelector<HTMLElement>('.items')!;
    let id = -1;
    let x0 = 0;
    let y0 = 0;
    let y = 0;
    let pulling = false;
    const speed = new Velocity();
    const mine = (l: TouchList) => [...l].find((t) => t.identifier === id);
    const start = (e: TouchEvent) => {
      if (gone.current || (id >= 0 && mine(e.touches))) return;
      if (pulling) go(y, 0, 0);
      pulling = false;
      id = -1;
      if (e.touches.length > 1 || (items.contains(e.target as Node) && items.scrollTop > 0)) return;
      const t = e.changedTouches[0];
      id = t.identifier;
      x0 = t.clientX;
      y0 = t.clientY;
    };
    const move = (e: TouchEvent) => {
      const t = mine(e.changedTouches);
      if (!t || gone.current) return;
      if (!pulling) {
        const dx = Math.abs(t.clientX - x0);
        const dy = t.clientY - y0;
        if (dx < 6 && Math.abs(dy) < 6) return;
        if (dy <= dx || !e.cancelable) return void (id = -1);
        pulling = true;
        y = Math.max(0, translateYNow(b));
        stop();
        y0 = t.clientY - y;
        speed.reset(y, e.timeStamp);
      }
      e.preventDefault();
      y = Math.max(0, t.clientY - y0);
      speed.add(y, e.timeStamp);
      stand(y);
    };
    const end = (e: TouchEvent) => {
      if (!mine(e.changedTouches)) return;
      id = -1;
      if (!pulling) return;
      pulling = false;
      const v = e.type === 'touchcancel' ? 0 : speed.now(e.timeStamp);
      const h = b.offsetHeight;
      const off = e.type !== 'touchcancel' && y + project(v) > h * 0.45;
      if (off) gone.current = true;
      if (still) return off ? done.current() : stand(0);
      go(y, off ? h : 0, v);
    };
    b.addEventListener('touchstart', start, { passive: true });
    b.addEventListener('touchmove', move, { passive: false });
    b.addEventListener('touchend', end);
    b.addEventListener('touchcancel', end);
    return () => {
      b.removeEventListener('touchstart', start);
      b.removeEventListener('touchmove', move);
      b.removeEventListener('touchend', end);
      b.removeEventListener('touchcancel', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
            <button key={c.v} className="cell" role="radio" aria-checked={!!c.on} onClick={() => close(() => onPick(c.v))}>
              {c.pic}
              <span className="l">
                <b>{c.name}</b>
              </span>
              {(c.say || c.on) && (
                <span className="r">
                  {c.say}
                  {c.on && <span className="on">{Sign.check}</span>}
                </span>
              )}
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
export function Photo({ id, size = 'card', className }: { id: string; size?: Size; className?: string }) {
  const { fileKey } = useMoney();
  const [got, setGot] = useState<{ id: string; u: string } | undefined>(() => {
    const u = photoNow(id, size) ?? photoNow(id, 'card') ?? photoNow(id, 'thumb');
    return u ? { id, u } : undefined;
  });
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

/* ---------------- Sums that open ---------------- */

export const SIDE_NAME: Record<Exclude<Side, 'rest'>, 'in' | 'out' | 'fromYou' | 'toYou' | 'credit'> = { in: 'in', out: 'out', fromYou: 'fromYou', toYou: 'toYou', credit: 'credit' };
export const SIDES = ['in', 'out', 'fromYou', 'toYou', 'credit'] as const;
export const signOf = (side?: Side) => (side === 'in' ? '+' : side === 'out' ? '−' : '') as '+' | '−' | '';
export const toneOf = (side?: Side) => (side === 'in' ? ('in' as const) : undefined);
/** A sum of one kind: green and +, black and −, grey with no sign. */
export const SideSum = ({ f, side }: { f: number; side?: Side }) => <Sum f={f} sign={signOf(side)} tone={toneOf(side) ?? (side === 'out' || !side ? undefined : 'quiet')} />;
const SIDE_PIC: Record<(typeof SIDES)[number], PicName> = { in: 'in', out: 'out', fromYou: 'you', toYou: 'you', credit: 'credit' };

/** What a sum opens: its operations. */
export function useOpen() {
  const nav = useNav<Route>();
  return (title: string, p: Picked, cap?: string) => () => nav.open({ p: 'slice', title, cap, pick: p });
}
/** The sums of a mixed list, each a tile with its operations behind it. */
export function SideTiles({ ops, p, title }: { ops: readonly FeedOp[]; p: Picked; title: string }) {
  const { t } = useMoney();
  const open = useOpen();
  const rows = SIDES.map((side) => ({ side, list: ops.filter((o) => sideOf(o) === side) })).filter((s) => s.list.length);
  if (!rows.length) return null;
  return (
    <div className="two" data-sides={rows.length}>
      {rows.map(({ side, list }) => (
        <Card key={side} className="owe" open={rows.length > 1 || list.length < ops.length ? open(title, { ...p, side }, t[SIDE_NAME[side]]) : undefined} data-side={side}>
          <span className="cap">
            <Pic n={SIDE_PIC[side]} />
            {t[SIDE_NAME[side]]}
          </span>
          <SideSum f={total(list)} side={side} />
        </Card>
      ))}
    </div>
  );
}
/** «today», «yesterday», «17 December». */
export const dayWord = (d: string, lang: OwnerLang, today: string) => (daysBetween(d, today) < 2 ? dayHead(d, lang, today).toLowerCase() : dayText(d, lang, today));
export function whenText(ms: number, lang: OwnerLang, today: string, todayWord: string) {
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = (k: string) => at.find((p) => p.type === k)?.value ?? '';
  const d = `${g('year')}-${g('month')}-${g('day')}`;
  return `${d === today ? todayWord : dayText(d, lang, today)} ${g('hour')}:${g('minute')}`;
}
