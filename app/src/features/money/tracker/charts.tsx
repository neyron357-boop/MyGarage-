import { useEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { weekdayShort } from '../../../domain/dates';
import { formatAed } from '../../../domain/money';
import { slotAt, slotTapped, type ProfitSlot } from '../../../domain/profitDays';
import { haptic } from '../../../ui/haptics';
import { useLang } from '../../../ui/hooks';

/*
 * The Money Tracker's pictures (v1.96): the cash from opening to closing (a waterfall), the cash at the end of each day (a
 * line, zero marked, a day below zero red), what was spent on (bars) and how much of an advance is used (a bar). Colour says
 * what a figure is — green money in, red money out, blue between the owner and the box, orange what waits — and every bar
 * also carries its sign and its words: nothing is said by colour alone. No gradients, nothing glows (DESIGN.md).
 */

export type FinTone = 'in' | 'out' | 'move' | 'warn' | 'ink' | 'bad';

const plain = (fils: number) => `${fils < 0 ? '−' : ''}${formatAed(Math.abs(fils), 'en', false)}`;
const signed = (fils: number) => `${fils > 0 ? '+' : ''}${plain(fils)}`;

export interface WaterStep {
  label: string;
  fils: number;
  tone: FinTone;
  /** A total stands on zero; a step goes up or down from where the cash was. */
  kind: 'total' | 'up' | 'down';
}

/**
 * The cash from opening to closing: a row a step — its words, a bar from where the cash was to where it went, the amount. Rows,
 * not columns: on a phone nine columns broke the numbers in two.
 */
export function Waterfall({ steps }: { steps: WaterStep[] }) {
  let level = 0;
  const bars = steps.map((s) => {
    const from = s.kind === 'total' ? 0 : level;
    const to = s.kind === 'total' ? s.fils : s.kind === 'up' ? level + s.fils : level - s.fils;
    level = s.kind === 'total' ? s.fils : to;
    return { s, from, to };
  });
  const all = bars.flatMap((b) => [b.from, b.to]);
  const max = Math.max(...all, 1);
  const min = Math.min(...all, 0);
  const span = max - min || 1;
  const pos = (f: number) => ((f - min) / span) * 100;
  const sign = (s: WaterStep) => (s.fils && s.kind === 'up' ? '+' : s.fils && s.kind === 'down' ? '−' : '');
  return (
    <div className="fin-water" role="img" aria-label={steps.map((s) => `${s.label} ${sign(s)}${plain(s.fils)}`).join(', ')} data-fin-waterfall>
      {bars.map(({ s, from, to }, i) => (
        <div key={i} className="fin-water-row" data-kind={s.kind}>
          <span className="fin-water-label">{s.label}</span>
          <span className="fin-water-track" aria-hidden>
            {min < 0 ? <span className="fin-water-zero" style={{ left: `${pos(0)}%` }} /> : null}
            <span className="fin-water-bar" data-tone={s.tone} style={{ left: `${pos(Math.min(from, to))}%`, width: `${Math.max(0.8, Math.abs(pos(to) - pos(from)))}%` }} />
          </span>
          <span className="fin-water-value tnum" data-tone={s.tone}>
            {sign(s)}
            {plain(s.fils)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The cash at the end of each day: a line; zero dashed; a day below zero — a red point and its figure. */
export function BalanceLine({ points }: { points: { label: string; fils: number }[] }) {
  const { t } = useTranslation();
  if (points.length < 2) return null;
  const W = 320;
  const H = 120;
  const pad = { l: 6, r: 6, t: 16, b: 18 };
  const values = points.map((p) => p.fils);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = (f: number) => pad.t + ((max - f) / span) * (H - pad.t - pad.b);
  const lo = values.indexOf(Math.min(...values));
  const hi = values.indexOf(Math.max(...values));
  // Words never stand on one another (v1.115: the last day's figure lay over the lowest's, «22/12» over «23/12»): the ones that say
  // more first — the end, the lowest, the highest, the start — and one there is no room for is left out.
  const every = Math.max(1, Math.ceil(points.length / 6));
  const from = (i: number, w: number) => (i === 0 ? x(i) : i === points.length - 1 ? x(i) - w : x(i) - w / 2);
  const roomFor = (order: number[], box: (i: number) => { l: number; r: number; t: number; b: number }) => {
    const put: { i: number; b: ReturnType<typeof box> }[] = [];
    for (const i of new Set(order)) {
      const b = box(i);
      if (b.l < 0 || b.r > W || put.some((p) => b.l < p.b.r + 4 && b.r > p.b.l - 4 && b.t < p.b.b && b.b > p.b.t)) continue;
      put.push({ i, b });
    }
    return new Set(put.map((p) => p.i));
  };
  const valueY = (i: number) => y(values[i]) + (values[i] < 0 ? 12 : -6);
  const said = roomFor([points.length - 1, lo, hi, 0, ...(points.length <= 7 ? points.map((_, i) => i) : [])], (i) => {
    const w = plain(values[i]).length * 5;
    return { l: from(i, w), r: from(i, w) + w, t: valueY(i) - 9, b: valueY(i) + 2 };
  });
  const days = roomFor([points.length - 1, 0, ...points.map((_, i) => i).filter((i) => i % every === 0)], (i) => {
    const w = points[i].label.length * 5;
    return { l: from(i, w), r: from(i, w) + w, t: 0, b: 1 };
  });
  return (
    <svg className="fin-line" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${t('fin.doc.balanceChart')}: ${points.map((p) => `${p.label} ${plain(p.fils)}`).join(', ')}`} data-fin-balance>
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} className="fin-line-zero" />
      <polyline points={points.map((p, i) => `${x(i).toFixed(1)},${y(p.fils).toFixed(1)}`).join(' ')} className="fin-line-path" />
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.fils)} r={p.fils < 0 ? 3.2 : 2.2} className="fin-line-dot" data-below={p.fils < 0 || undefined} />
      ))}
      {points.map((p, i) =>
        said.has(i) ? (
          <text key={`v${i}`} x={x(i)} y={valueY(i)} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="fin-line-value" data-below={p.fils < 0 || undefined}>
            {plain(p.fils)}
          </text>
        ) : null,
      )}
      {points.map((p, i) =>
        days.has(i) ? (
          <text key={`d${i}`} x={x(i)} y={H - 4} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="fin-line-day">
            {p.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

/** Held this long without going anywhere, a finger on the bars is reading them, not scrolling the page. */
const HOLD_MS = 180;
/** Gone this far sideways it reads them too. */
const SLOP = 8;
/** This far above or under the bars the finger is off them: let go there — the whole time again. */
const OFF = 36;

/**
 * The net profit day by day (v1.116; a long period — month by month): up from the line — what the cars and other money in brought, down — the
 * garage's own expenses. v1.162 (№36 «Сначала дни»): a tap picks the day meant (a column is 10 px, a finger — four of them: domain/profitDays.ts),
 * the finger led along them says each day's sum on top as it goes (`onOver`), let go — that day is picked, let go off them — the month. Up and
 * down it is the page's scroll, as anywhere. A mouse: over a day — its sum, a click picks it.
 */
export function ProfitBars({ slots, by, to, week, at, picked, onOver, onPick }: { slots: ProfitSlot[]; by: 'day' | 'month'; /** The last day that can be picked (the days to come stand empty). */ to: string; week?: boolean; at?: string; picked?: string; onOver: (at: string | null | undefined) => void; onPick: (at: string | undefined) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const box = useRef<HTMLDivElement>(null);
  const count = by === 'day' ? slots.filter((s) => s.at <= to).length : slots.length;
  const up = Math.max(...slots.map((s) => Math.max(0, s.net)), 0);
  const down = Math.max(...slots.map((s) => Math.max(0, -s.net) + Math.max(0, s.general)), 0);
  const span = up + down || 1;
  const pct = (f: number) => `${(f / span) * 100}%`;
  const word = (d: string) => (by === 'day' ? `${d.slice(8)}/${d.slice(5, 7)}` : `${d.slice(5, 7)}/${d.slice(0, 4)}`);
  // A few days named under the bars: the first, the last, every fifth or so between them — never one on another.
  const every = Math.max(1, Math.ceil(slots.length / 6));
  const named = (i: number) => i === slots.length - 1 || (i % every === 0 && slots.length - 1 - i >= Math.ceil(every / 2));
  const live = { slots, count, picked, onOver, onPick };
  const now = useRef(live);
  now.current = live;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let g: { id: number; x: number; y: number; on: boolean; at?: string | null; hold: number } | null = null;
    // (Measured once, as the finger comes down: under it the page does not move.)
    let r = new DOMRect();
    const show = (x: number, y: number) => {
      const s = now.current;
      const off = y < r.top - OFF || y > r.bottom + OFF;
      const i = off ? -1 : slotAt(x - r.left, r.width, s.slots.length, s.count);
      const next = i < 0 ? null : s.slots[i].at;
      if (!g || next === g.at) return;
      g.at = next;
      if (next) haptic('selection');
      s.onOver(next);
    };
    const begin = () => {
      if (!g || g.on) return;
      g.on = true;
      show(g.x, g.y);
    };
    const drop = () => {
      if (!g) return;
      window.clearTimeout(g.hold);
      if (g.on) now.current.onOver(undefined);
      g = null;
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return drop();
      const p = e.touches[0];
      r = el.getBoundingClientRect();
      g = { id: p.identifier, x: p.clientX, y: p.clientY, on: false, hold: window.setTimeout(begin, HOLD_MS) };
    };
    const move = (e: TouchEvent) => {
      const p = g && Array.from(e.touches).find((x) => x.identifier === g!.id);
      if (!g || !p) return;
      if (!g.on) {
        const [dx, dy] = [Math.abs(p.clientX - g.x), Math.abs(p.clientY - g.y)];
        // Up or down — the page scrolls, nothing is picked.
        if (dy > SLOP && dy >= dx) return drop();
        if (dx <= SLOP) return;
        window.clearTimeout(g.hold);
        g.on = true;
      }
      // (Reading, it does not scroll: iOS would begin to, the finger drifting down.)
      if (e.cancelable) e.preventDefault();
      show(p.clientX, p.clientY);
    };
    const end = (e: TouchEvent) => {
      if (!g || !Array.from(e.changedTouches).some((x) => x.identifier === g!.id)) return;
      const last = g.at ?? undefined;
      // (A plain tap — the click that follows.)
      if (!g.on) return drop();
      if (e.cancelable) e.preventDefault();
      // (Its sum stands on top till the address says the day: no blink of the month between.)
      if (last === now.current.picked) return drop();
      g = null;
      now.current.onPick(last);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', drop);
    return () => {
      drop();
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', drop);
    };
  }, []);

  const mouseOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    onOver(slots[slotAt(e.clientX - r.left, r.width, slots.length, count)]?.at);
  };
  const press = (e: MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const key = (e.target as Element).closest<HTMLElement>('[data-fin-bar]')?.dataset.finBar;
    // (A key on a day — that day; a mouse — the day it is on; a finger — the one meant.)
    const i = e.detail === 0 ? slots.findIndex((s) => s.at === key) : slotTapped(slots, e.clientX - r.left, r.width, count);
    const one = slots[i]?.at;
    if (one) onPick(one === picked ? undefined : one);
  };
  return (
    <div
      ref={box}
      className="fin-pbars"
      data-week={week || undefined}
      role="group"
      aria-label={t(by === 'day' ? 'fin.profit.byDays' : 'fin.profit.byMonths')}
      style={{ '--zero': pct(up) } as CSSProperties}
      onPointerMove={mouseOver}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onOver(undefined)}
      onClick={press}
      data-own-swipe
      data-fin-bars
    >
      {slots.map((s, i) => (
        <button key={s.at} type="button" className="fin-pbar" disabled={i >= count} aria-label={`${word(s.at)}: ${t('fin.profit.title')} ${plain(s.net)}, ${t('fin.profit.general')} ${plain(-s.general)}, ${t('fin.profit.total')} ${plain(s.net - s.general)}`} aria-pressed={at === s.at} data-fin-bar={s.at}>
          <span className="fin-pbar-in" aria-hidden>
            {s.net > 0 ? <i data-of="net" style={{ bottom: pct(down), height: pct(s.net) }} /> : null}
            {s.net < 0 ? <i data-of="loss" style={{ top: pct(up), height: pct(-s.net) }} /> : null}
            {s.general > 0 ? <i data-of="general" style={{ top: pct(up + Math.max(0, -s.net)), height: pct(s.general) }} /> : null}
          </span>
          <span className="fin-pbar-day tnum" aria-hidden>
            {week ? <><span>{weekdayShort(`${s.at}T12:00:00Z`, lang)}</span> <span>{Number(s.at.slice(8))}</span></> : named(i) ? (by === 'day' ? Number(s.at.slice(8)) : word(s.at).slice(0, 2)) : ''}
          </span>
        </button>
      ))}
    </div>
  );
}

/** What was spent on — a bar each, the longest the largest; `onPick` — a tap opens what it is made of. */
export function CategoryBars({ bars, onPick }: { bars: { key?: string; label: string; fils: number }[]; onPick?: (key: string) => void }) {
  const max = Math.max(...bars.map((b) => b.fils), 1);
  return (
    <div className="fin-bars" data-fin-categories>
      {bars.map((b, i) => {
        const inside = (
          <>
            <span className="fin-bar-label">{b.label}</span>
            <span className="fin-bar-track" aria-hidden>
              <span className="fin-bar-fill" style={{ width: `${Math.max(2, (b.fils / max) * 100)}%` }} />
            </span>
            <span className="fin-bar-value tnum">{plain(b.fils)}</span>
          </>
        );
        return onPick && b.key ? (
          <button key={b.key} type="button" className="fin-bar-row tap" onClick={() => onPick(b.key!)} data-fin-bar-cat={b.key}>
            {inside}
          </button>
        ) : (
          <div key={i} className="fin-bar-row">
            {inside}
          </div>
        );
      })}
    </div>
  );
}

/** Money sellers gave back for no car's invoice: off the garage's own expenses — said, so their list adds up to the figure. */
export function GeneralBack({ fils }: { fils: number }) {
  const { t } = useTranslation();
  if (!fils) return null;
  return (
    <div className="fin-general-back" data-fin-general-back={fils}>
      <span>{t('report.back')}</span>
      <span className="tnum">{signed(-fils)}</span>
    </div>
  );
}
