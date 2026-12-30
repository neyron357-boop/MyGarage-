import { Document, Image, Link, Page, Path, Svg, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { renderDoc } from './documents';

/*
 * The day's money for the owner, as a PDF (v1.90.1 — domain/dayReport.ts says what, services/dayReport.ts in which words; the user:
 * «максимально по-простому… главная задача — показать движение денег… в хронологическом порядке… иконки способов оплаты… мини-превью
 * фотографии, чтобы на телефоне увеличил и рассмотрел без потери качества… детализации — внизу… всё на английском»). Read on a phone
 * in WhatsApp, so A5 — about a phone's width: the text is readable without zooming in. First what came by each way, then every money
 * of the day as it went — in and out together, the cash in hand after each cash line —, then the details, then each photo on a page
 * of its own. A photo is put in once, at the size it is kept: its preview in the line is the same picture (zoomed in, it is sharp)
 * and leads to its page. Colour says what a figure is — in green, out red, owed orange — and which way it moved (its icon).
 */

export type Tone = 'in' | 'out' | 'credit' | 'good' | 'bad' | 'warn' | 'dim' | 'ink';
/** The ways money moves, and bought on credit (no money moved). */
export type DayWayKey = 'cash' | 'card' | 'transfer' | 'cheque' | 'outside' | 'credit';

export interface DayTile {
  way: DayWayKey;
  label: string;
  value: string;
  tone: Tone;
  sub: string[];
}
export interface DayPic {
  /** Its number: the page it is on is «#photo-n». */
  n: number;
  src: string;
}
export interface DayMoveRow {
  /** HH:mm (a line typed for an earlier day — its day). */
  time: string;
  /** Its way (the icon); none — the day's start and end. */
  way?: DayWayKey;
  wayLabel?: string;
  title: string;
  sub: string[];
  flag?: { text: string; tone: Tone };
  /** «+ 500.00», «− 340.00»; none — the day's start and end. */
  amount?: string;
  tone: Tone;
  /** The cash in hand after it (a cash line, the day's start and end). */
  cash?: string;
  cashTone?: Tone;
  pics: DayPic[];
  /** The day's start and end: shaded, the cash bold. */
  edge?: boolean;
}
export interface DayJobRow {
  car: string;
  sub: string;
  invoice: string;
  total: string;
  paid: string;
  left: string;
  leftTone: Tone;
  status: string;
  statusTone: Tone;
}
export interface DayDebtBox {
  title: string;
  value: string;
  tone: Tone;
  count?: string;
  lines: { text: string; value: string; tone: Tone }[];
}
export interface DayPhoto {
  n: number;
  src: string;
  title: string;
  sub: string;
}

export interface DayView {
  garage: string;
  logo?: string;
  title: string;
  weekday: string;
  date: string;
  made: string;
  tiles: DayTile[];
  totals: { label: string; value: string; tone: Tone }[];
  moves: { title: string; sub: string; rows: DayMoveRow[] };
  details: string;
  jobs?: { title: string; rows: DayJobRow[] };
  debts: { title: string; boxes: [DayDebtBox, DayDebtBox] };
  credits?: { title: string; sub: string; rows: DayMoveRow[] };
  late?: { title: string; sub: string; rows: DayMoveRow[] };
  photos?: { title: string; list: DayPhoto[] };
  cols: { time: string; way: string; what: string; amount: string; cash: string; day: string; car: string; invoice: string; paid: string; left: string; status: string };
  footer: string;
  /** «page {{p}} of {{n}}». */
  page: string;
}

/* What the owner's papers share — this one and what the garage owes (pdf/owePaper.tsx, v1.119): the colours, a table's head, a photo's
   preview and its page, the head and the foot of a page. */
export const C = { ink: '#111827', text: '#1f2937', dim: '#6b7280', faint: '#9ca3af', line: '#e5e7eb', soft: '#f3f4f6', green: '#15803d', red: '#b91c1c', orange: '#b45309' };
export const TONE: Record<Tone, string> = { in: C.green, out: C.red, credit: C.orange, good: C.green, bad: C.red, warn: C.orange, dim: C.dim, ink: C.ink };

/** Each way its colour (the icon and its tint) — the same in every line, the tiles their legend. */
export const WAY_INK: Record<DayWayKey, string> = { cash: '#0f766e', card: '#1d4ed8', transfer: '#6d28d9', cheque: '#a16207', outside: '#334155', credit: '#c2410c' };
const WAY_TINT: Record<DayWayKey, string> = { cash: '#ccfbf1', card: '#dbeafe', transfer: '#ede9fe', cheque: '#fef3c7', outside: '#e2e8f0', credit: '#ffedd5' };
/** The app's own icons of the ways (Tabler, as `PURSE_ICON` in features/money/MoneyEntry.tsx): cash, card, bank, cheque, owner, credit. */
const WAY_PATHS: Record<DayWayKey, string[]> = {
  cash: [
    'M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3',
    'M7 10a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1l0 -8',
    'M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0',
  ],
  card: ['M3 8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3l0 -8', 'M3 10l18 0', 'M7 15l.01 0', 'M11 15l2 0'],
  transfer: ['M3 21l18 0', 'M3 10l18 0', 'M5 6l7 -3l7 3', 'M4 10l0 11', 'M20 10l0 11', 'M8 14l0 3', 'M12 14l0 3', 'M16 14l0 3'],
  cheque: [
    'M11 18h-6a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v3',
    'M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0',
    'M6 12h.01',
    'M18.42 15.61a2.1 2.1 0 1 1 2.97 2.97l-3.39 3.42h-3v-3l3.42 -3.39',
  ],
  outside: ['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h3', 'M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5', 'M19 21v1m0 -8v1'],
  credit: ['M20.866 10.45a9 9 0 1 0 -7.815 10.488', 'M12 7v5l1.5 1.5', 'M21 15h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3h-2.5', 'M19 21v1m0 -8v1'],
};

/** A5: 420 × 595 pt. */
export const PAD = 22;
const W = { time: 32, way: 54, amount: 64, cash: 62 };
const J = { invoice: 70, paid: 54, left: 54, status: 64 };
const THUMB = 38;
const PHOTO_H = 470;

export function WayIcon({ way, size }: { way: DayWayKey; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: WAY_TINT[way], alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size * 0.7} height={size * 0.7} viewBox="0 0 24 24">
        {WAY_PATHS[way].map((d, i) => (
          <Path key={i} d={d} stroke={WAY_INK[way]} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
    </View>
  );
}

function SectionHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ marginTop: 14, marginBottom: 5 }}>
      <Text style={{ fontSize: 12, fontWeight: 'bold', color: C.ink }}>{title}</Text>
      {sub ? <Text style={{ fontSize: 7.6, color: C.dim, marginTop: 1 }}>{sub}</Text> : null}
    </View>
  );
}

export function Th({ w, right, children }: { w?: number; right?: boolean; children: ReactNode }) {
  return (
    <Text style={{ ...(w ? { width: w } : { flex: 1 }), fontSize: 7, fontWeight: 'bold', color: C.dim, textAlign: right ? 'right' : 'left', paddingHorizontal: 2.5 }}>
      {children}
    </Text>
  );
}

export function HeadRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', backgroundColor: C.soft, borderRadius: 4, paddingVertical: 3.5 }}>{children}</View>;
}

/** A section's title, its column heads and its first line are one piece: a title never stays alone at the foot of a page. */
export function Lead({ children }: { children: ReactNode }) {
  return <View wrap={false}>{children}</View>;
}

/** A photo's preview: the picture itself (sharp when zoomed in), its number, a tap — its page. */
export function Thumb({ p }: { p: DayPic }) {
  return (
    <Link src={`#photo-${p.n}`} style={{ marginRight: 5, marginTop: 4, textDecoration: 'none' }}>
      <View style={{ width: THUMB, height: THUMB, borderWidth: 0.6, borderColor: C.line, borderRadius: 4.5 }}>
        <Image src={p.src} style={{ width: THUMB - 1.2, height: THUMB - 1.2, objectFit: 'cover', borderRadius: 4 }} />
        <View style={{ position: 'absolute', right: 2, bottom: 2, backgroundColor: C.ink, borderRadius: 5, paddingHorizontal: 2.5, minWidth: 10 }}>
          <Text style={{ fontSize: 6.2, fontWeight: 'bold', color: '#ffffff', textAlign: 'center' }}>{p.n}</Text>
        </View>
      </View>
    </Link>
  );
}

/** A money of the day: its time, its way, what and whose it was (and its photos), the sum, the cash in hand after it. */
function Move({ r, cashCol = true, wideTime }: { r: DayMoveRow; cashCol?: boolean; wideTime?: boolean }) {
  return (
    <View
      wrap={false}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingVertical: r.edge ? 5.5 : 5,
        ...(r.edge ? { backgroundColor: C.soft, borderRadius: 4, marginVertical: 2 } : { borderBottomWidth: 0.5, borderColor: C.line }),
      }}
    >
      <Text style={{ width: wideTime ? 36 : W.time, fontSize: 8.4, color: C.dim, paddingHorizontal: 2.5, paddingTop: 1.2 }}>{r.time}</Text>
      <View style={{ width: W.way, paddingHorizontal: 2.5, flexDirection: 'row', alignItems: 'center' }}>
        {r.way ? (
          <>
            <WayIcon way={r.way} size={13} />
            <Text style={{ fontSize: 7.4, color: WAY_INK[r.way], marginLeft: 3, flex: 1 }}>{r.wayLabel}</Text>
          </>
        ) : null}
      </View>
      <View style={{ flex: 1, paddingHorizontal: 2.5 }}>
        <Text style={{ fontSize: r.edge ? 9.8 : 9.5, fontWeight: 'bold', color: C.ink }}>{r.title}</Text>
        {r.sub.map((s, i) => (
          <Text key={i} style={{ fontSize: 8, color: C.dim, marginTop: 1.2 }}>
            {s}
          </Text>
        ))}
        {r.flag ? <Text style={{ fontSize: 7.8, fontWeight: 'bold', color: TONE[r.flag.tone], marginTop: 1.5 }}>{r.flag.text}</Text> : null}
        {r.pics.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {r.pics.map((p) => (
              <Thumb key={p.n} p={p} />
            ))}
          </View>
        ) : null}
      </View>
      <Text style={{ width: W.amount, fontSize: 9.8, fontWeight: 'bold', color: TONE[r.tone], textAlign: 'right', paddingHorizontal: 2.5 }}>{r.amount ?? ''}</Text>
      {cashCol ? (
        <Text
          style={{
            width: W.cash,
            fontSize: r.edge ? 10.2 : 9.2,
            fontWeight: r.edge ? 'bold' : 'normal',
            color: TONE[r.cashTone ?? 'ink'],
            textAlign: 'right',
            paddingHorizontal: 2.5,
          }}
        >
          {r.cash ?? ''}
        </Text>
      ) : null}
    </View>
  );
}

/** The lines after the first (it goes with the column heads — `Lead`). */
function Rest({ rows, cashCol = true, wideTime }: { rows: DayMoveRow[]; cashCol?: boolean; wideTime?: boolean }) {
  return (
    <>
      {rows.slice(1).map((r, i) => (
        <Move key={i} r={r} cashCol={cashCol} wideTime={wideTime} />
      ))}
    </>
  );
}

function MovesHead({ cols, cashCol = true, timeHead, wideTime }: { cols: DayView['cols']; cashCol?: boolean; timeHead: string; wideTime?: boolean }) {
  return (
    <HeadRow>
      <Th w={wideTime ? 36 : W.time}>{timeHead}</Th>
      <Th w={W.way}>{cols.way}</Th>
      <Th>{cols.what}</Th>
      <Th w={W.amount} right>
        {cols.amount}
      </Th>
      {cashCol ? (
        <Th w={W.cash} right>
          {cols.cash}
        </Th>
      ) : null}
    </HeadRow>
  );
}

function Tile({ t, last }: { t: DayTile; last: boolean }) {
  return (
    <View style={{ flex: 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 8, marginRight: last ? 0 : 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <WayIcon way={t.way} size={15} />
        <Text style={{ fontSize: 8.4, fontWeight: 'bold', color: C.text, marginLeft: 5 }}>{t.label}</Text>
      </View>
      <Text style={{ fontSize: 13.5, fontWeight: 'bold', color: TONE[t.tone], marginTop: 4 }}>{t.value}</Text>
      {t.sub.map((s, i) => (
        <Text key={i} style={{ fontSize: 7.4, color: C.dim, marginTop: i ? 1 : 2.5 }}>
          {s}
        </Text>
      ))}
    </View>
  );
}

function DebtBox({ b, mr }: { b: DayDebtBox; mr?: number }) {
  return (
    <View style={{ flex: 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, padding: 8, marginRight: mr ?? 0 }}>
      <Text style={{ fontSize: 8.4, color: C.dim }}>{b.title}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: 'bold', color: TONE[b.tone], marginTop: 2 }}>{b.value}</Text>
      {b.count ? <Text style={{ fontSize: 7.2, color: C.dim, marginTop: 1 }}>{b.count}</Text> : null}
      {b.lines.map((l, i) => (
        <View
          key={i}
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 4, paddingTop: 4, borderTopWidth: 0.5, borderColor: C.line }}
        >
          <Text style={{ flex: 1, fontSize: 7.6, color: C.text, paddingRight: 5 }}>{l.text}</Text>
          <Text style={{ fontSize: 8, fontWeight: 'bold', color: TONE[l.tone] }}>{l.value}</Text>
        </View>
      ))}
    </View>
  );
}

function JobRow({ r }: { r: DayJobRow }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', paddingVertical: 4.5, borderBottomWidth: 0.5, borderColor: C.line, alignItems: 'flex-start' }}>
      <View style={{ flex: 1, paddingHorizontal: 2.5 }}>
        <Text style={{ fontSize: 8.8, fontWeight: 'bold', color: C.ink }}>{r.car}</Text>
        {r.sub ? <Text style={{ fontSize: 7.4, color: C.dim, marginTop: 1.2 }}>{r.sub}</Text> : null}
      </View>
      <View style={{ width: J.invoice, paddingHorizontal: 2.5 }}>
        <Text style={{ fontSize: 7.4, color: C.dim }}>{r.invoice}</Text>
        <Text style={{ fontSize: 8.8, fontWeight: 'bold', color: C.ink, marginTop: 1 }}>{r.total}</Text>
      </View>
      <Text style={{ width: J.paid, fontSize: 8.6, color: C.ink, textAlign: 'right', paddingHorizontal: 2.5 }}>{r.paid}</Text>
      <Text style={{ width: J.left, fontSize: 8.6, fontWeight: 'bold', color: TONE[r.leftTone], textAlign: 'right', paddingHorizontal: 2.5 }}>{r.left}</Text>
      <Text style={{ width: J.status, fontSize: 7.8, fontWeight: 'bold', color: TONE[r.statusTone], paddingHorizontal: 2.5, paddingLeft: 6 }}>{r.status}</Text>
    </View>
  );
}

/** The garage and what the paper is; on the right — two lines (the day); under them, when it was made. */
export function PaperHead({ garage, logo, title, right, made }: { garage: string; logo?: string; title: string; right: [string, string]; made: string }) {
  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
          {logo ? <Image src={logo} style={{ width: 40, height: 24, objectFit: 'contain', marginRight: 8 }} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 8, fontWeight: 'bold', color: C.dim }}>{garage}</Text>
            <Text style={{ fontSize: 15, fontWeight: 'bold', color: C.ink, marginTop: 1 }}>{title}</Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 8.5, color: C.dim }}>{right[0]}</Text>
          <Text style={{ fontSize: 15, fontWeight: 'bold', color: C.ink }}>{right[1]}</Text>
        </View>
      </View>
      <View style={{ borderBottomWidth: 1.1, borderColor: C.ink, paddingBottom: 4, marginTop: 3 }}>
        <Text style={{ fontSize: 7.2, color: C.dim, textAlign: 'right' }}>{made}</Text>
      </View>
    </>
  );
}

/** Each photo on a page of its own, as large as the page lets it («#photo-n» — where its preview leads). */
export function PhotoPages({ title, list, top }: { title: string; list: DayPhoto[]; /** On a page of their own already (v1.141): the first makes no new one. */ top?: boolean }) {
  return (
    <>
      {list.map((p, i) => (
        <View key={p.n} break={!top || i > 0} id={`photo-${p.n}`}>
          <Text style={{ fontSize: 7.2, fontWeight: 'bold', color: C.dim, letterSpacing: 0.6 }}>{title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 3, marginBottom: 6 }}>
            <View style={{ backgroundColor: C.ink, borderRadius: 7, paddingHorizontal: 5, paddingVertical: 1, marginRight: 6, marginTop: 1 }}>
              <Text style={{ fontSize: 8, fontWeight: 'bold', color: '#ffffff' }}>{p.n}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 9.4, fontWeight: 'bold', color: C.ink }}>{p.title}</Text>
              <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1 }}>{p.sub}</Text>
            </View>
          </View>
          <Image src={p.src} style={{ width: '100%', height: PHOTO_H, objectFit: 'contain', objectPositionY: 0 }} />
        </View>
      ))}
    </>
  );
}

/** The foot of every page: what the sums are, «page 1 of 3». */
export function PaperFoot({ footer, page }: { footer: string; page: string }) {
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        bottom: 14,
        left: PAD,
        right: PAD,
        flexDirection: 'row',
        justifyContent: 'space-between',
        borderTopWidth: 0.5,
        borderColor: C.line,
        paddingTop: 4,
      }}
    >
      <Text style={{ fontSize: 6.6, color: C.dim, flex: 1, paddingRight: 8 }}>{footer}</Text>
      <Text
        style={{ fontSize: 6.6, color: C.dim }}
        render={({ pageNumber, totalPages }) => page.replace('{{p}}', String(pageNumber)).replace('{{n}}', String(totalPages))}
      />
    </View>
  );
}

export async function renderDayReport(v: DayView): Promise<Blob> {
  const c = v.cols;
  // The tiles, three in a row at most (a phone's width).
  const rows: DayTile[][] = [];
  for (let i = 0; i < v.tiles.length; i += 3) rows.push(v.tiles.slice(i, i + 3));
  return renderDoc(
    (fam) => (
      <Document title={`${v.title} ${v.date}`}>
        <Page size="A5" style={{ fontSize: 9, paddingTop: 22, paddingHorizontal: PAD, paddingBottom: 34, color: C.ink, fontFamily: fam }}>
          {/* The garage and the day. */}
          <PaperHead garage={v.garage} logo={v.logo} title={v.title} right={[v.weekday, v.date]} made={v.made} />

          {/* What came and went by each way. */}
          {rows.map((row, i) => (
            <View key={i} wrap={false} style={{ flexDirection: 'row', marginTop: i ? 6 : 10 }}>
              {row.map((t, j) => (
                <Tile key={j} t={t} last={j === row.length - 1} />
              ))}
              {/* An unfinished row keeps the tiles' width. */}
              {rows.length > 1 && row.length < 3 ? Array.from({ length: 3 - row.length }, (_, k) => <View key={`f${k}`} style={{ flex: 1, marginLeft: 6 }} />) : null}
            </View>
          ))}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 5 }}>
            {v.totals.map((t, i) => (
              <Text key={i} style={{ fontSize: 8.2, color: C.dim, marginLeft: i ? 12 : 0 }}>
                {t.label} <Text style={{ fontWeight: 'bold', color: TONE[t.tone] }}>{t.value}</Text>
              </Text>
            ))}
          </View>

          {/* Every money of the day as it went. */}
          <View>
            <Lead>
              <SectionHead title={v.moves.title} sub={v.moves.sub} />
              <MovesHead cols={c} timeHead={c.time} />
              <Move r={v.moves.rows[0]} />
            </Lead>
            <Rest rows={v.moves.rows} />
          </View>

          {/* The details. */}
          <View style={{ marginTop: 16, borderTopWidth: 1.1, borderColor: C.ink, paddingTop: 2 }}>
            <Text style={{ fontSize: 7.2, fontWeight: 'bold', color: C.dim, letterSpacing: 0.6 }}>{v.details}</Text>
          </View>

          {v.jobs ? (
            <View>
              <Lead>
                <SectionHead title={v.jobs.title} />
                <HeadRow>
                  <Th>{c.car}</Th>
                  <Th w={J.invoice}>{c.invoice}</Th>
                  <Th w={J.paid} right>
                    {c.paid}
                  </Th>
                  <Th w={J.left} right>
                    {c.left}
                  </Th>
                  <Text style={{ width: J.status, fontSize: 7, fontWeight: 'bold', color: C.dim, paddingHorizontal: 2.5, paddingLeft: 6 }}>{c.status}</Text>
                </HeadRow>
                <JobRow r={v.jobs.rows[0]} />
              </Lead>
              {v.jobs.rows.slice(1).map((r, i) => (
                <JobRow key={i} r={r} />
              ))}
            </View>
          ) : null}

          <View wrap={false}>
            <SectionHead title={v.debts.title} />
            <View style={{ flexDirection: 'row' }}>
              <DebtBox b={v.debts.boxes[0]} mr={6} />
              <DebtBox b={v.debts.boxes[1]} />
            </View>
          </View>

          {v.credits ? (
            <View>
              <Lead>
                <SectionHead title={v.credits.title} sub={v.credits.sub} />
                <MovesHead cols={c} cashCol={false} timeHead={c.time} />
                <Move r={v.credits.rows[0]} cashCol={false} />
              </Lead>
              <Rest rows={v.credits.rows} cashCol={false} />
            </View>
          ) : null}

          {v.late ? (
            <View>
              <Lead>
                <SectionHead title={v.late.title} sub={v.late.sub} />
                <MovesHead cols={c} cashCol={false} timeHead={c.day} wideTime />
                <Move r={v.late.rows[0]} cashCol={false} wideTime />
              </Lead>
              <Rest rows={v.late.rows} cashCol={false} wideTime />
            </View>
          ) : null}

          {/* Each photo on a page of its own, as large as the page lets it. */}
          {v.photos ? <PhotoPages title={v.photos.title} list={v.photos.list} /> : null}

          <PaperFoot footer={v.footer} page={v.page} />
        </Page>
      </Document>
    ),
    'sans',
  );
}
