import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import { C, HeadRow, Lead, PAD, PaperFoot, PaperHead, PhotoPages, Th, Thumb, WAY_INK, WayIcon, type DayPhoto, type DayPic, type DayWayKey } from './dayReport';
import { renderDoc } from './documents';

/*
 * What the garage owes one creditor, as a PDF for the owner who pays it (v1.119, the owner's notes №141–№142: «один файл пдф с инвойсами и
 * информациями за что… понятно и чисто»; «частичная оплата кредита, нужно также понятный пдф»). As the day report — A5, read on a phone in
 * WhatsApp, English. On top — whom and how much is left to pay; then each purchase: what was bought, its invoice, the car it was for;
 * one paid in part — its total, each payment, what is left; at the end — the invoices themselves, a page each. What it says —
 * domain/owePaper.ts, in which words — services/owePaper.ts.
 */

export interface OwePaidLine {
  way: DayWayKey;
  /** «22/12/2026 · Cash». */
  text: string;
  /** «part of 1,000.00 paid at once». */
  sub?: string;
  /** «− 150.00». */
  value: string;
  /** The receiver's signature. */
  signature?: string;
  pics: DayPic[];
}
export interface OwePurchase {
  /** What was bought, a line each. */
  items: string[];
  sub: string[];
  /** The sum beside it: what is left of it; of a period (v1.128) — what it came to, `state` under it says the rest. */
  left: string;
  state?: { text: string; good: boolean };
  /** What each of `items` came to, without VAT, and the VAT. */
  prices?: string[];
  vat?: { label: string; value: string };
  /** Paid in part: what it came to (`label` — when it is not the whole invoice) and each payment; of a period — the payments. */
  part?: { label?: string; total?: string; paid: OwePaidLine[]; left?: string };
  pics: DayPic[];
}
export interface OwePaperView {
  garage: string;
  logo?: string;
  title: string;
  asOf: string;
  date: string;
  made: string;
  /** Whom it is owed to; none — bought with no seller named. */
  to?: { label: string; name: string; sub?: string };
  /** The days it is of (v1.128). */
  period?: { label: string; days: string };
  tiles: { label: string; value: string; sub?: string; tone: 'ink' | 'good' | 'warn' }[];
  cols: { what: string; left: string };
  /** By month when there are two or more; else one group with no title. */
  groups: { title?: string; left?: string; rows: OwePurchase[] }[];
  words: { total: string; left: string };
  sum: { label: string; value: string; /** Nothing left to pay. */ good?: boolean };
  /** Under it: how many of his other purchases are paid in full already. */
  settled?: string;
  /** The account with him as it happened: bought, paid, what was owed after each (v1.126, №148). */
  history?: {
    title: string;
    sums: string;
    cols: { date: string; what: string; sum: string; left: string };
    before?: { text: string; left: string };
    rows: { date: string; text: string; sub: string; value: string; left: string; paid: boolean }[];
  };
  photos?: { title: string; list: DayPhoto[] };
  footer: string;
  page: string;
}

const LEFT = 76;
const PIC = 48;
const INK = { ink: C.ink, good: C.green, warn: C.orange } as const;

/** A line of a purchase paid in part: the words, the sum. */
function PartRow({ text, value, bold, color }: { text: string; value: string; bold?: boolean; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 1.6 }}>
      <Text style={{ fontSize: 8.4, fontWeight: bold ? 'bold' : 'normal', color: color ?? C.text, flex: 1, paddingRight: 6 }}>{text}</Text>
      <Text style={{ fontSize: 8.8, fontWeight: 'bold', color: color ?? C.ink }}>{value}</Text>
    </View>
  );
}

/** Too much for one page to hold together (a dozen positions and payments): it may go on to the next page. */
const tall = (r: OwePurchase) => r.items.length + 2 * (r.part?.paid.length ?? 0) > 16;

function Purchase({ r, words, pic }: { r: OwePurchase; words: OwePaperView['words']; /** The previews' column; no photo in the file — none. */ pic: number }) {
  return (
    <View wrap={tall(r)} style={{ paddingVertical: 6, borderBottomWidth: 0.5, borderColor: C.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {pic ? <View style={{ width: pic, paddingLeft: 2.5 }}>{r.pics.length ? <Thumb p={r.pics[0]} /> : null}</View> : null}
        <View style={{ flex: 1, paddingHorizontal: 2.5, paddingTop: 2 }}>
          {r.items.map((s, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: i ? 1 : 0 }}>
              <Text style={{ flex: 1, fontSize: r.items.length > 4 ? 8.4 : 9.5, fontWeight: 'bold', color: C.ink }}>{s}</Text>
              {r.prices?.[i] ? <Text style={{ fontSize: 8.4, color: C.text, paddingLeft: 6, paddingTop: r.items.length > 4 ? 0 : 0.8 }}>{r.prices[i]}</Text> : null}
            </View>
          ))}
          {r.vat ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 1 }}>
              <Text style={{ fontSize: 8, color: C.dim }}>{r.vat.label}</Text>
              <Text style={{ fontSize: 8.4, color: C.dim }}>{r.vat.value}</Text>
            </View>
          ) : null}
          {r.sub.map((s, i) => (
            <Text key={i} style={{ fontSize: 8, color: C.dim, marginTop: i ? 1.2 : 2 }}>
              {s}
            </Text>
          ))}
          {r.pics.length > 1 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {r.pics.slice(1).map((p) => (
                <Thumb key={p.n} p={p} />
              ))}
            </View>
          ) : null}
        </View>
        <View style={{ width: LEFT, paddingHorizontal: 2.5, paddingTop: 1 }}>
          <Text style={{ fontSize: 10.5, fontWeight: 'bold', color: r.state ? C.ink : C.orange, textAlign: 'right' }}>{r.left}</Text>
          {r.state ? <Text style={{ fontSize: 8, fontWeight: 'bold', color: r.state.good ? C.green : C.orange, textAlign: 'right', marginTop: 1.5 }}>{r.state.text}</Text> : null}
        </View>
      </View>
      {r.part ? (
        <View style={{ marginTop: 5, marginLeft: pic, backgroundColor: C.soft, borderRadius: 5, paddingVertical: 4, paddingLeft: 7, paddingRight: 2.5 }}>
          {r.part.total ? <PartRow text={r.part.label ?? words.total} value={r.part.total} /> : null}
          {r.part.paid.map((p, i) => (
            <View key={i} wrap={false} style={{ paddingVertical: 1.6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <WayIcon way={p.way} size={12} />
                <Text style={{ fontSize: 8.4, color: WAY_INK[p.way], marginLeft: 4, flex: 1, paddingRight: 6 }}>{p.text}</Text>
                {p.signature ? <Image src={p.signature} style={{ width: 44, height: 16, objectFit: 'contain', marginRight: 6 }} /> : null}
                <Text style={{ fontSize: 8.8, fontWeight: 'bold', color: C.green }}>{p.value}</Text>
              </View>
              {p.sub ? <Text style={{ fontSize: 7.4, color: C.dim, marginLeft: 16, marginTop: 0.5 }}>{p.sub}</Text> : null}
              {p.pics.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: 16 }}>
                  {p.pics.map((x) => (
                    <Thumb key={x.n} p={x} />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
          {r.part.left ? (
            <View style={{ borderTopWidth: 0.6, borderColor: C.faint, marginTop: 2, paddingTop: 1 }}>
              <PartRow text={words.left} value={r.part.left} bold color={C.orange} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function GroupHead({ title, left }: { title: string; left?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10, paddingBottom: 3, paddingHorizontal: 2.5, borderBottomWidth: 0.8, borderColor: C.faint }}>
      <Text style={{ fontSize: 10, fontWeight: 'bold', color: C.ink }}>{title}</Text>
      {left ? <Text style={{ fontSize: 9, fontWeight: 'bold', color: C.dim }}>{left}</Text> : null}
    </View>
  );
}

const DAY = 54;
const SUM = 66;

function HistoryRow({ date, text, sub, value, left, paid }: { date: string; text: string; sub?: string; value?: string; left: string; paid?: boolean }) {
  return (
    <View wrap={false} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 3.4, borderBottomWidth: 0.5, borderColor: C.line }}>
      <Text style={{ width: DAY, fontSize: 8.4, color: C.dim, paddingHorizontal: 2.5 }}>{date}</Text>
      <View style={{ flex: 1, paddingHorizontal: 2.5 }}>
        <Text style={{ fontSize: 8.6, fontWeight: 'bold', color: paid ? C.green : C.ink }}>{text}</Text>
        {sub ? <Text style={{ fontSize: 7.4, color: C.dim, marginTop: 0.5 }}>{sub}</Text> : null}
      </View>
      <Text style={{ width: SUM, fontSize: 8.8, fontWeight: 'bold', color: paid ? C.green : C.ink, textAlign: 'right', paddingHorizontal: 2.5 }}>{value ?? ''}</Text>
      <Text style={{ width: SUM, fontSize: 8.8, color: C.text, textAlign: 'right', paddingHorizontal: 2.5 }}>{left}</Text>
    </View>
  );
}

/** How it came to this: every purchase and every payment in their order, what was owed after each. */
function History({ h }: { h: NonNullable<OwePaperView['history']> }) {
  const [first, ...rest] = [...(h.before ? [{ date: '', text: h.before.text, sub: '', left: h.before.left, paid: false }] : []), ...h.rows];
  return (
    // (a short one is not torn between two pages)
    <View wrap={h.rows.length > 12} style={{ marginTop: 16 }}>
      <Lead>
        <Text style={{ fontSize: 11, fontWeight: 'bold', color: C.ink, paddingHorizontal: 2.5 }}>{h.title}</Text>
        <Text style={{ fontSize: 8, color: C.dim, marginTop: 2, marginBottom: 5, paddingHorizontal: 2.5 }}>{h.sums}</Text>
        <HeadRow>
          <Th w={DAY}>{h.cols.date}</Th>
          <Th>{h.cols.what}</Th>
          <Th w={SUM} right>
            {h.cols.sum}
          </Th>
          <Th w={SUM} right>
            {h.cols.left}
          </Th>
        </HeadRow>
        <HistoryRow {...first} />
      </Lead>
      {rest.map((r, i) => (
        <HistoryRow key={i} {...r} />
      ))}
    </View>
  );
}

export async function renderOwePaper(v: OwePaperView): Promise<Blob> {
  const pic = v.photos ? PIC : 0;
  return renderDoc(
    (fam) => (
      <Document title={[v.title, v.to?.name, v.date].filter(Boolean).join(' - ')}>
        <Page size="A5" style={{ fontSize: 9, paddingTop: 22, paddingHorizontal: PAD, paddingBottom: 34, color: C.ink, fontFamily: fam }}>
          <PaperHead garage={v.garage} logo={v.logo} title={v.title} right={[v.asOf, v.date]} made={v.made} />

          {/* Whom, and how much is left to pay. */}
          {v.to ? (
            <View style={{ marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 8, color: C.dim }}>{v.to.label}</Text>
                <Text style={{ fontSize: 14, fontWeight: 'bold', color: C.ink, marginTop: 1 }}>{v.to.name}</Text>
                {v.to.sub ? <Text style={{ fontSize: 8.4, color: C.dim, marginTop: 1 }}>{v.to.sub}</Text> : null}
              </View>
              {v.period ? (
                <View style={{ alignItems: 'flex-end', paddingLeft: 10 }}>
                  <Text style={{ fontSize: 8, color: C.dim }}>{v.period.label}</Text>
                  <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: C.ink, marginTop: 3 }}>{v.period.days}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <View wrap={false} style={{ flexDirection: 'row', marginTop: 9 }}>
            {v.tiles.map((t, i) => (
              <View key={i} style={{ flex: 1, borderWidth: 0.8, borderColor: C.line, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 8, marginRight: i < v.tiles.length - 1 ? 6 : 0 }}>
                <Text style={{ fontSize: 8.4, fontWeight: 'bold', color: C.text }}>{t.label}</Text>
                <Text style={{ fontSize: 13.5, fontWeight: 'bold', color: INK[t.tone], marginTop: 4 }}>{t.value}</Text>
                {t.sub ? <Text style={{ fontSize: 7.4, color: C.dim, marginTop: 2 }}>{t.sub}</Text> : null}
              </View>
            ))}
          </View>

          {/* Each purchase: what for, its invoice, what is left of it. */}
          <View style={{ marginTop: 12 }}>
            {v.groups.map((g, k) => (
              <View key={k}>
                <Lead>
                  {k === 0 ? (
                    <HeadRow>
                      <Th>{v.cols.what}</Th>
                      <Th w={LEFT} right>
                        {v.cols.left}
                      </Th>
                    </HeadRow>
                  ) : null}
                  {g.title ? <GroupHead title={g.title} left={g.left} /> : null}
                  {tall(g.rows[0]) ? null : <Purchase r={g.rows[0]} words={v.words} pic={pic} />}
                </Lead>
                {(tall(g.rows[0]) ? g.rows : g.rows.slice(1)).map((r, i) => (
                  <Purchase key={i} r={r} words={v.words} pic={pic} />
                ))}
              </View>
            ))}
          </View>
          <View wrap={false} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8, paddingTop: 6, paddingHorizontal: 2.5, borderTopWidth: 1.1, borderColor: C.ink }}>
            <Text style={{ fontSize: 11, fontWeight: 'bold', color: C.ink }}>{v.sum.label}</Text>
            <Text style={{ fontSize: 14, fontWeight: 'bold', color: v.sum.good ? C.green : C.orange }}>{v.sum.value}</Text>
          </View>

          {v.settled ? <Text style={{ fontSize: 8, color: C.dim, marginTop: 4, paddingHorizontal: 2.5 }}>{v.settled}</Text> : null}

          {v.history ? <History h={v.history} /> : null}

          {v.photos ? <PhotoPages title={v.photos.title} list={v.photos.list} /> : null}
          <PaperFoot footer={v.footer} page={v.page} />
        </Page>
      </Document>
    ),
    'sans',
  );
}
