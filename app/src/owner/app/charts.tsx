import { useMemo, useRef, type ReactNode } from 'react';
import type { Hue } from '../looks';
import { cameIn, total, wentOut, type Part } from '../sums';
import type { FeedOp } from '../types';
import { dayText, sum } from '../words';
import { monthName, Sum, useMoney } from './parts';

/* The owner's few pictures of figures (v1.112): a month's days, a whole in its parts. Each stroke is a sum he can open. */

export interface DaySum {
  /** YYYY-MM-DD — or YYYY-MM, where all months are shown. */
  d: string;
  in: number;
  out: number;
}
/** Every day of a month — with nothing in it too. */
export function daySums(ops: readonly FeedOp[], m: string): DaySum[] {
  const n = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const by = new Map<string, DaySum>();
  for (let i = 1; i <= n; i++) {
    const d = `${m}-${String(i).padStart(2, '0')}`;
    by.set(d, { d, in: 0, out: 0 });
  }
  for (const o of ops) {
    const x = by.get(o.d);
    if (!x) continue;
    if (cameIn(o)) x.in += o.f;
    else if (wentOut(o)) x.out += o.f;
  }
  return [...by.values()];
}

/** Month by month, the oldest first (`FeedMonth.in` is not it: his own cash is in that). */
export function monthSums(ops: readonly FeedOp[], months: readonly string[]): DaySum[] {
  const by = new Map([...months].reverse().map((d) => [d, { d, in: 0, out: 0 }]));
  for (const o of ops) {
    const x = by.get(o.d.slice(0, 7));
    if (!x) continue;
    if (cameIn(o)) x.in += o.f;
    else if (wentOut(o)) x.out += o.f;
  }
  return [...by.values()];
}

/**
 * The days of a month: up — what came in, down — what went out, on one scale. `onPick` — a finger along it picks a day (`picked`: the
 * others step back); without it — a picture on a card that opens the month.
 */
export function Bars({ days, today, high, picked, onPick, label }: { days: DaySum[]; today: string; high: number; picked?: string; onPick?: (d?: string) => void; label: string }) {
  const { lang } = useMoney();
  const box = useRef<HTMLDivElement>(null);
  const { k, up } = useMemo(() => {
    const a = Math.max(0, ...days.map((x) => x.in));
    const b = Math.max(0, ...days.map((x) => x.out));
    const k = a + b ? (high - 4) / (a + b) : 0;
    return { k, up: a * k };
  }, [days, high]);
  const at = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    const i = Math.min(days.length - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * days.length)));
    return days[i].d;
  };
  const months = days[0]?.d.length === 7;
  const ticks = new Set(months ? days.filter((_, i) => days.length < 9 || (days.length - 1 - i) % Math.ceil(days.length / 8) === 0).map((x) => x.d) : [...[1, 8, 15, 22, 29].map((n) => `${days[0]?.d.slice(0, 7)}-${String(n).padStart(2, '0')}`)]);
  const mark = picked ?? (days.some((x) => x.d === today) ? today : undefined);
  // (the day marked says its number; the plain ones beside it give way)
  const said = (d: string, i: number) => d === mark || (ticks.has(d) && (months || !days.slice(Math.max(0, i - 2), i + 3).some((x) => x.d === mark)));
  /** A finger on it: the day before it came. */
  const drag = useRef<{ was?: string }>();
  return (
    <div
      className="bars"
      ref={box}
      role="img"
      aria-label={label}
      data-picked={picked ? '' : undefined}
      style={{ height: high }}
      onPointerDown={onPick && ((e) => ((drag.current = { was: picked }), e.currentTarget.setPointerCapture?.(e.pointerId), onPick(at(e.clientX))))}
      onPointerMove={onPick && ((e) => drag.current && onPick(at(e.clientX)))}
      onPointerUp={onPick && (() => (drag.current = undefined))}
      // (the finger went to scroll the page: it chose nothing)
      onPointerCancel={onPick && (() => (onPick(drag.current?.was), (drag.current = undefined)))}
      data-live={onPick ? '' : undefined}
      data-months={months || undefined}
    >
      {days.map((x, i) => (
        <i key={x.d} data-on={x.d === picked || undefined} data-bar={x.d}>
          {x.in > 0 && <u className="in" style={{ height: Math.max(3, x.in * k), bottom: high - up }} />}
          {x.out > 0 && <u className="out" style={{ height: Math.max(3, x.out * k), top: up + 3 }} />}
          {!x.in && !x.out && <u className="no" style={{ top: up }} />}
          {said(x.d, i) && (
            <b data-now={x.d === mark || undefined} data-edge={months ? undefined : i < 2 ? 'left' : i > days.length - 3 ? 'right' : undefined}>
              {months ? monthName(x.d, lang, today).slice(0, 3) : Number(x.d.slice(8))}
            </b>
          )}
        </i>
      ))}
    </div>
  );
}
/** Said for whoever does not see it: how many days, the most that came and went in one. */
export const barsLabel = (days: DaySum[], lang: 'en' | 'ru', today: string, what: { in: string; out: string }) => {
  const best = (f: (x: DaySum) => number) => days.reduce((a, b) => (f(b) > f(a) ? b : a), days[0]);
  const say = (name: string, x: DaySum, f: number) => (f ? `${name} ${sum(f)}, ${x.d.length > 7 ? dayText(x.d, lang, today) : monthName(x.d, lang, today)}` : '');
  const i = best((x) => x.in);
  const o = best((x) => x.out);
  return [say(what.in, i, i.in), say(what.out, o, o.out)].filter(Boolean).join('; ');
};

export interface Slice {
  key: string;
  f: number;
  hue?: Hue;
  tone?: 'ok' | 'wait' | 'late' | 'quiet';
}
/** A whole in its parts, one bar. */
export function Split({ list, thin }: { list: Slice[]; thin?: boolean }) {
  const whole = total(list);
  if (whole <= 0) return null;
  return (
    <span className="split" data-thin={thin || undefined} aria-hidden>
      {list
        .filter((x) => x.f > 0)
        .map((x) => (
          <i key={x.key} data-hue={x.hue} data-tone={x.tone} style={{ flexGrow: x.f / whole }} />
        ))}
    </span>
  );
}

/** A part of a whole as a tile: its sign, its name, its sum — opens what it is made of. */
export function PartTile({ p, pic, open }: { p: Part; pic: ReactNode; open: () => void }) {
  return (
    <button className="part" onClick={open} data-part={p.key}>
      {pic}
      <span className="l">
        <i>{p.name}</i>
        <Sum f={p.f} />
      </span>
    </button>
  );
}
