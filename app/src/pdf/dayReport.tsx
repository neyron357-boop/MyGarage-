import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { renderDoc } from './documents';

/*
 * The day's money for the owner, as a PDF (v1.90 — domain/dayReport.ts says what, services/dayReport.ts in which words): read
 * on a phone in WhatsApp, so a size larger than the invoices', set in a sans (Noto Sans) — a statement, not a garage paper. The
 * four figures first, then what the owner should not miss, the cash box from the morning to the count beside the other ways,
 * every line in and out with whose it is and whether its receipt is there, the jobs of the day with how each stands and what it
 * earned, the day's result as «Отчёт» counts it, the debts, and what was typed today for an earlier day. Colour says what a
 * figure is — money in green, out red, owed orange — nothing else is coloured.
 */

export type Tone = 'in' | 'out' | 'credit' | 'good' | 'bad' | 'warn' | 'dim' | 'ink';

export interface DayKpi {
  label: string;
  value: string;
  tone: Tone;
  sub: string[];
}
export interface DayNote {
  text: string;
  tone: 'bad' | 'warn' | 'info';
}
export interface DayRow {
  label: string;
  value: string;
  tone?: Tone;
  sub?: string;
  strong?: boolean;
  /** A rule over it (the sum of the rows before). */
  rule?: boolean;
}
export interface DayWayRow {
  label: string;
  sub?: string;
  in: string;
  out: string;
  /** Bought on credit: owed, not paid — orange, not red. */
  outTone?: Tone;
}
export interface DayLineRow {
  time: string;
  title: string;
  who?: string;
  notes: string[];
  way: string;
  value: string;
  tone: Tone;
  proof?: { text: string; tone: Tone };
}
export interface DayJobRow {
  title: string;
  sub: string;
  tag: string;
  invoice: string;
  invoiceSub: string[];
  total: string;
  paid: string;
  paidSub?: string;
  due: string;
  dueTone: Tone;
  status: string;
  statusTone: Tone;
  profit: string;
  profitTone: Tone;
  profitSub?: string;
}
export interface DayTable {
  title: string;
  count: string;
  total: string;
  totalTone: Tone;
  rows: DayLineRow[];
  empty: string;
}

export interface DayView {
  garage: string;
  logo?: string;
  title: string;
  weekday: string;
  date: string;
  made: string;
  kpis: DayKpi[];
  cars: string;
  attentionTitle: string;
  notes: DayNote[];
  allGood?: string;
  cash: { title: string; rows: DayRow[]; note: string; noteTone: Tone };
  ways: { title: string; head: [string, string]; rows: DayWayRow[]; empty?: string };
  ins: DayTable;
  outs: DayTable;
  credits?: DayTable;
  jobs: { title: string; count: string; rows: DayJobRow[]; totals?: { label: string; total: string; paid: string; due: string; profit: string; profitTone: Tone }; empty: string };
  result: { title: string; sub: string; rows: DayRow[] };
  debts: { title: string; rows: DayRow[] };
  late?: { title: string; sub: string; rows: DayLineRow[] };
  cols: {
    time: string;
    what: string;
    inWhat: string;
    outWhat: string;
    way: string;
    sum: string;
    proof: string;
    job: string;
    invoice: string;
    paid: string;
    due: string;
    status: string;
    profit: string;
    day: string;
  };
  footer: string;
  /** «стр. {{p}} из {{n}}». */
  page: string;
}

const C = {
  ink: '#111827',
  text: '#1f2937',
  dim: '#6b7280',
  faint: '#9ca3af',
  line: '#e5e7eb',
  soft: '#f3f4f6',
  green: '#15803d',
  red: '#b91c1c',
  orange: '#b45309',
  warnBg: '#fff7ed',
  warnLine: '#fed7aa',
  goodBg: '#f0fdf4',
  goodLine: '#bbf7d0',
};
const TONE: Record<Tone, string> = { in: C.green, out: C.red, credit: C.orange, good: C.green, bad: C.red, warn: C.orange, dim: C.dim, ink: C.ink };
const DOT: Record<DayNote['tone'], string> = { bad: C.red, warn: C.orange, info: C.dim };

const W = { time: 34, way: 66, proof: 72, sum: 74, day: 50 };
const J = { invoice: 92, paid: 62, due: 62, status: 86, profit: 62 };

function Box({ children, flex, mr }: { children: ReactNode; flex?: number; mr?: number }) {
  return <View style={{ flex: flex ?? 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, padding: 10, marginRight: mr ?? 0 }}>{children}</View>;
}

function BoxTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ marginBottom: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: 'bold', color: C.ink }}>{title}</Text>
      {sub ? <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1 }}>{sub}</Text> : null}
    </View>
  );
}

function Row({ r }: { r: DayRow }) {
  return (
    <View wrap={false} style={{ paddingVertical: 3.2, borderTopWidth: r.rule ? 0.8 : 0, borderColor: C.text, marginTop: r.rule ? 3 : 0, paddingTop: r.rule ? 5 : 3.2 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={{ fontSize: r.strong ? 10.5 : 9.5, fontWeight: r.strong ? 'bold' : 'normal', color: C.text, flex: 1, paddingRight: 6 }}>{r.label}</Text>
        <Text style={{ fontSize: r.strong ? 11 : 9.5, fontWeight: r.strong ? 'bold' : 'normal', color: r.tone ? TONE[r.tone] : C.ink }}>{r.value}</Text>
      </View>
      {r.sub ? <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1 }}>{r.sub}</Text> : null}
    </View>
  );
}

function SectionHead({ title, right, rightTone }: { title: string; right?: string; rightTone?: Tone }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 16, marginBottom: 5 }}>
      <Text style={{ fontSize: 12.5, fontWeight: 'bold', color: C.ink }}>{title}</Text>
      {right ? <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: rightTone ? TONE[rightTone] : C.dim }}>{right}</Text> : null}
    </View>
  );
}

function Th({ w, right, children }: { w?: number; right?: boolean; children: ReactNode }) {
  return (
    <Text style={{ ...(w ? { width: w } : { flex: 1 }), fontSize: 7.8, fontWeight: 'bold', color: C.dim, textAlign: right ? 'right' : 'left', paddingHorizontal: 3 }}>
      {children}
    </Text>
  );
}

function HeadRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', backgroundColor: C.soft, borderRadius: 4, paddingVertical: 4 }}>{children}</View>;
}

/** A section's title, its column heads and its first row are one piece: a title never stays alone at the foot of a page. */
function Lead({ children }: { children: ReactNode }) {
  return <View wrap={false}>{children}</View>;
}

function Empty({ text }: { text: string }) {
  return <Text style={{ fontSize: 9.5, color: C.dim, paddingVertical: 6, paddingHorizontal: 3 }}>{text}</Text>;
}

function Badge({ text, tone }: { text: string; tone: Tone }) {
  return (
    <View style={{ alignSelf: 'flex-start', borderWidth: 0.7, borderColor: TONE[tone], borderRadius: 3, paddingHorizontal: 3, paddingVertical: 0.5 }}>
      <Text style={{ fontSize: 7.2, color: TONE[tone] }}>{text}</Text>
    </View>
  );
}

/** A line of money: its time, what and whose it was, the notes under it, the way, the receipt or signature, the sum. */
function Line({ r, proof, dayCol }: { r: DayLineRow; proof: boolean; dayCol?: boolean }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 0.5, borderColor: C.line, alignItems: 'flex-start' }}>
      <Text style={{ width: dayCol ? W.day : W.time, fontSize: 8.5, color: C.dim, paddingHorizontal: 3, paddingTop: 1 }}>{r.time}</Text>
      <View style={{ flex: 1, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 9.8, fontWeight: 'bold', color: C.ink }}>{r.title}</Text>
        {r.who ? <Text style={{ fontSize: 9, color: C.text, marginTop: 1.5 }}>{r.who}</Text> : null}
        {r.notes.map((n, i) => (
          <Text key={i} style={{ fontSize: 8, color: C.dim, marginTop: 1.5 }}>
            {n}
          </Text>
        ))}
      </View>
      <Text style={{ width: W.way, fontSize: 8.6, color: C.text, paddingHorizontal: 3, paddingTop: 1 }}>{r.way}</Text>
      {proof ? <View style={{ width: W.proof, paddingHorizontal: 3, paddingTop: 1 }}>{r.proof ? <Badge text={r.proof.text} tone={r.proof.tone} /> : null}</View> : null}
      <Text style={{ width: W.sum, fontSize: 10, fontWeight: 'bold', color: TONE[r.tone], textAlign: 'right', paddingHorizontal: 3 }}>{r.value}</Text>
    </View>
  );
}

function Table({ t, what, cols, proof }: { t: DayTable; what: string; cols: DayView['cols']; proof?: boolean }) {
  return (
    <View>
      <Lead>
        <SectionHead title={t.title} right={t.rows.length ? `${t.count} · ${t.total}` : undefined} rightTone={t.totalTone} />
        {t.rows.length ? (
          <>
            <HeadRow>
              <Th w={W.time}>{cols.time}</Th>
              <Th>{what}</Th>
              <Th w={W.way}>{cols.way}</Th>
              {proof ? <Th w={W.proof}>{cols.proof}</Th> : null}
              <Th w={W.sum} right>
                {cols.sum}
              </Th>
            </HeadRow>
            <Line r={t.rows[0]} proof={!!proof} />
          </>
        ) : (
          <Empty text={t.empty} />
        )}
      </Lead>
      {t.rows.slice(1).map((r, i) => (
        <Line key={i} r={r} proof={!!proof} />
      ))}
    </View>
  );
}

function Kpi({ k, last }: { k: DayKpi; last: boolean }) {
  return (
    <View style={{ flex: 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10, marginRight: last ? 0 : 7 }}>
      <Text style={{ fontSize: 8.5, color: C.dim }}>{k.label}</Text>
      <Text style={{ fontSize: 15.5, fontWeight: 'bold', color: TONE[k.tone], marginTop: 3 }}>{k.value}</Text>
      {k.sub.map((s, i) => (
        <Text key={i} style={{ fontSize: 7.6, color: C.dim, marginTop: i ? 1 : 4 }}>
          {s}
        </Text>
      ))}
    </View>
  );
}

function JobRow({ r }: { r: DayJobRow }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 0.5, borderColor: C.line, alignItems: 'flex-start' }}>
      <View style={{ flex: 1, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 9.6, fontWeight: 'bold', color: C.ink }}>{r.title}</Text>
        <Text style={{ fontSize: 8.4, color: C.text, marginTop: 1.5 }}>{r.sub}</Text>
        <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1.5 }}>{r.tag}</Text>
      </View>
      <View style={{ width: J.invoice, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 8.4, color: C.text }}>{r.invoice}</Text>
        <Text style={{ fontSize: 9.6, fontWeight: 'bold', color: C.ink, marginTop: 1.5 }}>{r.total}</Text>
        {r.invoiceSub.map((s, i) => (
          <Text key={i} style={{ fontSize: 7.8, color: C.dim, marginTop: 1 }}>
            {s}
          </Text>
        ))}
      </View>
      <View style={{ width: J.paid, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 9.4, color: C.ink, textAlign: 'right' }}>{r.paid}</Text>
        {r.paidSub ? <Text style={{ fontSize: 7.8, color: C.green, textAlign: 'right', marginTop: 1 }}>{r.paidSub}</Text> : null}
      </View>
      <Text style={{ width: J.due, fontSize: 9.4, fontWeight: 'bold', color: TONE[r.dueTone], textAlign: 'right', paddingHorizontal: 3 }}>{r.due}</Text>
      <Text style={{ width: J.status, fontSize: 8.6, fontWeight: 'bold', color: TONE[r.statusTone], paddingHorizontal: 3, paddingLeft: 8 }}>{r.status}</Text>
      <View style={{ width: J.profit, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 9.4, fontWeight: 'bold', color: TONE[r.profitTone], textAlign: 'right' }}>{r.profit}</Text>
        {r.profitSub ? <Text style={{ fontSize: 7.2, color: C.orange, textAlign: 'right', marginTop: 1 }}>{r.profitSub}</Text> : null}
      </View>
    </View>
  );
}

export async function renderDayReport(v: DayView): Promise<Blob> {
  const c = v.cols;
  return renderDoc(
    (fam) => (
      <Document title={`${v.title} ${v.date}`}>
        <Page size="A4" style={{ fontSize: 9.5, paddingTop: 28, paddingHorizontal: 30, paddingBottom: 42, color: C.ink, fontFamily: fam }}>
          {/* The garage and the day. */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              {v.logo ? <Image src={v.logo} style={{ width: 54, height: 30, objectFit: 'contain', marginRight: 10 }} /> : null}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: C.dim }}>{v.garage}</Text>
                <Text style={{ fontSize: 19, fontWeight: 'bold', color: C.ink, marginTop: 1 }}>{v.title}</Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 10, color: C.dim }}>{v.weekday}</Text>
              <Text style={{ fontSize: 19, fontWeight: 'bold', color: C.ink }}>{v.date}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1.2, borderColor: C.ink, paddingBottom: 6, marginTop: 4 }}>
            <Text style={{ fontSize: 8.5, color: C.dim }}>{v.cars}</Text>
            <Text style={{ fontSize: 8.5, color: C.dim }}>{v.made}</Text>
          </View>

          {/* The four figures. */}
          <View style={{ flexDirection: 'row', marginTop: 12 }}>
            {v.kpis.map((k, i) => (
              <Kpi key={i} k={k} last={i === v.kpis.length - 1} />
            ))}
          </View>

          {/* What the owner should not miss — or that all is in order. */}
          {v.notes.length ? (
            <View
              wrap={false}
              style={{ marginTop: 12, backgroundColor: C.warnBg, borderWidth: 0.8, borderColor: C.warnLine, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 11 }}
            >
              <Text style={{ fontSize: 11, fontWeight: 'bold', color: C.orange, marginBottom: 4 }}>{v.attentionTitle}</Text>
              {v.notes.map((n, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: i ? 3.5 : 1 }}>
                  <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: DOT[n.tone], marginTop: 4, marginRight: 7 }} />
                  <Text style={{ flex: 1, fontSize: 9.6, color: C.ink }}>{n.text}</Text>
                </View>
              ))}
            </View>
          ) : v.allGood ? (
            <View
              wrap={false}
              style={{ marginTop: 12, backgroundColor: C.goodBg, borderWidth: 0.8, borderColor: C.goodLine, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 11 }}
            >
              <Text style={{ fontSize: 9.8, fontWeight: 'bold', color: C.green }}>{v.allGood}</Text>
            </View>
          ) : null}

          {/* The cash box from the morning to the count, and the other ways beside it. */}
          <View wrap={false} style={{ flexDirection: 'row', marginTop: 12 }}>
            <Box mr={8}>
              <BoxTitle title={v.cash.title} />
              {v.cash.rows.map((r, i) => (
                <Row key={i} r={r} />
              ))}
              <Text style={{ fontSize: 8.4, color: TONE[v.cash.noteTone], marginTop: 6, fontWeight: 'bold' }}>{v.cash.note}</Text>
            </Box>
            <Box>
              <BoxTitle title={v.ways.title} />
              {v.ways.rows.length ? (
                <>
                  <View style={{ flexDirection: 'row', paddingBottom: 3, borderBottomWidth: 0.5, borderColor: C.line }}>
                    <Text style={{ flex: 1 }}> </Text>
                    <Text style={{ width: 70, fontSize: 7.8, color: C.dim, textAlign: 'right' }}>{v.ways.head[0]}</Text>
                    <Text style={{ width: 70, fontSize: 7.8, color: C.dim, textAlign: 'right' }}>{v.ways.head[1]}</Text>
                  </View>
                  {v.ways.rows.map((r, i) => (
                    <View
                      key={i}
                      style={{
                        flexDirection: 'row',
                        paddingVertical: 3.4,
                        borderBottomWidth: i === v.ways.rows.length - 1 ? 0 : 0.5,
                        borderColor: C.line,
                        alignItems: 'flex-start',
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 9.5, color: C.text }}>{r.label}</Text>
                        {r.sub ? <Text style={{ fontSize: 7.6, color: C.dim, marginTop: 1 }}>{r.sub}</Text> : null}
                      </View>
                      <Text style={{ width: 70, fontSize: 9.5, color: r.in === '—' ? C.faint : C.green, textAlign: 'right' }}>{r.in}</Text>
                      <Text style={{ width: 70, fontSize: 9.5, color: r.out === '—' ? C.faint : TONE[r.outTone ?? 'out'], textAlign: 'right' }}>{r.out}</Text>
                    </View>
                  ))}
                </>
              ) : (
                <Empty text={v.ways.empty ?? ''} />
              )}
            </Box>
          </View>

          {/* Every line in and out. */}
          <Table t={v.ins} what={c.inWhat} cols={c} />
          <Table t={v.outs} what={c.outWhat} cols={c} proof />
          {v.credits ? <Table t={v.credits} what={c.outWhat} cols={c} proof /> : null}

          {/* The jobs of the day. */}
          <View>
            <Lead>
              <SectionHead title={v.jobs.title} right={v.jobs.rows.length ? v.jobs.count : undefined} />
              {v.jobs.rows.length ? (
                <>
                  <HeadRow>
                    <Th>{c.job}</Th>
                    <Th w={J.invoice}>{c.invoice}</Th>
                    <Th w={J.paid} right>
                      {c.paid}
                    </Th>
                    <Th w={J.due} right>
                      {c.due}
                    </Th>
                    <Text style={{ width: J.status, fontSize: 7.8, fontWeight: 'bold', color: C.dim, paddingHorizontal: 3, paddingLeft: 8 }}>{c.status}</Text>
                    <Th w={J.profit} right>
                      {c.profit}
                    </Th>
                  </HeadRow>
                  <JobRow r={v.jobs.rows[0]} />
                </>
              ) : (
                <Empty text={v.jobs.empty} />
              )}
            </Lead>
            {v.jobs.rows.length ? (
              <>
                {v.jobs.rows.slice(1).map((r, i) => (
                  <JobRow key={i} r={r} />
                ))}
                {v.jobs.totals ? (
                  <View wrap={false} style={{ flexDirection: 'row', paddingVertical: 5, borderTopWidth: 0.8, borderColor: C.text }}>
                    <Text style={{ flex: 1, fontSize: 9.6, fontWeight: 'bold', paddingHorizontal: 3 }}>{v.jobs.totals.label}</Text>
                    <Text style={{ width: J.invoice, fontSize: 9.6, fontWeight: 'bold', paddingHorizontal: 3 }}>{v.jobs.totals.total}</Text>
                    <Text style={{ width: J.paid, fontSize: 9.4, fontWeight: 'bold', textAlign: 'right', paddingHorizontal: 3 }}>{v.jobs.totals.paid}</Text>
                    <Text
                      style={{ width: J.due, fontSize: 9.4, fontWeight: 'bold', textAlign: 'right', paddingHorizontal: 3, color: v.jobs.totals.due === '0.00' ? C.ink : C.orange }}
                    >
                      {v.jobs.totals.due}
                    </Text>
                    <Text style={{ width: J.status, paddingHorizontal: 3 }}> </Text>
                    <Text style={{ width: J.profit, fontSize: 9.4, fontWeight: 'bold', textAlign: 'right', paddingHorizontal: 3, color: TONE[v.jobs.totals.profitTone] }}>
                      {v.jobs.totals.profit}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          {/* The day's result and the debts. */}
          <View wrap={false} style={{ flexDirection: 'row', marginTop: 16 }}>
            <Box mr={8}>
              <BoxTitle title={v.result.title} sub={v.result.sub} />
              {v.result.rows.map((r, i) => (
                <Row key={i} r={r} />
              ))}
            </Box>
            <Box>
              <BoxTitle title={v.debts.title} />
              {v.debts.rows.map((r, i) => (
                <Row key={i} r={r} />
              ))}
            </Box>
          </View>

          {/* Typed today for an earlier day. */}
          {v.late ? (
            <View>
              <Lead>
                <SectionHead title={v.late.title} />
                <Text style={{ fontSize: 8.4, color: C.dim, marginTop: -3, marginBottom: 5 }}>{v.late.sub}</Text>
                <HeadRow>
                  <Th w={W.day}>{c.day}</Th>
                  <Th>{c.what}</Th>
                  <Th w={W.way}>{c.way}</Th>
                  <Th w={W.sum} right>
                    {c.sum}
                  </Th>
                </HeadRow>
                <Line r={v.late.rows[0]} proof={false} dayCol />
              </Lead>
              {v.late.rows.slice(1).map((r, i) => (
                <Line key={i} r={r} proof={false} dayCol />
              ))}
            </View>
          ) : null}

          <View
            fixed
            style={{
              position: 'absolute',
              bottom: 18,
              left: 30,
              right: 30,
              flexDirection: 'row',
              justifyContent: 'space-between',
              borderTopWidth: 0.5,
              borderColor: C.line,
              paddingTop: 5,
            }}
          >
            <Text style={{ fontSize: 7.4, color: C.dim, flex: 1, paddingRight: 10 }}>{v.footer}</Text>
            <Text
              style={{ fontSize: 7.4, color: C.dim }}
              render={({ pageNumber, totalPages }) => v.page.replace('{{p}}', String(pageNumber)).replace('{{n}}', String(totalPages))}
            />
          </View>
        </Page>
      </Document>
    ),
    'sans',
  );
}
