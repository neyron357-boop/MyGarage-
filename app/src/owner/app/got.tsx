import { useEffect, useRef, useState } from 'react';
import { filsOf, plainDigits } from '../sums';
import type { FeedOp } from '../types';
import { dayHead, dayText, fill, sum, wordsOf } from '../words';
import { Refused, takeBack, writeGot } from './net';
import { Avatar, Bar, Card, CarPic, Choose, Nothing, Pic, Plate, Scroll, Sign, Sum, useMoney, wayPic, type Route } from './parts';
import { useNav, useOnTop } from './stack';

/*
 * A customer paid him straight (v1.168, the manager: «чтобы владелец мог провести оплату… ему напрямую перевели или дали наличными… без
 * меня»): an invoice, or what a customer owes. The sum is there already — all that is owed —, he says how; a part, another day — changed
 * here. Saved only once the garage's server says so; the same payment sent twice is written once (`id`).
 */

const WAYS = ['cash', 'transfer', 'cheque'] as const;
/** Sent, and no answer came: kept on the phone till it is known — opened again, the same payment goes, and is written once. */
const KEPT = 'mg-owner.got';
type Kept = { id: string; for: string; text: string; way: (typeof WAYS)[number]; day?: string; at: number };
const keep = (v?: Kept) => {
  try {
    if (v) localStorage.setItem(KEPT, JSON.stringify(v));
    else localStorage.removeItem(KEPT);
  } catch {
    // the phone keeps nothing: the page does
  }
};
const keptFor = (what: string): Kept | undefined => {
  try {
    const v = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Kept | null;
    return v && v.for === what && Date.now() - v.at < 86_400_000 ? v : undefined;
  } catch {
    return undefined;
  }
};
/** «Back», once the garage answered — only from this very screen: he may have gone to another meanwhile. */
function useLeave() {
  const nav = useNav<Route>();
  const top = useOnTop();
  const onTop = useRef(top);
  onTop.current = top;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  return () => here.current && onTop.current && (nav.back(), true);
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function Got({ inv, c }: { inv?: string; c?: string }) {
  const { head, all, bills, lang, t, fileKey } = useMoney();
  const nav = useNav<Route>();
  const leave = useLeave();
  const w = wordsOf(lang);
  const bill = inv ? bills?.find((x) => x.id === inv) : undefined;
  const debtor = c ? head.debts.toUs.list.find((x) => x.id === c) : undefined;
  const now = bill ? { due: bill.due, who: bill.who ?? t.noName } : debtor ? { due: debtor.f, who: debtor.who || t.noName } : undefined;
  const target = inv ?? c ?? '';
  /** It is in his money: written, whatever became of the answer. */
  const written = (of: string) => all.find((o) => o.k === `payment:own-${of}` || o.k === `income:own-${of}`);
  const [was] = useState(() => {
    const v = keptFor(target);
    return v && !written(v.id) ? v : undefined;
  });
  const id = useRef(was?.id ?? '');
  id.current ||= newId();
  const [typed, setTyped] = useState(was?.text);
  const [way, setWay] = useState(was?.way);
  const [day, setDay] = useState(was?.day);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const [done, setDone] = useState<FeedOp>();
  // (the money of his own payment comes before its answer does: what he was paying stays on the screen)
  const held = useRef(now);
  if (!busy && !done) held.current = now;
  const what = held.current;
  const came = bad && !done ? written(id.current) : undefined;
  useEffect(() => {
    if (!came) return;
    keep();
    setBad('');
    setDone(came);
  }, [came]);
  const title = <Bar title={t.got} />;

  if (done)
    return (
      <>
        {title}
        <Scroll>
          <div className="hero" role="status" data-got-done>
            <span className="tile big" data-hue="green">
              {Sign.check}
            </span>
            <p className="big">
              <Sum f={done.f} sign="+" tone="in" />
              <em>AED</em>
            </p>
            <p className="name">{t.gotDone}</p>
            <p className="say">{[what?.who, done.got && w.way[done.got]].filter(Boolean).join(' · ')}</p>
            <p className="say">{t.gotDoneSay}</p>
          </div>
          {bad && <p className="note late">{bad}</p>}
          <button className="main" disabled={busy} onClick={() => nav.back()} data-done>
            {t.done}
          </button>
          <button
            className="quiet"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setBad('');
              try {
                await takeBack(fileKey, done.k);
                if (leave()) return;
                // (he is on another screen: coming back here he finds a new payment to write)
                id.current = newId();
                setDone(undefined);
                setBusy(false);
              } catch (e) {
                setBad(e instanceof Refused ? t.takeBackNo : t.noAnswer);
                setBusy(false);
              }
            }}
            data-undo
          >
            {t.undo}
          </button>
        </Scroll>
      </>
    );
  if (!what || what.due <= 0)
    return (
      <>
        {title}
        <Nothing sign={Sign.tick}>{t.gotNone}</Nothing>
      </>
    );
  const text = typed ?? sum(what.due);
  const f = filsOf(text);
  const over = f !== undefined && f > what.due;
  const odd = !!text && f === undefined;
  const ok = f !== undefined && f > 0 && !over && !!way;
  const first = new Date(Date.parse(head.today) - 365 * 86_400_000).toISOString().slice(0, 10);
  const save = async () => {
    if (!ok || busy) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setBusy(true);
    setBad('');
    // (with its day: sent again after midnight, it is still that day's)
    keep({ id: id.current, for: target, text, way, day: day ?? head.today, at: Date.now() });
    try {
      const op = await writeGot(fileKey, { id: id.current, inv, c, f, way, d: day && day !== head.today ? day : undefined });
      keep();
      setDone(op ?? ({ k: '', f, got: way } as FeedOp));
    } catch (e) {
      if (e instanceof Refused) {
        keep();
        // (taken back meanwhile: the next «Save» is another payment)
        if (e.no === 'gone') id.current = newId();
        setBad(e.no === 'over' && e.due ? fill(t.gotOver, { sum: sum(e.due) }) : e.no === 'gone' ? t.gotGone : t.gotNone);
      } else setBad(t.gotNet);
    }
    setBusy(false);
  };
  return (
    <>
      {title}
      <Scroll className="got">
        <div className="whom">
          {bill ? <CarPic j={bill} className="pic88" /> : <Avatar name={what.who} />}
          <span className="l">
            <b>{what.who}</b>
            {bill && (
              <i>
                {[bill.car, bill.n].filter(Boolean).join(' · ')}
                {bill.plate && <Plate p={bill.plate} />}
              </i>
            )}
          </span>
        </div>
        <label className="sumfield" data-bad={over || odd || undefined}>
          <span>{t.gotSum}</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={text}
            disabled={busy}
            aria-invalid={over || odd || undefined}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setTyped(plainDigits(e.target.value).replace(/[^\d.,]/g, '').slice(0, 14));
              setBad('');
            }}
            // (left empty — all that is owed again; what is no sum stays as typed, and is not saved)
            onBlur={() => setTyped(!text || f === what.due ? undefined : f ? sum(f) : text)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            data-got-sum
          />
          <em>AED</em>
        </label>
        <p className={over || odd ? 'under late' : 'under'} aria-live="polite">
          {odd ? t.gotOdd : over ? fill(t.gotOver, { sum: sum(what.due) }) : f && f < what.due ? fill(t.gotLeft, { sum: sum(what.due - f) }) : '\u00a0'}
        </p>
        <div className="ways" role="radiogroup" aria-label={t.gotHow}>
          {WAYS.map((x) => (
            <button key={x} role="radio" aria-checked={way === x} disabled={busy} onClick={() => setWay(x)} data-got-way={x}>
              <Pic n={wayPic(x)} />
              <span>{w.way[x]}</span>
            </button>
          ))}
        </div>
        <Card className="rows">
          <label className="cell day">
            <span className="l">
              <b>{t.gotDay}</b>
            </span>
            <span className="r">{day && day !== head.today ? dayText(day, lang, head.today) : dayHead(head.today, lang, head.today)}</span>
            <span className="chev">{Sign.chev}</span>
            <input
              type="date"
              aria-label={t.gotDay}
              value={day ?? head.today}
              max={head.today}
              min={first}
              disabled={busy}
              onChange={(e) => {
                const d = e.target.value;
                if (!d) setDay(undefined);
                else if (d <= head.today && d >= first) setDay(d);
              }}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  // the phone opens it by itself
                }
              }}
              data-got-day
            />
          </label>
        </Card>
        {bad && (
          <p className="note late" role="alert">
            {bad}
          </p>
        )}
        <button className="main" disabled={!ok || busy} aria-busy={busy || undefined} onClick={() => void save()} data-got-save>
          {t.gotSave}
        </button>
      </Scroll>
    </>
  );
}

/** What he wrote down himself — his to take back, asked once. */
export function TakeBack({ k, onGoing }: { k: string; onGoing: (on: boolean) => void }) {
  const { t, fileKey } = useMoney();
  const leave = useLeave();
  const [asks, setAsks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const go = async () => {
    onGoing(true);
    setBusy(true);
    setBad('');
    try {
      await takeBack(fileKey, k);
      if (!leave()) onGoing(false);
    } catch (e) {
      setBad(e instanceof Refused ? t.takeBackNo : t.noAnswer);
      setBusy(false);
    }
  };
  return (
    <>
      {bad && <p className="note late">{bad}</p>}
      <button className="quiet late" disabled={busy} onClick={() => setAsks(true)} data-take-back>
        {t.takeBack}
      </button>
      {asks && <Choose title={t.takeBackAsk} list={[{ v: 'yes', name: t.takeBack }]} onPick={() => void go()} onClose={() => setAsks(false)} />}
    </>
  );
}
