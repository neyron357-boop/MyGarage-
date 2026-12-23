import { useTranslation } from 'react-i18next';
import { formatAed } from '../../../domain/money';

/*
 * The Money Tracker's pictures (v1.96): the cash from opening to closing (a waterfall), the cash at the end of each day (a
 * line, zero marked, a day below zero red), what was spent on (bars) and how much of an advance is used (a bar). Colour says
 * what a figure is — green money in, red money out, blue between the owner and the box, orange what waits — and every bar
 * also carries its sign and its words: nothing is said by colour alone. No gradients, nothing glows (DESIGN.md).
 */

export type FinTone = 'in' | 'out' | 'move' | 'warn' | 'ink' | 'bad';

const plain = (fils: number) => `${fils < 0 ? '−' : ''}${formatAed(Math.abs(fils), 'en', false)}`;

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

/** What was spent on — a bar each, the longest the largest. */
export function CategoryBars({ bars }: { bars: { label: string; fils: number }[] }) {
  const max = Math.max(...bars.map((b) => b.fils), 1);
  return (
    <div className="fin-bars" data-fin-categories>
      {bars.map((b, i) => (
        <div key={i} className="fin-bar-row">
          <span className="fin-bar-label">{b.label}</span>
          <span className="fin-bar-track" aria-hidden>
            <span className="fin-bar-fill" style={{ width: `${Math.max(2, (b.fils / max) * 100)}%` }} />
          </span>
          <span className="fin-bar-value tnum">{plain(b.fils)}</span>
        </div>
      ))}
    </div>
  );
}

