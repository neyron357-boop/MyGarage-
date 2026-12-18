import { Circle, Document, Image, Line, Link, Page, Polyline, Rect, Svg, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { renderDoc } from './documents';

/*
 * The owner's money report as a PDF (v1.96, services/financePdf.ts says what, in which words). Read on a phone in WhatsApp — A5,
 * one column, big sums, short cards: 1 the summary (eight figures, the story in sentences, the cash from opening to closing, the
 * cash by day, the spending by category), 2 the owner's money (each advance: what was paid from it, what went back, what is left,
 * day by day; what only may be his money, apart), 3 the cash day by day with every operation and the cash after it, 4 every
 * expense in full, 5 credit and debt, 6 the counts and the records changed, 7 the receipts — each on its page, every reference
 * to it a link. Colour says what a figure is — green money in, red money out, blue between the owner and the box, orange what
 * waits — and every figure also carries its sign and its words.
 */

export type FinTone = 'in' | 'out' | 'move' | 'warn' | 'ink' | 'dim' | 'good' | 'bad';

const C = { ink: '#111827', text: '#1f2937', dim: '#6b7280', faint: '#9ca3af', line: '#e5e7eb', soft: '#f3f4f6', green: '#15803d', red: '#b91c1c', blue: '#1d4ed8', orange: '#b45309', navy: '#1f3864' };
const TONE: Record<FinTone, string> = { in: C.green, out: C.red, move: C.blue, warn: C.orange, ink: C.ink, dim: C.dim, good: C.green, bad: C.red };
const TINT: Record<FinTone, string> = { in: '#dcfce7', out: '#fee2e2', move: '#dbeafe', warn: '#ffedd5', ink: '#f3f4f6', dim: '#f3f4f6', good: '#dcfce7', bad: '#fee2e2' };

export interface FinTile {
  label: string;
  value: string;
  sub?: string;
  tone: FinTone;
}
export interface FinBar {
  label: string;
  fils: number;
  text: string;
  tone: FinTone;
  kind?: 'total' | 'up' | 'down';
}
export interface FinPic {
  n: number;
  src: string;
  /** «Photo 3» — a link to its page. */
  label?: string;
}
export interface FinLine {
  /** Left column: a time, a day. */
  when: string;
  what: string;
  sub?: string;
  amount: string;
  tone: FinTone;
  after?: string;
  afterTone?: FinTone;
  flag?: { text: string; tone: FinTone };
  pics?: FinPic[];
  shade?: boolean;
}
export interface FinAdvance {
  no: string;
  status: { text: string; tone: FinTone };
  facts: string[];
  figures: { label: string; value: string; tone: FinTone }[];
  /** 0–100 */
  pct: number;
  pctText: string;
  timelineTitle: string;
  timelineHeads: [string, string, string, string];
  timeline: { date: string; in: string; out: string; outTone: FinTone; left: string; leftTone: FinTone }[];
  linkedTitle: string;
  linked: FinLine[];
  noLinks?: string;
  estimate?: { title: string; text: string; lines: FinLine[] };
}
export interface FinDay {
  title: string;
  sub: string;
  status: { text: string; tone: FinTone };
  lines: { label: string; value: string; tone: FinTone }[];
  ops: FinLine[];
  note?: string;
}
export interface FinExpense {
  what: string;
  amount: string;
  tone: FinTone;
  rows: string[];
  receipt: { text: string; tone: FinTone; pics: FinPic[] };
  flags: string[];
}
export interface FinPdfView {
  garage: string;
  logo?: string;
  title: string;
  period: string;
  made: string;
  status: { text: string; tone: FinTone };
  sections: [string, string, string, string, string, string, string];
  tiles: FinTile[];
  /** Other cash receipts and corrections — under the eight figures, only when there were any. */
  also?: { title: string; items: { label: string; value: string; tone: FinTone }[] };
  storyTitle: string;
  story: string[];
  equation: string;
  waterfallTitle: string;
  waterfall: FinBar[];
  balanceTitle: string;
  balance: { label: string; fils: number; text: string }[];
  categoriesTitle: string;
  categories: FinBar[];
  owner: {
    rule?: string;
    unconfirmed?: { title: string; lines: FinLine[] };
    advances: FinAdvance[];
    none?: string;
    direct?: { title: string; lines: FinLine[] };
  };
  days: ({ kind: 'day'; day: FinDay } | { kind: 'quiet'; text: string; after: string })[];
  daysEmpty?: string;
  expenses: FinExpense[];
  expensesEmpty?: string;
  /** The list's total — credit counted once (a repayment of a purchase listed too is not added). */
  expensesTotal?: { label: string; value: string; note?: string };
  credit: { heads: [string, string, string, string]; creditors: { name: string; taken: string; repaid: string; left: string }[]; total: [string, string, string, string]; note: string; lines: FinLine[]; empty?: string };
  recon: {
    countsTitle: string;
    heads: [string, string, string, string, string];
    counts: { when: string; expected: string; actual: string; diff: string; diffTone: FinTone; status: { text: string; tone: FinTone }; why?: string; later?: string }[];
    noCounts?: string;
    now: { label: string; value: string; tone: FinTone }[];
    negativeTitle?: string;
    negative: { date: string; value: string }[];
    changesTitle: string;
    changesNote: string;
    changes: { when: string; what: string; act: string; tone: FinTone; detail: string }[];
    noChanges?: string;
  };
  photos: { n: number; src: string; title: string; sub: string }[];
  noPhotos?: string;
  heads: { when: string; what: string; amount: string; after: string };
  footer: string;
  page: string;
}

const PAD = 22;
const WIDTH = 420 - PAD * 2;
const THUMB = 34;

function Section({ title, first }: { title: string; first?: boolean }) {
  return (
    <View style={{ marginTop: first ? 0 : 16, marginBottom: 6, borderBottomWidth: 1.2, borderColor: C.ink, paddingBottom: 3 }} minPresenceAhead={190}>
      <Text style={{ fontSize: 12.5, fontWeight: 'bold', color: C.ink }}>{title}</Text>
    </View>
  );
}

function Sub({ title }: { title: string }) {
  return (
    <Text style={{ fontSize: 9.4, fontWeight: 'bold', color: C.ink, marginTop: 10, marginBottom: 4 }} minPresenceAhead={40}>
      {title}
    </Text>
  );
}

function Chip({ text, tone }: { text: string; tone: FinTone }) {
  return (
    <View style={{ backgroundColor: TINT[tone], borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1.5 }}>
      <Text style={{ fontSize: 7.4, fontWeight: 'bold', color: TONE[tone] }}>{text}</Text>
    </View>
  );
}

function Thumb({ p }: { p: FinPic }) {
  return (
    <View style={{ marginRight: 5, marginTop: 3, width: THUMB + 8, alignItems: 'center' }}>
      <Link src={`#photo-${p.n}`} style={{ textDecoration: 'none' }}>
        <Image src={p.src} style={{ width: THUMB, height: THUMB, objectFit: 'cover', borderRadius: 3 }} />
      </Link>
      <Link src={`#photo-${p.n}`} style={{ textDecoration: 'none' }}>
        <Text style={{ fontSize: 6, color: C.blue, textAlign: 'center', marginTop: 1 }}>{p.label ?? String(p.n)}</Text>
      </Link>
    </View>
  );
}

function Row({ l, after = true }: { l: FinLine; after?: boolean }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', paddingVertical: 3.5, borderBottomWidth: 0.5, borderColor: C.line, backgroundColor: l.shade ? C.soft : undefined, paddingHorizontal: l.shade ? 3 : 0 }}>
      <Text style={{ width: 36, fontSize: 7.6, color: C.dim, paddingTop: 0.6 }}>{l.when}</Text>
      <View style={{ flex: 1, paddingRight: 4 }}>
        <Text style={{ fontSize: 8.6, color: C.text, fontWeight: l.shade ? 'bold' : 'normal' }}>{l.what}</Text>
        {l.sub ? <Text style={{ fontSize: 7.2, color: C.dim, marginTop: 1 }}>{l.sub}</Text> : null}
        {l.flag ? <Text style={{ fontSize: 7.2, color: TONE[l.flag.tone], fontWeight: 'bold', marginTop: 1 }}>{l.flag.text}</Text> : null}
        {l.pics?.length ? (
          <View style={{ flexDirection: 'row' }}>
            {l.pics.map((p) => (
              <Thumb key={p.n} p={p} />
            ))}
          </View>
        ) : null}
      </View>
      <Text style={{ width: 66, fontSize: 8.8, fontWeight: 'bold', color: TONE[l.tone], textAlign: 'right' }}>{l.amount}</Text>
      {after ? <Text style={{ width: 62, fontSize: 8.2, color: l.afterTone ? TONE[l.afterTone] : C.dim, textAlign: 'right' }}>{l.after ?? ''}</Text> : null}
    </View>
  );
}

function Heads({ v, after = true }: { v: FinPdfView; after?: boolean }) {
  const th = { fontSize: 6.8, fontWeight: 'bold' as const, color: C.dim };
  return (
    <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderColor: C.faint, paddingBottom: 2 }}>
      <Text style={{ ...th, width: 36 }}>{v.heads.when}</Text>
      <Text style={{ ...th, flex: 1 }}>{v.heads.what}</Text>
      <Text style={{ ...th, width: 66, textAlign: 'right' }}>{v.heads.amount}</Text>
      {after ? <Text style={{ ...th, width: 62, textAlign: 'right' }}>{v.heads.after}</Text> : null}
    </View>
  );
}

/** A titled list of operations: the title, the heads and the first row never part. */
function Lines({ title, lines, v, after = true, dense }: { title?: string; lines: FinLine[]; v: FinPdfView; after?: boolean; dense?: boolean }) {
  if (!lines.length) return null;
  const [first, ...rest] = lines;
  return (
    <View style={{ marginTop: dense ? 0 : 2 }}>
      <View wrap={false}>
        {title ? <Sub title={title} /> : null}
        <Heads v={v} after={after} />
        <Row l={first} after={after} />
      </View>
      {rest.map((l, i) => (
        <Row key={i} l={l} after={after} />
      ))}
    </View>
  );
}

function Tiles({ tiles }: { tiles: FinTile[] }) {
  const rows: FinTile[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i} wrap={false} style={{ flexDirection: 'row', marginTop: i ? 6 : 10 }}>
          {row.map((t, j) => (
            <View key={j} style={{ flex: 1, marginLeft: j ? 6 : 0, borderWidth: 0.8, borderColor: C.line, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6 }}>
              <Text style={{ fontSize: 7.4, color: C.dim, fontWeight: 'bold' }}>{t.label}</Text>
              <Text style={{ fontSize: 15, fontWeight: 'bold', color: TONE[t.tone], marginTop: 2 }}>{t.value}</Text>
              {t.sub ? <Text style={{ fontSize: 7, color: C.dim, marginTop: 1 }}>{t.sub}</Text> : null}
            </View>
          ))}
          {row.length < 2 ? <View style={{ flex: 1, marginLeft: 6 }} /> : null}
        </View>
      ))}
    </View>
  );
}

/** The waterfall: each step a bar from where the cash was to where it went; the totals from zero. */
function Waterfall({ bars }: { bars: FinBar[] }) {
  const H = 120;
  const top = 14;
  const bottom = 26;
  const levels: number[] = [0];
  let level = 0;
  const shapes = bars.map((b) => {
    let from = 0;
    let to = 0;
    if (b.kind === 'total') {
      from = 0;
      to = b.fils;
      level = b.fils;
    } else if (b.kind === 'down') {
      from = level;
      level -= b.fils;
      to = level;
    } else {
      from = level;
      level += b.fils;
      to = level;
    }
    levels.push(from, to);
    return { b, from, to };
  });
  const max = Math.max(...levels, 1);
  const min = Math.min(...levels, 0);
  const span = max - min || 1;
  const y = (f: number) => top + ((max - f) / span) * (H - top - bottom);
  const step = WIDTH / bars.length;
  const bw = Math.min(34, step * 0.62);
  return (
    <Svg width={WIDTH} height={H}>
      <Line x1={0} y1={y(0)} x2={WIDTH} y2={y(0)} stroke={C.faint} strokeWidth={0.6} />
      {shapes.map(({ b, from, to }, i) => {
        const x = i * step + (step - bw) / 2;
        const y1 = y(Math.max(from, to));
        const h = Math.max(1, Math.abs(y(from) - y(to)));
        return <Rect key={i} x={x} y={y1} width={bw} height={h} fill={TONE[b.tone]} />;
      })}
    </Svg>
  );
}

function WaterfallLabels({ bars }: { bars: FinBar[] }) {
  return (
    <View style={{ flexDirection: 'row', marginTop: -24 }}>
      {bars.map((b, i) => (
        <View key={i} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 1 }}>
          <Text style={{ fontSize: 6.6, fontWeight: 'bold', color: TONE[b.tone], textAlign: 'center' }}>{b.text}</Text>
          <Text style={{ fontSize: 5.8, color: C.dim, textAlign: 'center', marginTop: 1 }}>{b.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** The cash at the end of each day: a line, zero marked, a day below zero red. */
function BalanceChart({ points }: { points: { label: string; fils: number; text: string }[] }) {
  const H = 96;
  const left = 4;
  const right = 4;
  const top = 8;
  const bottom = 14;
  const values = points.map((p) => p.fils);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const w = WIDTH - left - right;
  const x = (i: number) => left + (points.length > 1 ? (i / (points.length - 1)) * w : w / 2);
  const y = (f: number) => top + ((max - f) / span) * (H - top - bottom);
  const path = points.map((p, i) => `${x(i).toFixed(1)},${y(p.fils).toFixed(1)}`).join(' ');
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));
  // The value at a point: every point of a short period; of a long one the first, the last, the highest and the lowest.
  const lo = values.indexOf(Math.min(...values));
  const hi = values.indexOf(Math.max(...values));
  const said = new Set(points.length <= 8 ? points.map((_, i) => i) : [0, points.length - 1, lo, hi]);
  return (
    <View>
      <View style={{ position: 'relative', width: WIDTH, height: H }}>
        <Svg width={WIDTH} height={H}>
          <Line x1={left} y1={y(0)} x2={WIDTH - right} y2={y(0)} stroke={C.faint} strokeWidth={0.6} strokeDasharray="2,2" />
          {points.length > 1 ? <Polyline points={path} stroke={C.navy} strokeWidth={1.4} fill="none" /> : null}
          {points.map((p, i) => (
            <Circle key={i} cx={x(i)} cy={y(p.fils)} r={p.fils < 0 ? 2.4 : 1.6} fill={p.fils < 0 ? C.red : C.navy} />
          ))}
        </Svg>
        {points.map((p, i) =>
          said.has(i) ? (
            <Text
              key={i}
              style={{
                position: 'absolute',
                left: Math.max(0, Math.min(WIDTH - 60, x(i) - 30)),
                top: Math.max(0, y(p.fils) - (p.fils < 0 ? -4 : 11)),
                width: 60,
                fontSize: 6.4,
                fontWeight: 'bold',
                color: p.fils < 0 ? C.red : C.navy,
                textAlign: i === 0 ? 'left' : i === points.length - 1 ? 'right' : 'center',
              }}
            >
              {p.text}
            </Text>
          ) : null,
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -10 }}>
        {points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1 ? <Text key={i} style={{ fontSize: 6, color: C.dim }}>{p.label}</Text> : null))}
      </View>
    </View>
  );
}

function Bars({ bars }: { bars: FinBar[] }) {
  const max = Math.max(...bars.map((b) => b.fils), 1);
  return (
    <View>
      {bars.map((b, i) => (
        <View key={i} wrap={false} style={{ flexDirection: 'row', alignItems: 'center', marginTop: i ? 3 : 0 }}>
          <Text style={{ width: 104, fontSize: 7.6, color: C.text }}>{b.label}</Text>
          <View style={{ flex: 1, height: 8, backgroundColor: C.soft, borderRadius: 2 }}>
            <View style={{ width: `${Math.max(1.5, (b.fils / max) * 100)}%`, height: 8, backgroundColor: TONE[b.tone], borderRadius: 2 }} />
          </View>
          <Text style={{ width: 62, fontSize: 7.8, fontWeight: 'bold', color: C.text, textAlign: 'right' }}>{b.text}</Text>
        </View>
      ))}
    </View>
  );
}

function Box({ tone, children }: { tone: FinTone; children: ReactNode }) {
  return <View style={{ borderWidth: 0.8, borderColor: TONE[tone], borderRadius: 6, padding: 7, marginTop: 6 }}>{children}</View>;
}

function AdvanceCard({ a, v }: { a: FinAdvance; v: FinPdfView }) {
  return (
    <View style={{ borderWidth: 0.8, borderColor: C.line, borderRadius: 7, padding: 8, marginTop: 8 }}>
      <View wrap={false}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 11, fontWeight: 'bold', color: C.ink }}>{a.no}</Text>
          <Chip text={a.status.text} tone={a.status.tone} />
        </View>
        {a.facts.map((f, i) => (
          <Text key={i} style={{ fontSize: 7.8, color: C.dim, marginTop: i ? 1 : 3 }}>
            {f}
          </Text>
        ))}
        <View style={{ flexDirection: 'row', marginTop: 6 }}>
          {a.figures.map((f, i) => (
            <View key={i} style={{ flex: 1 }}>
              <Text style={{ fontSize: 6.8, color: C.dim, fontWeight: 'bold' }}>{f.label}</Text>
              <Text style={{ fontSize: 10.5, fontWeight: 'bold', color: TONE[f.tone], marginTop: 1 }}>{f.value}</Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <View style={{ flex: 1, height: 7, backgroundColor: C.soft, borderRadius: 3 }}>
            <View style={{ width: `${Math.max(0, Math.min(100, a.pct))}%`, height: 7, backgroundColor: a.pct > 100 ? C.red : C.green, borderRadius: 3 }} />
          </View>
          <Text style={{ width: 70, fontSize: 7.6, fontWeight: 'bold', color: C.text, textAlign: 'right' }}>{a.pctText}</Text>
        </View>
      </View>
      <View wrap={false}>
        <Text style={{ fontSize: 7.4, fontWeight: 'bold', color: C.dim, marginTop: 7, marginBottom: 1 }}>{a.timelineTitle}</Text>
        <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderColor: C.faint, paddingBottom: 2 }}>
          {a.timelineHeads.map((h, i) => (
            <Text key={i} style={{ fontSize: 6.8, fontWeight: 'bold', color: C.dim, flex: i ? undefined : 1, width: i ? 70 : undefined, textAlign: i ? 'right' : 'left' }}>
              {h}
            </Text>
          ))}
        </View>
        {a.timeline.map((d, i) => (
          <View key={i} style={{ flexDirection: 'row', paddingVertical: 2, borderBottomWidth: 0.5, borderColor: C.line }}>
            <Text style={{ flex: 1, fontSize: 7.8, color: C.text }}>{d.date}</Text>
            <Text style={{ width: 70, fontSize: 7.8, fontWeight: 'bold', color: C.green, textAlign: 'right' }}>{d.in}</Text>
            <Text style={{ width: 70, fontSize: 7.8, fontWeight: 'bold', color: TONE[d.outTone], textAlign: 'right' }}>{d.out}</Text>
            <Text style={{ width: 70, fontSize: 7.8, fontWeight: 'bold', color: TONE[d.leftTone], textAlign: 'right' }}>{d.left}</Text>
          </View>
        ))}
      </View>
      {a.linked.length ? (
        <Lines title={a.linkedTitle} lines={a.linked} v={v} after={false} />
      ) : (
        <View wrap={false}>
          <Sub title={a.linkedTitle} />
          <Text style={{ fontSize: 7.8, color: C.dim }}>{a.noLinks}</Text>
        </View>
      )}
      {a.estimate ? (
        <Box tone="warn">
          <Text style={{ fontSize: 8, fontWeight: 'bold', color: C.orange }}>{a.estimate.title}</Text>
          <Text style={{ fontSize: 7.6, color: C.text, marginTop: 2 }}>{a.estimate.text}</Text>
          {a.estimate.lines.map((l, i) => (
            <Row key={i} l={l} after={false} />
          ))}
        </Box>
      ) : null}
    </View>
  );
}

function DayCard({ d, v }: { d: FinDay; v: FinPdfView }) {
  return (
    <View style={{ marginTop: 8, borderWidth: 0.8, borderColor: C.line, borderRadius: 7, padding: 7 }} minPresenceAhead={120}>
      <View wrap={false}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 10, fontWeight: 'bold', color: C.ink }}>{d.title}</Text>
          <Chip text={d.status.text} tone={d.status.tone} />
        </View>
        <Text style={{ fontSize: 8, color: C.dim, marginTop: 2 }}>{d.sub}</Text>
        <View style={{ marginTop: 4 }}>
          {d.lines.map((l, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 1 }}>
              <Text style={{ fontSize: 7.8, color: C.text }}>{l.label}</Text>
              <Text style={{ fontSize: 7.8, fontWeight: 'bold', color: TONE[l.tone] }}>{l.value}</Text>
            </View>
          ))}
        </View>
      </View>
      {d.note ? <Text style={{ fontSize: 7, color: C.orange, marginTop: 3 }}>{d.note}</Text> : null}
      <View style={{ marginTop: 5 }}>
        <Lines lines={d.ops} v={v} dense />
      </View>
    </View>
  );
}

function ExpenseCard({ e }: { e: FinExpense }) {
  return (
    <View wrap={false} style={{ borderBottomWidth: 0.6, borderColor: C.line, paddingVertical: 5 }}>
      <View style={{ flexDirection: 'row' }}>
        <Text style={{ flex: 1, fontSize: 9, fontWeight: 'bold', color: C.ink, paddingRight: 6 }}>{e.what}</Text>
        <Text style={{ fontSize: 9.6, fontWeight: 'bold', color: TONE[e.tone] }}>{e.amount}</Text>
      </View>
      {e.rows.map((r, i) => (
        <Text key={i} style={{ fontSize: 7.4, color: C.dim, marginTop: 1 }}>
          {r}
        </Text>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 2 }}>
        <Text style={{ fontSize: 7.4, fontWeight: 'bold', color: TONE[e.receipt.tone], marginRight: 4, marginTop: 1 }}>{e.receipt.text}</Text>
        {e.receipt.pics.map((p) => (
          <Thumb key={p.n} p={p} />
        ))}
      </View>
      {e.flags.map((f, i) => (
        <Text key={i} style={{ fontSize: 7.2, color: C.orange, fontWeight: 'bold', marginTop: 1 }}>
          {f}
        </Text>
      ))}
    </View>
  );
}

export async function renderFinanceReport(v: FinPdfView): Promise<Blob> {
  const s = v.sections;
  return renderDoc(
    (fam) => (
      <Document title={`${v.title} · ${v.period}`}>
        <Page size="A5" style={{ fontSize: 9, paddingTop: 22, paddingHorizontal: PAD, paddingBottom: 34, color: C.ink, fontFamily: fam }}>
          {/* 1 — the summary. */}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {v.logo ? <Image src={v.logo} style={{ width: 40, height: 24, objectFit: 'contain', marginRight: 8 }} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 8, fontWeight: 'bold', color: C.dim }}>{v.garage}</Text>
              <Text style={{ fontSize: 16, fontWeight: 'bold', color: C.ink, marginTop: 1 }}>{v.title}</Text>
              <Text style={{ fontSize: 9, color: C.text, marginTop: 1 }}>{v.period}</Text>
            </View>
            <Chip text={v.status.text} tone={v.status.tone} />
          </View>
          <View style={{ borderBottomWidth: 1.2, borderColor: C.ink, paddingBottom: 3, marginTop: 4, marginBottom: 2 }}>
            <Text style={{ fontSize: 7, color: C.dim, textAlign: 'right' }}>{v.made}</Text>
          </View>
          <Text style={{ fontSize: 8, fontWeight: 'bold', color: C.dim, marginTop: 6 }}>{`1 · ${s[0]}`}</Text>
          <Tiles tiles={v.tiles} />
          {v.also ? (
            <View wrap={false} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 6, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 0.8, borderColor: C.line, borderRadius: 6 }}>
              <Text style={{ fontSize: 7.4, fontWeight: 'bold', color: C.dim, marginRight: 8 }}>{v.also.title}</Text>
              {v.also.items.map((it, i) => (
                <Text key={i} style={{ fontSize: 8, color: C.text, marginRight: 12 }}>
                  {`${it.label} `}
                  <Text style={{ fontWeight: 'bold', color: TONE[it.tone] }}>{it.value}</Text>
                </Text>
              ))}
            </View>
          ) : null}
          <Text style={{ fontSize: 7, color: C.dim, marginTop: 4, textAlign: 'right' }}>{v.equation}</Text>
          <Sub title={v.storyTitle} />
          {v.story.map((line, i) => (
            <View key={i} wrap={false} style={{ flexDirection: 'row', marginTop: i ? 2 : 0 }}>
              <Text style={{ width: 9, fontSize: 8.6, color: C.dim }}>•</Text>
              <Text style={{ flex: 1, fontSize: 8.6, color: C.text }}>{line}</Text>
            </View>
          ))}
          <View wrap={false}>
            <Sub title={v.waterfallTitle} />
            <Waterfall bars={v.waterfall} />
            <WaterfallLabels bars={v.waterfall} />
          </View>
          {v.balance.length > 1 ? (
            <View wrap={false}>
              <Sub title={v.balanceTitle} />
              <BalanceChart points={v.balance} />
            </View>
          ) : null}
          {v.categories.length ? (
            <View wrap={false}>
              <Sub title={v.categoriesTitle} />
              <Bars bars={v.categories} />
            </View>
          ) : null}

          {/* 2 — the owner's money. The sections follow one another — a phone scrolls; a title never ends a page. */}
          <>
            <Section title={`2 · ${s[1]}`} />
            {v.owner.rule ? <Text style={{ fontSize: 7.8, color: C.dim }}>{v.owner.rule}</Text> : null}
            {v.owner.unconfirmed ? (
              <Box tone="warn">
                <Text style={{ fontSize: 8.4, fontWeight: 'bold', color: C.orange, marginBottom: 2 }}>{v.owner.unconfirmed.title}</Text>
                {v.owner.unconfirmed.lines.map((l, i) => (
                  <Row key={i} l={l} after={false} />
                ))}
              </Box>
            ) : null}
            {v.owner.advances.map((a) => (
              <AdvanceCard key={a.no} a={a} v={v} />
            ))}
            {v.owner.none ? <Text style={{ fontSize: 8.4, color: C.dim, marginTop: 6 }}>{v.owner.none}</Text> : null}
            {v.owner.direct ? <Lines title={v.owner.direct.title} lines={v.owner.direct.lines} v={v} after={false} /> : null}
          </>

          {/* 3 — the cash day by day. */}
          <>
            <Section title={`3 · ${s[2]}`} />
            {v.days.map((d, i) =>
              d.kind === 'day' ? (
                <DayCard key={i} d={d.day} v={v} />
              ) : (
                <View key={i} wrap={false} style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, paddingHorizontal: 7, paddingVertical: 5, backgroundColor: C.soft, borderRadius: 6 }}>
                  <Text style={{ fontSize: 8, color: C.dim }}>{d.text}</Text>
                  <Text style={{ fontSize: 8, color: C.dim, fontWeight: 'bold' }}>{d.after}</Text>
                </View>
              ),
            )}
            {v.daysEmpty ? <Text style={{ fontSize: 8.4, color: C.dim }}>{v.daysEmpty}</Text> : null}
          </>

          {/* 4 — every expense in full. */}
          <>
            <Section title={`4 · ${s[3]}`} />
            {v.expenses.map((e, i) => (
              <ExpenseCard key={i} e={e} />
            ))}
            {v.expensesTotal ? (
              <View wrap={false} style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: C.ink }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 9.4, fontWeight: 700 }}>{v.expensesTotal.label}</Text>
                  <Text style={{ fontSize: 9.4, fontWeight: 700, color: C.red }}>{v.expensesTotal.value}</Text>
                </View>
                {v.expensesTotal.note ? <Text style={{ fontSize: 7.6, color: C.dim, marginTop: 2 }}>{v.expensesTotal.note}</Text> : null}
              </View>
            ) : null}
            {v.expensesEmpty ? <Text style={{ fontSize: 8.4, color: C.dim }}>{v.expensesEmpty}</Text> : null}
          </>

          {/* 5 — credit and debt. */}
          <>
            <Section title={`5 · ${s[4]}`} />
            {v.credit.creditors.length ? (
              <View>
                <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderColor: C.faint, paddingBottom: 2 }}>
                  {v.credit.heads.map((h, i) => (
                    <Text key={i} style={{ fontSize: 6.8, fontWeight: 'bold', color: C.dim, flex: i ? undefined : 1, width: i ? 66 : undefined, textAlign: i ? 'right' : 'left' }}>
                      {h}
                    </Text>
                  ))}
                </View>
                {[...v.credit.creditors, { name: v.credit.total[0], taken: v.credit.total[1], repaid: v.credit.total[2], left: v.credit.total[3] }].map((c, i, all) => {
                  const total = i === all.length - 1;
                  return (
                    <View key={i} wrap={false} style={{ flexDirection: 'row', paddingVertical: 3, borderBottomWidth: total ? 0 : 0.5, borderTopWidth: total ? 0.8 : 0, borderColor: total ? C.faint : C.line }}>
                      <Text style={{ flex: 1, fontSize: 8.4, color: C.text, fontWeight: total ? 'bold' : 'normal' }}>{c.name}</Text>
                      <Text style={{ width: 66, fontSize: 8.4, color: C.orange, textAlign: 'right', fontWeight: total ? 'bold' : 'normal' }}>{c.taken}</Text>
                      <Text style={{ width: 66, fontSize: 8.4, color: C.red, textAlign: 'right', fontWeight: total ? 'bold' : 'normal' }}>{c.repaid}</Text>
                      <Text style={{ width: 66, fontSize: 8.6, color: C.ink, textAlign: 'right', fontWeight: 'bold' }}>{c.left}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
            <Text style={{ fontSize: 7.4, color: C.dim, marginTop: 4 }}>{v.credit.note}</Text>
            {v.credit.lines.length ? (
              <View style={{ marginTop: 6 }}>
                <Lines lines={v.credit.lines} v={v} after={false} dense />
              </View>
            ) : null}
            {v.credit.empty ? <Text style={{ fontSize: 8.4, color: C.dim, marginTop: 4 }}>{v.credit.empty}</Text> : null}
          </>

          {/* 6 — the counts, below zero, the records changed. */}
          <>
            <Section title={`6 · ${s[5]}`} />
            <View wrap={false} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {v.recon.now.map((n, i) => (
                <View key={i} style={{ width: '50%', paddingRight: 6, marginTop: 4 }}>
                  <Text style={{ fontSize: 7.2, color: C.dim, fontWeight: 'bold' }}>{n.label}</Text>
                  <Text style={{ fontSize: 11, fontWeight: 'bold', color: TONE[n.tone] }}>{n.value}</Text>
                </View>
              ))}
            </View>
            <Sub title={v.recon.countsTitle} />
            {v.recon.counts.length ? (
              <View>
                <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderColor: C.faint, paddingBottom: 2 }}>
                  {v.recon.heads.map((h, i) => (
                    <Text key={i} style={{ fontSize: 6.8, fontWeight: 'bold', color: C.dim, width: i === 0 ? 64 : i === 4 ? undefined : 62, flex: i === 4 ? 1 : undefined, textAlign: i > 0 && i < 4 ? 'right' : 'left', paddingLeft: i === 4 ? 6 : 0 }}>
                      {h}
                    </Text>
                  ))}
                </View>
                {v.recon.counts.map((c, i) => (
                  <View key={i} wrap={false} style={{ borderBottomWidth: 0.5, borderColor: C.line, paddingVertical: 3 }}>
                    <View style={{ flexDirection: 'row' }}>
                      <Text style={{ width: 64, fontSize: 7.8, color: C.text }}>{c.when}</Text>
                      <Text style={{ width: 62, fontSize: 7.8, color: C.text, textAlign: 'right' }}>{c.expected}</Text>
                      <Text style={{ width: 62, fontSize: 7.8, color: C.text, textAlign: 'right' }}>{c.actual}</Text>
                      <Text style={{ width: 62, fontSize: 7.8, fontWeight: 'bold', color: TONE[c.diffTone], textAlign: 'right' }}>{c.diff}</Text>
                      <View style={{ flex: 1, paddingLeft: 6, alignItems: 'flex-start' }}>
                        <Chip text={c.status.text} tone={c.status.tone} />
                      </View>
                    </View>
                    {c.why ? <Text style={{ fontSize: 7.2, color: C.dim, marginTop: 1, paddingLeft: 64 }}>{c.why}</Text> : null}
                    {c.later ? <Text style={{ fontSize: 7.2, color: C.orange, marginTop: 1, paddingLeft: 64 }}>{c.later}</Text> : null}
                  </View>
                ))}
              </View>
            ) : (
              <Text style={{ fontSize: 8.4, color: C.orange }}>{v.recon.noCounts}</Text>
            )}
            {v.recon.negative.length ? (
              <View wrap={false}>
                <Sub title={v.recon.negativeTitle ?? ''} />
                {v.recon.negative.map((n, i) => (
                  <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2, borderBottomWidth: 0.5, borderColor: C.line }}>
                    <Text style={{ fontSize: 8, color: C.text }}>{n.date}</Text>
                    <Text style={{ fontSize: 8, fontWeight: 'bold', color: C.red }}>{n.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <View wrap={false}>
              <Sub title={v.recon.changesTitle} />
              <Text style={{ fontSize: 7.2, color: C.dim, marginBottom: 2 }}>{v.recon.changesNote}</Text>
            </View>
            {v.recon.changes.map((c, i) => (
              <View key={i} wrap={false} style={{ borderBottomWidth: 0.5, borderColor: C.line, paddingVertical: 2.5 }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={{ width: 64, fontSize: 7.4, color: C.dim }}>{c.when}</Text>
                  <Text style={{ flex: 1, fontSize: 7.8, color: C.text }}>{c.what}</Text>
                  <Text style={{ fontSize: 7.4, fontWeight: 'bold', color: TONE[c.tone] }}>{c.act}</Text>
                </View>
                {c.detail ? <Text style={{ fontSize: 7, color: C.dim, paddingLeft: 64, marginTop: 1 }}>{c.detail}</Text> : null}
              </View>
            ))}
            {v.recon.noChanges ? <Text style={{ fontSize: 8.4, color: C.dim }}>{v.recon.noChanges}</Text> : null}
          </>

          {/* 7 — the receipts, each on its page. */}
          <View break={v.photos.length > 0}>
            <Section title={`7 · ${s[6]}`} first={v.photos.length > 0} />
            {v.noPhotos ? <Text style={{ fontSize: 8.4, color: C.dim }}>{v.noPhotos}</Text> : null}
          </View>
          {v.photos.map((p, i) => (
            <View key={p.n} break={i > 0} id={`photo-${p.n}`}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: i ? 0 : 4, marginBottom: 6 }}>
                <View style={{ backgroundColor: C.ink, borderRadius: 7, paddingHorizontal: 5, paddingVertical: 1, marginRight: 6, marginTop: 1 }}>
                  <Text style={{ fontSize: 8, fontWeight: 'bold', color: '#ffffff' }}>{p.n}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 9.4, fontWeight: 'bold', color: C.ink }}>{p.title}</Text>
                  <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1 }}>{p.sub}</Text>
                </View>
              </View>
              <Image src={p.src} style={{ width: '100%', height: i ? 470 : 430, objectFit: 'contain', objectPositionY: 0 }} />
            </View>
          ))}

          <View fixed style={{ position: 'absolute', bottom: 14, left: PAD, right: PAD, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.5, borderColor: C.line, paddingTop: 4 }}>
            <Text style={{ fontSize: 6.6, color: C.dim, flex: 1, paddingRight: 8 }}>{v.footer}</Text>
            <Text style={{ fontSize: 6.6, color: C.dim }} render={({ pageNumber, totalPages }) => v.page.replace('{{p}}', String(pageNumber)).replace('{{n}}', String(totalPages))} />
          </View>
        </Page>
      </Document>
    ),
    'sans',
  );
}
