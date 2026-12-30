import { Document, Page, Text, View } from '@react-pdf/renderer';
import { C, HeadRow, Lead, PAD, PaperFoot, PaperHead, PhotoPages, Th, Thumb, type DayPhoto, type DayPic } from './dayReport';
import { renderDoc } from './documents';

/*
 * Where one money that came in went, as a PDF for the owner (v1.141 — domain/moneyTrail.ts says what, services/moneyTrail.ts in which
 * words; the manager: «чтобы прям визуально он сразу вникал, понимал… плюс, внизу минус столько-то, потрачено на это, осталось вот
 * столько»). As the day report — A5, read on a phone in WhatsApp, English. The first page answers by itself: how much came, how much went,
 * what is left, on what, what is still not paid for this car; then the money line by line, what was left after each large on the right;
 * then every receipt on a page of its own.
 */

export interface TrailLine {
  title: string;
  sub: string[];
  /** «This car» — the money went on the car it came for. */
  mine?: string;
  amount: string;
  tone: 'in' | 'out';
  left: string;
  /** Below zero. */
  low?: boolean;
  pics: DayPic[];
}
export interface MoneyTrailView {
  garage: string;
  logo?: string;
  title: string;
  from: string;
  till: string;
  made: string;
  received: { label: string; sum: string; sub: string[]; pics: DayPic[] };
  tiles: { label: string; value: string; tone: 'in' | 'out' | 'ink' }[];
  /** The last figure is not «received − paid out» alone: a sum one under another, in place of the first two tiles. */
  math?: { label: string; value: string; tone: 'in' | 'out' | 'ink'; main?: boolean }[];
  where?: { title: string; rows: { label: string; value: string; /** Of the largest, 0…1. */ part: number; mine: boolean }[] };
  unpaid?: { title: string; sub: string; total: string; rows: { title: string; sub: string[]; left: string; pics: DayPic[] }[] };
  list: { title: string; what: string; amount: string; left: string };
  before?: { title: string; left: string };
  firstDay: string;
  first: TrailLine;
  days: { day: string; rows: TrailLine[] }[];
  /** Nothing moved after it. */
  nothing?: string;
  end: { title: string; left: string };
  photos?: { title: string; list: DayPhoto[] };
  footer: string;
  page: string;
}

const W = { amount: 72, left: 74 };
const PAGE = { fontSize: 9, paddingTop: 22, paddingHorizontal: PAD, paddingBottom: 34, color: C.ink };
const INK = { in: C.green, out: C.red, ink: C.ink } as const;
/** «This car», and its bar. */
const MINE = '#1d4ed8';

function Pics({ list }: { list: DayPic[] }) {
  return list.length ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {list.map((p) => (
        <Thumb key={p.n} p={p} />
      ))}
    </View>
  ) : null;
}

function Subs({ list, size = 8 }: { list: string[]; size?: number }) {
  return (
    <>
      {list.map((s, i) => (
        <Text key={i} style={{ fontSize: size, color: C.dim, marginTop: 1.2 }}>
          {s}
        </Text>
      ))}
    </>
  );
}

/** A money: what it was, how much, what was left after it. */
function Line({ r }: { r: TrailLine }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 5, borderBottomWidth: 0.5, borderColor: C.line }}>
      <View style={{ flex: 1, paddingHorizontal: 2.5 }}>
        <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: C.ink }}>{r.title}</Text>
        <Subs list={r.sub} />
        {r.mine ? <Text style={{ fontSize: 7.6, fontWeight: 'bold', color: MINE, marginTop: 1.5 }}>{r.mine}</Text> : null}
        <Pics list={r.pics} />
      </View>
      <Text style={{ width: W.amount, fontSize: 10, fontWeight: 'bold', color: INK[r.tone], textAlign: 'right', paddingHorizontal: 2.5 }}>{r.amount}</Text>
      <Text style={{ width: W.left, fontSize: 10, fontWeight: 'bold', color: r.low ? C.red : C.ink, textAlign: 'right', paddingHorizontal: 2.5 }}>{r.left}</Text>
    </View>
  );
}

function DayHead({ day }: { day: string }) {
  return <Text style={{ fontSize: 8.2, fontWeight: 'bold', color: C.dim, paddingHorizontal: 2.5, paddingTop: 8, paddingBottom: 2 }}>{day}</Text>;
}

/** The cash before it, the cash at the end: shaded. */
function Edge({ title, left, big }: { title: string; left: string; big?: boolean }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.soft, borderRadius: 4, paddingVertical: big ? 7 : 5, marginTop: big ? 6 : 3 }}>
      <Text style={{ flex: 1, fontSize: big ? 11 : 9, fontWeight: big ? 'bold' : 'normal', color: C.ink, paddingHorizontal: 5 }}>{title}</Text>
      <Text style={{ fontSize: big ? 13 : 9.5, fontWeight: 'bold', color: left.startsWith('−') ? C.red : C.ink, textAlign: 'right', paddingHorizontal: 2.5 }}>{left}</Text>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <Text style={{ fontSize: 12, fontWeight: 'bold', color: C.ink, marginTop: 14, marginBottom: 5 }}>{children}</Text>;
}

/** Lines (photos) on one `Page`: each break of a long one lays out all that is left of it again — 1,200 lines took a minute. */
const ROWS = 60;
const PHOTOS = 15;

/** The days in pieces of `ROWS` lines; a day cut in two goes on under its own name. */
function pieces(days: MoneyTrailView['days']): MoneyTrailView['days'][] {
  const out: MoneyTrailView['days'][] = [[]];
  let room = ROWS;
  for (const d of days)
    for (let i = 0; i < d.rows.length; ) {
      if (!room) {
        out.push([]);
        room = ROWS;
      }
      const rows = d.rows.slice(i, i + room);
      out.at(-1)!.push({ day: d.day, rows });
      i += rows.length;
      room -= rows.length;
    }
  return out;
}

function Days({ days, under }: { days: MoneyTrailView['days']; /** The day whose name stands above already. */ under?: string }) {
  return (
    <>
      {days.map((d, i) => (
        <View key={i}>
          <Lead>
            {i === 0 && d.day === under ? null : <DayHead day={d.day} />}
            <Line r={d.rows[0]} />
          </Lead>
          {d.rows.slice(1).map((r, k) => (
            <Line key={k} r={r} />
          ))}
        </View>
      ))}
    </>
  );
}

export async function renderMoneyTrail(v: MoneyTrailView): Promise<Blob> {
  const [first, ...more] = pieces(v.days);
  const photos = v.photos?.list ?? [];
  const albums = Array.from({ length: Math.ceil(photos.length / PHOTOS) }, (_, i) => photos.slice(i * PHOTOS, (i + 1) * PHOTOS));
  const head = (
    <HeadRow>
      <Th>{v.list.what}</Th>
      <Th w={W.amount} right>
        {v.list.amount}
      </Th>
      <Th w={W.left} right>
        {v.list.left}
      </Th>
    </HeadRow>
  );
  const end = <Edge title={v.end.title} left={v.end.left} big />;
  return renderDoc(
    (fam) => (
      <Document title={`${v.title} ${v.received.sum}`}>
        <Page size="A5" style={{ ...PAGE, fontFamily: fam }}>
          <PaperHead garage={v.garage} logo={v.logo} title={v.title} right={[v.from, v.till]} made={v.made} />

          {/* The money itself. */}
          <View wrap={false} style={{ marginTop: 10 }}>
            <Text style={{ fontSize: 8.4, color: C.dim }}>{v.received.label}</Text>
            <Text style={{ fontSize: 22, fontWeight: 'bold', color: C.green, marginTop: 1 }}>{v.received.sum}</Text>
            <Subs list={v.received.sub} size={8.6} />
            <Pics list={v.received.pics} />
          </View>

          {/* Came, went, left. */}
          <View wrap={false} style={{ marginTop: 9 }}>
            {v.math ? (
              <View style={{ borderWidth: 0.8, borderColor: C.line, borderRadius: 8, paddingTop: 5, overflow: 'hidden' }}>
                {v.math.map((r, i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 9, paddingVertical: 2.8 }}>
                    <Text style={{ flex: 1, fontSize: 9.6, fontWeight: r.main ? 'bold' : 'normal', color: C.text }}>{r.label}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: 'bold', color: INK[r.tone] }}>{r.value}</Text>
                  </View>
                ))}
                <View style={{ flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 9, paddingVertical: 6, marginTop: 4, borderTopWidth: 1, borderColor: C.ink }}>
                  <Text style={{ flex: 1, fontSize: 11, fontWeight: 'bold', color: C.ink }}>{v.end.title}</Text>
                  <Text style={{ fontSize: 15, fontWeight: 'bold', color: v.end.left.startsWith('−') ? C.red : C.ink }}>{v.end.left}</Text>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row' }}>
                {v.tiles.map((t, i) => (
                  <View key={i} style={{ flex: 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 8, marginRight: i < v.tiles.length - 1 ? 6 : 0 }}>
                    <Text style={{ fontSize: 8.2, fontWeight: 'bold', color: C.text }}>{t.label}</Text>
                    <Text style={{ fontSize: 13.5, fontWeight: 'bold', color: INK[t.tone], marginTop: 4 }}>{t.value}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* On what — a bar each. */}
          {v.where ? (
            <View wrap={false}>
              <SectionTitle>{v.where.title}</SectionTitle>
              {v.where.rows.map((r, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 2.6 }}>
                  <Text style={{ width: 122, fontSize: 8.8, fontWeight: r.mine ? 'bold' : 'normal', color: r.mine ? MINE : C.text, paddingRight: 6 }}>{r.label}</Text>
                  <View style={{ flex: 1, height: 8 }}>
                    <View style={{ width: `${Math.max(1.5, r.part * 100)}%`, height: 8, borderRadius: 2, backgroundColor: r.mine ? MINE : C.faint }} />
                  </View>
                  <Text style={{ width: 66, fontSize: 9.4, fontWeight: 'bold', color: C.ink, textAlign: 'right' }}>{r.value}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* What is still not paid for this very car: no money of the above went on it. */}
          {v.unpaid ? (
            <View style={{ marginTop: 12, borderWidth: 1, borderColor: C.orange, borderRadius: 8, paddingHorizontal: 8, paddingTop: 7, paddingBottom: 3 }}>
              <Lead>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <Text style={{ flex: 1, fontSize: 11, fontWeight: 'bold', color: C.orange, paddingRight: 6 }}>{v.unpaid.title}</Text>
                  <Text style={{ fontSize: 13, fontWeight: 'bold', color: C.orange }}>{v.unpaid.total}</Text>
                </View>
                <Text style={{ fontSize: 7.8, color: C.dim, marginTop: 1, marginBottom: 2 }}>{v.unpaid.sub}</Text>
              </Lead>
              {v.unpaid.rows.map((r, i) => (
                <View key={i} wrap={false} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 4.5, borderTopWidth: 0.5, borderColor: C.line }}>
                  <View style={{ flex: 1, paddingRight: 6 }}>
                    <Text style={{ fontSize: 9.2, fontWeight: 'bold', color: C.ink }}>{r.title}</Text>
                    <Subs list={r.sub} />
                    <Pics list={r.pics} />
                  </View>
                  <Text style={{ fontSize: 9.8, fontWeight: 'bold', color: C.orange }}>{r.left}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* The money line by line. */}
          <View>
            <Lead>
              <SectionTitle>{v.list.title}</SectionTitle>
              {head}
              {v.before ? <Edge title={v.before.title} left={v.before.left} /> : null}
              <DayHead day={v.firstDay} />
              <Line r={v.first} />
            </Lead>
            {v.nothing ? <Text style={{ fontSize: 9, color: C.dim, paddingHorizontal: 2.5, paddingVertical: 8 }}>{v.nothing}</Text> : null}
            <Days days={first} under={v.firstDay} />
            {more.length ? null : end}
          </View>

          <PaperFoot footer={v.footer} page={v.page} />
        </Page>
        {more.map((days, i) => (
          <Page key={i} size="A5" style={{ ...PAGE, fontFamily: fam }}>
            {head}
            <Days days={days} />
            {i === more.length - 1 ? end : null}
            <PaperFoot footer={v.footer} page={v.page} />
          </Page>
        ))}
        {albums.map((list, i) => (
          <Page key={i} size="A5" style={{ ...PAGE, fontFamily: fam }}>
            <PhotoPages title={v.photos!.title} list={list} top />
            <PaperFoot footer={v.footer} page={v.page} />
          </Page>
        ))}
      </Document>
    ),
    'sans',
  );
}
