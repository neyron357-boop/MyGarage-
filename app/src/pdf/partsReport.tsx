import { Document, Font, Image, Page, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { LEGACY, NO_IMAGE, NOT_A_FINDING, NOT_RECORDED, type PartsReport, type ReportCheck, type ReportConfirm, type ReportMark, type ReportPart, type ReportPhoto, type ReportSpec, type Tone } from '../domain/parts/report';
import type { Settings } from '../domain/types';
import { renderDoc } from './documents';
import notoBold from './fonts/NotoSans-Bold.ttf?url';
import notoRegular from './fonts/NotoSans-Regular.ttf?url';
import { COLOR, GarageHeader, TitleBar } from './garage';

/*
 * «PARTS CONFIRMATION REPORT» (v1.133): what was asked for, confirmed, ordered and received of a job's parts, and by whom — for the garage,
 * a customer, a supplier. In the garage's own design (pdf/garage.tsx), English; every word comes ready from domain/parts/report.ts, this
 * file only draws. A row is never cut between sheets and a heading never stays at the foot of one without its first row. Pictures are the
 * recorded ones or the words «Image unavailable».
 */

export interface PartsReportInput {
  report: PartsReport;
  garage: Settings;
  /** The photos by their media id, as data URLs (JPEG or PNG: what a PDF can hold). */
  photos: Record<string, string>;
  lang?: 'en';
}

const FULL = 526;
const TONE: Record<Tone, string> = { ok: '#1b5e20', bad: COLOR.paid, wait: '#8a4b00', none: COLOR.label };

/* ---------- Letters ---------- */

const HINDI = /[\u0900-\u097f]/;
/** Letters no face of the garage's papers has. */
const STRANGE = /[^\P{L}\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Common}][^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Devanagari}\d()“”·:;]*/gu;
let hindiSeq = 0;

/** What can be drawn of the words: a sign no face has is said to have been there. */
function drawable(s: string): string {
  return s
    .replace(STRANGE, '(words in letters that cannot be printed here) ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe0f\ufeff]/g, '')
    .replace(/(?:(?![#*0-9©®™])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{RI}]\s*)+/gu, '(emoji) ')
    .replace(/[\p{Co}\p{Cn}\u2700-\u27bf]/gu, '')
    .trim();
}

/** A word longer than its column goes on in the next line: without a hyphen — in a part's number it would be read as its own. */
function fold(s: string, room: number): string {
  return s
    .split(' ')
    .map((w) => {
      const out: string[] = [];
      let rest = w;
      while (rest.length > 4 && ems(rest) > room) {
        let most = rest.length;
        while (most > 3 && ems(rest.slice(0, most)) > room) most -= 1;
        const cut = Math.max(rest.slice(0, most).lastIndexOf('-'), rest.slice(0, most).lastIndexOf('/')) + 1;
        const n = cut > most / 2 ? cut : most;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      return [...out, rest].join('\n');
    })
    .join(' ');
}

/** About how wide words are, in the size's own ems: capitals of Times are half as wide again as its small letters. */
const ems = (s: string) => [...s].reduce((n, c) => n + (/[a-z]/.test(c) ? 0.47 : /[0-9]/.test(c) ? 0.5 : /[\s.,:;·()/|'’-]/.test(c) ? 0.33 : 0.74), 0);
/** Words in `width` pt at `size`. */
const fit = (s: string, width: number, size: number) => fold(drawable(s), width / size);
/** How many lines they take there, rather more than fewer. */
const linesOf = (s: string, width: number, size: number) => fit(s, width, size).split('\n').reduce((n, x) => n + Math.max(1, Math.ceil((ems(x) * size * 1.08) / width)), 0);

/* ---------- Pieces ---------- */

function Label({ children, ahead = 40 }: { children: string; ahead?: number }) {
  return (
    <Text style={{ fontSize: 7.8, fontWeight: 'bold', color: COLOR.label, letterSpacing: 0.5, marginTop: 9, marginBottom: 3 }} minPresenceAhead={ahead}>
      {children}
    </Text>
  );
}

function Pair({ k, v, more, tone, w = 118, width = FULL }: { k: string; v: string; more?: string; tone?: Tone; w?: number; width?: number }) {
  const room = width - w - 6;
  return (
    <View style={{ flexDirection: 'row', width, paddingVertical: 1.4 }} wrap={false}>
      <Text style={{ width: w, color: COLOR.label, fontSize: 8.6 }}>{k}</Text>
      <View style={{ width: room }}>
        <Text style={{ fontSize: 9, color: tone ? TONE[tone] : v === NOT_RECORDED ? COLOR.label : COLOR.strong, fontWeight: tone === 'ok' || tone === 'bad' ? 'bold' : 'normal' }}>{fit(v, room, 9)}</Text>
        {more ? <Text style={{ fontSize: 8, color: COLOR.label, marginTop: 0.8 }}>{fit(more, room, 8)}</Text> : null}
      </View>
    </View>
  );
}

/** A day and its time stay in one line. */
const when = (m: { at: string }) => m.at.replace(/ (?=\d\d:)/, '\u00a0');
const person = (m: { who: string; role: string }) => (m.who === NOT_RECORDED ? NOT_RECORDED : `${m.who} (${m.role})`);
const by = (m: ReportMark) => `${person(m)}, ${when(m)} · event ${m.n}`;
const checked = (c: ReportCheck) => [c.source && `Checked against: ${c.source}`, c.mark && by(c.mark), c.note].filter(Boolean).join('. ');

interface Col<R> {
  head: string;
  w: number;
  of: (r: R) => string;
  bold?: boolean;
  color?: (r: R) => string | undefined;
}

/**
 * Rows under their heading: a row is one piece, the heading comes again on each sheet, and the label with the heading goes to the next
 * sheet when the first row has no place on this one. `whole` — a short table read across its rows: all of it on one sheet. The last rows
 * go together with what is written under the table (`children`).
 */
function Rows<R>({ label, cols, rows, size = 8, gap = 6, whole, children }: { label: string; cols: Col<R>[]; rows: R[]; size?: number; gap?: number; whole?: boolean; children?: ReactNode }) {
  const tall = (r: R) => Math.max(...cols.map((c) => linesOf(c.of(r), c.w - gap, size))) * size * 1.25 + 7;
  const high = rows.map(tall);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const one = whole && sum(high) < 600;
  // The last three rows with the words under them, unless they are a sheet of text by themselves.
  const kept = children && sum(high.slice(-3)) < 300 ? Math.max(0, rows.length - 3) : rows.length;
  const line = (r: R, i: number) => (
    <View key={i} style={{ flexDirection: 'row', borderBottomWidth: 0.6, borderColor: '#dddddd', paddingVertical: 2.6 }} wrap={false}>
      {cols.map((c) => (
        <Text key={c.head} style={{ width: c.w, paddingRight: gap, fontSize: size, fontWeight: c.bold ? 'bold' : 'normal', color: c.color?.(r) ?? COLOR.ink }}>
          {fit(c.of(r), c.w - gap, size)}
        </Text>
      ))}
    </View>
  );
  return (
    <>
      <Label ahead={Math.min(620, 24 + (one ? sum(high) : (high[0] ?? 0)))}>{label}</Label>
      <View wrap={!one}>
        <View style={{ flexDirection: 'row', borderTopWidth: 0.7, borderBottomWidth: 0.7, borderColor: COLOR.rule, paddingVertical: 2.5 }} fixed>
          {cols.map((c) => (
            <Text key={c.head} style={{ width: c.w, paddingRight: gap, fontSize: size, fontWeight: 'bold', color: COLOR.label }}>
              {c.head}
            </Text>
          ))}
        </View>
        {rows.slice(0, kept).map(line)}
        {children ? (
          <View wrap={false}>
            {rows.slice(kept).map((r, i) => line(r, kept + i))}
            {children}
          </View>
        ) : null}
      </View>
    </>
  );
}

/** A thing said plainly in a frame: an order without the mechanic's «yes». Never green, never with the confirmation's words alone. */
function Warning({ title, lines }: { title: string; lines: string[] }) {
  return (
    <View style={{ borderWidth: 1, borderColor: COLOR.paid, borderRadius: 3, paddingVertical: 5, paddingHorizontal: 8, marginTop: 7 }} wrap={false}>
      <Text style={{ fontSize: 9.6, fontWeight: 'bold', color: COLOR.paid }}>{title}</Text>
      {lines.map((x, i) => (
        <Text key={i} style={{ fontSize: 8.8, marginTop: 1.8 }}>
          {fit(x, FULL - 20, 8.8)}
        </Text>
      ))}
    </View>
  );
}

/** A data URL a PDF can hold, by its first bytes, whatever it is called; anything else is no picture here. */
const picture = (url?: string) => (url && /^data:[^,]*;base64,(?:\/9j\/|iVBORw0KGgo)/.test(url) ? url : undefined);

function Photos({ list, photos }: { list: ReportPhoto[]; photos: Record<string, string> }) {
  const w = (FULL - 20) / 3;
  if (!list.length) return <Pair k="Photos" v={NO_IMAGE} more="No photo on record" tone="none" />;
  const rows: ReportPhoto[][] = [];
  for (let i = 0; i < list.length; i += 3) rows.push(list.slice(i, i + 3));
  return (
    <>
      <Label ahead={175}>PHOTOS</Label>
      {rows.map((row, i) => {
        const any = row.some((x) => picture(photos[x.media]));
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 10, marginBottom: 7 }} wrap={false}>
            {row.map((x) => {
              const src = picture(photos[x.media]);
              return (
                <View key={x.no} style={{ width: w }}>
                  <View style={{ height: any ? 122 : 40, borderWidth: 0.6, borderColor: COLOR.boxRule, alignItems: 'center', justifyContent: 'center' }}>
                    {src ? <Image src={src} style={{ width: w - 4, height: 118, objectFit: 'contain' }} /> : <Text style={{ fontSize: 8.5, color: COLOR.label }}>{NO_IMAGE}</Text>}
                  </View>
                  <Text style={{ fontSize: 8, fontWeight: 'bold', marginTop: 2.5 }}>
                    Photo {x.no}. {x.what}
                  </Text>
                  <Text style={{ fontSize: 7.4, color: COLOR.label, marginTop: 0.8 }}>{fit(`Version ${x.ver} · ${by(x.mark)}`, w, 7.4)}</Text>
                  {x.labels.length ? <Text style={{ fontSize: 7.4, marginTop: 0.8 }}>{fit(`Marked: ${x.labels.join(', ')}`, w, 7.4)}</Text> : null}
                  {x.note ? <Text style={{ fontSize: 7.4, marginTop: 0.8 }}>{fit(x.note, w, 7.4)}</Text> : null}
                </View>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

const details = (s: ReportSpec) => (s.details.length ? s.details.map(([q, a]) => `${q} ${a}`).join('; ') : NOT_RECORDED);

function Confirmed({ c, now }: { c: ReportConfirm; now: number }) {
  return (
    <>
      <Label ahead={70}>{c.current ? `CONFIRMED VERSION (VERSION ${c.ver})` : c.ver === now ? `VERSION ${c.ver} WAS CONFIRMED, THEN TAKEN BACK BY THE MECHANIC` : `VERSION ${c.ver} WAS CONFIRMED (NOT THE PART AS IT IS NOW)`}</Label>
      <Pair k="Part" v={c.name} />
      <Pair k="Quantity" v={c.qty} />
      <Pair k="Place" v={c.place} />
      <Pair k="Characteristics" v={details(c)} />
      <Pair k="Number and car shown" v={`${c.pn === NOT_RECORDED ? 'No number' : c.pn} · ${c.car}`} />
      <Pair k="Confirmed by" v={`${c.who} (${c.role})`} more={`${c.at} · event ${c.n}`} />
      <Pair k="Method" v={c.method} />
      <Pair k="Statement" v={c.statement === NOT_RECORDED ? NOT_RECORDED : `“${c.statement}”`} />
    </>
  );
}

function Part({ p, photos }: { p: ReportPart; photos: Record<string, string> }) {
  const d = p.dispute;
  return (
    <>
      <View style={{ marginTop: 16, backgroundColor: '#f3f4f6', borderTopWidth: 1, borderColor: COLOR.rule, paddingVertical: 5, paddingHorizontal: 6, flexDirection: 'row', justifyContent: 'space-between' }} wrap={false} minPresenceAhead={90}>
        <View style={{ width: 270 }}>
          <Text style={{ fontSize: 11.5, fontWeight: 'bold', color: COLOR.strong }}>{fit(`${p.no}. ${p.name}`, 270, 11.5)}</Text>
          <Text style={{ fontSize: 8.4, color: COLOR.label, marginTop: 1.5 }}>
            Version {p.ver} · {p.stage}
          </Text>
        </View>
        <View style={{ width: 234, alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 9.2, fontWeight: 'bold', color: TONE[p.state.tone], textAlign: 'right' }}>{p.state.text}</Text>
          {p.state.more ? <Text style={{ fontSize: 8, color: COLOR.label, textAlign: 'right', marginTop: 1.5 }}>{fit(p.state.more, 234, 8)}</Text> : null}
        </View>
      </View>
      {p.warnings.map((w, i) => (
        <Warning key={i} {...w} />
      ))}

      <Label ahead={50}>REQUEST</Label>
      <Pair k={p.request.legacy ? 'Name on the job' : 'In the first words'} v={`“${p.request.text}”`} more={[p.request.lang && `Said in ${p.request.lang}`, p.request.english && `In English: “${p.request.english}”`, p.request.voice && 'Voice message on record'].filter(Boolean).join('. ')} />
      <Pair k="Requested by" v={person(p.request)} more={`${when(p.request).replace(/^b/, 'B')} · event ${p.request.n}`} />

      {p.confirmed ? <Confirmed c={p.confirmed} now={p.ver} /> : null}
      {!p.confirmed || !p.confirmed.current ? (
        <>
          <Label ahead={60}>{`THE PART AS IT IS NOW (VERSION ${p.ver}), ${p.state.text === LEGACY ? 'NO CONFIRMATION RECORD' : 'NOT CONFIRMED'}`}</Label>
          <Pair k="Part" v={p.now.name} />
          <Pair k="Quantity" v={p.now.qty} />
          <Pair k="Place" v={p.now.place} />
          <Pair k="Characteristics" v={details(p.now)} />
        </>
      ) : null}

      <Label ahead={40}>NUMBER AND CAR</Label>
      <Pair k="OEM number" v={p.now.pn} more={p.pnAfter ? 'Written after the mechanic’s confirmation: not a part of it' : undefined} />
      <Pair k="Number check" v={p.oem.text} more={checked(p.oem)} tone={p.oem.tone} />
      <Pair k="VIN fitment" v={p.vin.text} more={checked(p.vin)} tone={p.vin.tone} />
      {p.replaced.map((x, i) => (
        <Pair key={i} k="Number replaced" v={x} />
      ))}

      {p.buys.map((b, i) => (
        <Buy key={i} b={b} />
      ))}
      {!p.buys.length ? (
        <>
          <Label ahead={20}>ORDER AND RECEIPT</Label>
          <Pair k="Order" v={NOT_RECORDED} />
        </>
      ) : null}

      <Photos list={p.photos} photos={photos} />

      {d ? (
        <>
          <Rows
            label="COMPARISON"
            whole
            rows={d.rows}
            cols={[
              { head: 'Record', w: 66, of: (r) => r.label, bold: true },
              { head: 'Part', w: 110, of: (r) => r.name },
              { head: 'Qty', w: 46, of: (r) => (r.qty === NOT_RECORDED && r.k !== 'received' ? '—' : r.qty) },
              { head: 'Number', w: 82, of: (r) => r.pn },
              { head: 'By, date and time', w: 98, of: (r) => (r.mark ? `${person(r.mark)}, ${when(r.mark)}` : NOT_RECORDED) },
              { head: 'Differs', w: 88, of: (r) => r.differs.join('; ') || (r.mark ? '—' : ''), color: (r) => (r.differs.length ? COLOR.paid : undefined), bold: true },
              { head: 'Photos', w: 36, of: (r) => r.photos.join(', ') || '—' },
            ]}
          />
          <Text style={{ fontSize: 7.4, color: COLOR.label, marginTop: 2.5 }}>Ordered is set against confirmed, received against ordered, asked now against confirmed.</Text>
          <Rows
            label="POSSIBLE CAUSES BY THE RECORDS"
            rows={d.causes}
            cols={[
              { head: 'Cause', w: 250, of: (c) => c.text },
              { head: 'Recorded difference', w: 186, of: (c) => c.between ?? '—' },
              { head: 'Events', w: 90, of: (c) => c.events.map((n) => `${n}`).join(', ') || 'None' },
            ]}
          />
          <Text style={{ fontSize: 8, marginTop: 3 }}>{NOT_A_FINDING}</Text>
          <View style={{ marginTop: 5 }}>
            <Pair k="Missing on record" v={d.missing.length ? d.missing.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Nothing'} />
            {d.opened ? <Pair k="Dispute opened" v={d.opened.note} more={by(d.opened)} /> : null}
            {d.notes.map((n) => (
              <Pair key={n.n} k="Dispute note" v={n.note} more={by(n)} />
            ))}
            {d.settled ? <Pair k="Cause set by the manager" v={d.settled.causes.join('; ')} more={`${by(d.settled)}. Note: ${d.settled.note}`} /> : <Pair k="Cause set by the manager" v="Not set" />}
          </View>
        </>
      ) : null}

      <Rows
        label="CHANGE HISTORY"
        rows={p.changes}
        cols={[
          { head: 'Version', w: 74, of: (c) => c.label, bold: true },
          { head: 'What changed', w: 186, of: (c) => c.what.join('; ') || NOT_RECORDED },
          { head: 'By, date and time', w: 120, of: (c) => `${person(c.mark)}, ${when(c.mark)}` },
          { head: 'Why', w: 146, of: (c) => c.why },
        ]}
      />
      {p.earlier.length ? (
        <Rows
          label="EARLIER CONFIRMATIONS"
          rows={p.earlier}
          cols={[
            { head: 'Version', w: 74, of: (c) => `Version ${c.ver}`, bold: true },
            { head: 'What was confirmed', w: 186, of: (c) => `${c.name}, quantity ${c.qty}, ${c.pn === NOT_RECORDED ? 'no number' : c.pn}` },
            { head: 'By, date and time', w: 120, of: (c) => `${person(c)}, ${when(c)}` },
            { head: 'Method', w: 146, of: (c) => c.method },
          ]}
        />
      ) : null}
    </>
  );
}

function Buy({ b }: { b: ReportPart['buys'][number] }) {
  const o = b.order;
  const g = b.got;
  const head = `ORDER AND RECEIPT${b.title ? `, ${b.title.toUpperCase()}` : ''}${b.off ? ' (ORDER TAKEN BACK)' : ''}`;
  return (
    <>
      <Label ahead={60}>{head}</Label>
      {o ? (
        <>
          <Pair k="Ordered" v={`${o.name}, quantity ${o.qty}`} more={[`Version ${o.ver}. ${by(o.mark)}`, o.kind, o.supplier && `Supplier: ${o.supplier}`, o.note].filter(Boolean).join('. ')} />
          <Pair k="Number ordered" v={o.pn} />
          {o.open.length ? <Pair k="Not done at that time" v={o.open.join(', ').replace(/^./, (c) => c.toUpperCase())} tone="bad" /> : null}
        </>
      ) : (
        <Pair k="Ordered" v={NOT_RECORDED} />
      )}
      {g ? (
        <>
          <Pair k="Received" v={g.name === NOT_RECORDED ? 'Received; name on it not recorded' : g.name} more={[by(g.mark), g.packed, g.note].filter(Boolean).join('. ')} />
          <Pair k="Number on the box" v={g.boxPn} />
          <Pair k="Number on the part" v={g.partPn} />
          {g.pn ? <Pair k="Number received" v={g.pn} more="Where it was read is not recorded" /> : null}
        </>
      ) : (
        <Pair k="Received" v={NOT_RECORDED} />
      )}
      {b.check ? <Pair k="Check by the mechanic" v={b.check.text} more={checked(b.check)} tone={b.check.tone} /> : null}
      {b.installed ? <Pair k="Installed" v={by(b.installed)} /> : null}
      {b.returned ? <Pair k="Returned" v={by(b.returned)} more={`Reason: ${b.returned.why}`} /> : null}
    </>
  );
}

const Figure = ({ n, text, tone }: { n: number; text: string; tone?: Tone }) => (
  <View style={{ flex: 1, paddingVertical: 5, alignItems: 'center' }}>
    <Text style={{ fontSize: 15, fontWeight: 'bold', color: n && tone ? TONE[tone] : COLOR.strong }}>{n}</Text>
    <Text style={{ fontSize: 8, color: COLOR.label }}>{text}</Text>
  </View>
);

/** Whether any word of the report is in Hindi: only then its face goes into the file. */
const hindi = (r: PartsReport) => HINDI.test(JSON.stringify(r));

export async function partsReportPdf({ report: r, garage, photos }: PartsReportInput): Promise<Blob> {
  const box = (children: ReactNode) => <View style={{ flex: 1, borderWidth: 0.75, borderColor: COLOR.boxBorder, borderRadius: 4, padding: 8 }}>{children}</View>;
  const s = r.summary;
  const many = r.parts.length > 1;
  const also = [
    s.settled && `${s.settled} with a closed dispute`,
    s.rejected && `${s.rejected} rejected by the mechanic`,
    s.unconfirmedOrders && `${s.unconfirmedOrders} ordered without mechanic confirmation`,
    s.legacy && `${s.legacy} from before confirmations, with no confirmation record`,
    s.off && `${s.off} no longer on the job`,
  ].filter(Boolean);
  return renderDoc((fam) => {
    const faces = [fam].flat() as string[];
    if (hindi(r)) {
      hindiSeq += 1;
      const family = `PartsHindi${hindiSeq}`;
      Font.register({ family, fonts: [{ src: notoRegular }, { src: notoBold, fontWeight: 'bold' }] });
      faces.push(family);
    }
    return (
      <Document title={`Parts confirmation report ${r.job.number}`}>
        <Page size="A4" style={{ fontSize: 9, paddingTop: 34, paddingHorizontal: 34.5, paddingBottom: 46, color: COLOR.ink, fontFamily: faces as unknown as string }}>
          <GarageHeader s={garage} />
          <TitleBar en={r.title} ar="تقرير تأكيد قطع الغيار" />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 9 }} wrap={false}>
            {box(
              <>
                <Text style={{ fontSize: 7.5, color: COLOR.label, marginBottom: 2 }}>VEHICLE</Text>
                <Text style={{ fontSize: 10.5, fontWeight: 'bold', color: COLOR.strong }}>{fit(r.job.car, 240, 10.5)}</Text>
                <Text style={{ marginTop: 1.5 }}>VIN: {fit(r.job.vin, 200, 9)}</Text>
                <Text style={{ marginTop: 1.5 }}>Plate: {fit(r.job.plate, 200, 9)}</Text>
              </>,
            )}
            {box(
              <>
                <Text style={{ fontSize: 7.5, color: COLOR.label, marginBottom: 2 }}>JOB CARD</Text>
                <Text style={{ fontSize: 10.5, fontWeight: 'bold', color: COLOR.strong }}>№{r.job.number}</Text>
                <Text style={{ marginTop: 1.5 }}>Report: {r.at}</Text>
                <Text style={{ marginTop: 1.5 }}>Times are Dubai time (UTC+4)</Text>
              </>,
            )}
          </View>
          <View style={{ flexDirection: 'row', marginTop: 8, borderTopWidth: 0.7, borderBottomWidth: 0.7, borderColor: COLOR.boxRule }} wrap={false}>
            <Figure n={s.parts} text={s.parts === 1 ? 'Part' : 'Parts'} />
            <Figure n={s.confirmed} text="Confirmed" tone="ok" />
            <Figure n={s.waiting} text="Waiting" tone="wait" />
            <Figure n={s.disputed} text="Disputed" tone="bad" />
          </View>
          {also.length ? <Text style={{ fontSize: 8.4, marginTop: 4, textAlign: 'center' }}>Also: {also.join(' · ')}</Text> : null}

          {r.parts.map((p) => (
            <Part key={p.id} p={p} photos={photos} />
          ))}

          <View style={{ marginTop: 14 }} />
          <Rows
            label="EVENT LOG"
            size={6.9}
            gap={5}
            rows={r.log}
            cols={[
              { head: 'No.', w: 30, of: (e) => String(e.n) },
              { head: 'Date and time', w: 62, of: (e) => e.at },
              ...(many ? [{ head: 'Part', w: 22, of: (e: PartsReport['log'][number]) => String(e.part) }] : []),
              { head: 'Event', w: 82, of: (e) => e.event, bold: true },
              { head: 'Person and role', w: 78, of: (e) => person(e) },
              { head: 'Method', w: 80, of: (e) => e.method },
              { head: 'Change', w: many ? 172 : 194, of: (e) => e.change },
            ]}
          >
            <Text style={{ fontSize: 7.4, color: COLOR.label, marginTop: 6 }}>
              {r.source}
              {many ? '. Part: its number in this report.' : ''}
            </Text>
          </Rows>
          <View style={{ position: 'absolute', bottom: 18, left: 34.5, right: 34.5, fontSize: 6.8, color: COLOR.footer, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.75, borderColor: COLOR.rowRule, paddingTop: 3 }} fixed>
            <Text>
              Parts confirmation report · №{r.job.number} · {r.at}
            </Text>
            <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
          </View>
        </Page>
      </Document>
    );
  });
}
