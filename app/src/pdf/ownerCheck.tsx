import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import { createContext, useContext, type ReactNode } from 'react';
import { formatAed } from '../domain/money';
import type { OwnerCheck, OwnerLine } from '../domain/ownerCheck';
import { renderDoc } from './documents';
import { COLOR } from './garage';

/*
 * The job for the owner to check, as a PDF (v0.82, domain/ownerCheck.ts). v0.88 (the owner: «PDF очень сильно загружен
 * информацией; важно, какой поставщик, какие цены он дал и за сколько гараж продаёт; сохранить лого поставщиков и
 * помещать всё в одной странице»): one page, one table — each line, its supplier with the supplier's WhatsApp picture,
 * the supplier's price, what the garage sells it for and the difference; then what the customer pays, what went out and the
 * profit, and the VAT in one line. Words in the owner's language.
 * v1.56.9 (the owner: «цены закупок — сумма без налога, налог отдельно приплюсовать, но чтобы хаоса не было»): every amount
 * without VAT, its VAT small and grey under it; the difference and the profit — without VAT.
 * v1.62 (the owner: «нет общей суммы вместе с налогом… просто значок равно и общая сумма вместе с налогом»; «подшипники левый и
 * правый — сначала одна штука, потом 2 штуки»; «где доход без учёта налога — также с учётом налога»): under each amount «+ VAT 15.00»
 * and «= 315.00»; a line of more than one piece — «140.00 × 2» over its sum; the profit — «+ VAT» and with VAT too.
 * v1.115.1: one page again, however many lines (the three rows of an amount had taken 14 lines to a second one) — `AIR`: drawn as
 * designed; too long — the VAT and the sum with it on one row; then with less air; a job longer than any A4 — a taller page.
 */

export interface OwnerCheckWords {
  title: string;
  parts: string;
  work: string;
  extra: string;
  item: string;
  supplier: string;
  buy: string;
  sell: string;
  margin: string;
  /** v1.56.9: under the money columns' names; and «+ VAT {v}» under each amount. */
  exVat: string;
  /** v1.62: «2 шт» under a line's name. */
  pcs: string;
  plusVat: string;
  withVat: string;
  noCost: string;
  noPrice: string;
  own: string;
  outside: string;
  noSupplier: string;
  garageWork: string;
  off: string;
  discount: string;
  toClient: string;
  spent: string;
  profit: string;
  vatLine: string;
  warnUnpriced: string;
  warnNoCost: string;
  customer: string;
  footer: string;
}

export interface OwnerCheckView {
  garage: string;
  logo?: string;
  photo?: string;
  number: string;
  date: string;
  car: string;
  plate: string;
  customer: string;
  check: OwnerCheck;
  sellers: Map<string, { name: string; phone?: string; picture?: string }>;
  words: OwnerCheckWords;
}

const n = (f: number) => formatAed(f, 'en', false);
const GREEN = '#1a7f37';
const RED = '#c62828';
const ORANGE = '#b45309';
const DIM = '#6b7280';
// Read on a phone (sent in WhatsApp): a size larger than the invoices' — one page has room for a job's lines.
const WIDE = { supplier: 158, buy: 74, sell: 74, margin: 68 };
const ONE_ROW = { supplier: 122, buy: 98, sell: 98, margin: 60 };

/**
 * The air at each step, in pt — nothing said is left out and no type is made smaller. `oneRow` — «+ VAT 15.00 = 315.00» on one row: the
 * money's columns are wider for it, the supplier's narrower.
 */
const AIR = [
  { top: 26, bottom: 30, photo: [96, 60], band: 8, head: 12, group: 7, row: 5, small: 3, totals: 14, box: 8, after: 8, oneRow: false, W: WIDE },
  { top: 24, bottom: 24, photo: [84, 52], band: 8, head: 10, group: 6, row: 3.5, small: 3, totals: 12, box: 7, after: 7, oneRow: true, W: ONE_ROW },
  { top: 18, bottom: 16, photo: [64, 40], band: 5, head: 6, group: 4, row: 2, small: 2, totals: 7, box: 5, after: 4, oneRow: true, W: ONE_ROW },
] as const;
const AirContext = createContext<(typeof AIR)[number]>(AIR[0]);
const useAir = () => useContext(AirContext);
const A4_WIDTH = 595.28;

function Cell({ w, right, bold, color, size = 10, children }: { w?: number; right?: boolean; bold?: boolean; color?: string; size?: number; children: ReactNode }) {
  return <Text style={{ ...(w ? { width: w } : { flex: 1 }), fontSize: size, textAlign: right ? 'right' : 'left', fontWeight: bold ? 'bold' : 'normal', color: color ?? COLOR.ink, paddingHorizontal: 3 }}>{children}</Text>;
}

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join('');

/** A supplier's picture (its WhatsApp one), else its initials — a small circle beside its name. */
function Face({ name, picture, size = 17 }: { name: string; picture?: string; size?: number }) {
  return picture ? (
    <Image src={picture} style={{ width: size, height: size, borderRadius: size / 2, objectFit: 'cover', marginRight: 4 }} />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#e0e7ff', alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
      <Text style={{ fontSize: size * 0.42, fontWeight: 'bold', color: '#3730a3' }}>{initials(name) || '?'}</Text>
    </View>
  );
}

/** A money column's name and «without VAT» under it. */
function MoneyHead({ w, label, ex }: { w: number; label: string; ex: string }) {
  return (
    <View style={{ width: w, paddingHorizontal: 3 }}>
      <Text style={{ fontSize: 9, fontWeight: 'bold', textAlign: 'right' }}>{label}</Text>
      <Text style={{ fontSize: 7.5, color: DIM, textAlign: 'right' }}>{ex}</Text>
    </View>
  );
}

function Head({ w }: { w: OwnerCheckWords }) {
  const { W, head } = useAir();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: COLOR.bar, paddingVertical: Math.min(5, head - 3), marginTop: head, alignItems: 'center' }}>
      <Cell bold size={9}>
        {w.item}
      </Cell>
      <Cell w={W.supplier} bold size={9}>
        {w.supplier}
      </Cell>
      <MoneyHead w={W.buy} label={w.buy} ex={w.exVat} />
      <MoneyHead w={W.sell} label={w.sell} ex={w.exVat} />
      <MoneyHead w={W.margin} label={w.margin} ex={w.exVat} />
    </View>
  );
}

/**
 * An amount without VAT and, when there is VAT in it, «+ VAT 15.00» and «= 315.00» small under it (v1.62: the sum with VAT, no words —
 * just «=»). `each` — one piece, a line of more than one: «140.00 × 2» small over the sum.
 */
function Amount({ w, net, vat, words, bold, color, each, qty, minus }: { w: number; net: number; vat?: number; words: OwnerCheckWords; bold?: boolean; color?: string; each?: number; qty?: number; /** The job's discount: «−47.62 · − VAT 2.38 · = −50.00». */ minus?: boolean }) {
  const { oneRow } = useAir();
  const m = minus ? '−' : '';
  const tax = vat ? (minus ? `− ${words.plusVat.replace('+ ', '').replace('{v}', n(vat))}` : words.plusVat.replace('{v}', n(vat))) : '';
  const whole = vat ? `= ${m}${n(net + vat)}` : '';
  return (
    <View style={{ width: w, paddingHorizontal: 3 }}>
      {each !== undefined && qty !== undefined ? <Text style={{ fontSize: 7.5, textAlign: 'right', color: DIM, marginBottom: 1 }}>{`${n(each)} × ${qty}`}</Text> : null}
      <Text style={{ fontSize: 10, textAlign: 'right', fontWeight: bold ? 'bold' : 'normal', color: color ?? COLOR.ink }}>{m + n(net)}</Text>
      {!vat ? null : oneRow ? (
        <Text style={{ fontSize: 7.5, textAlign: 'right', color: DIM, marginTop: 0.5 }}>
          {`${tax} `}
          <Text style={{ color: color ?? COLOR.ink }}>{whole}</Text>
        </Text>
      ) : (
        <>
          <Text style={{ fontSize: 7.5, textAlign: 'right', color: DIM, marginTop: 1 }}>{tax}</Text>
          <Text style={{ fontSize: 7.5, textAlign: 'right', color: color ?? COLOR.ink, marginTop: 1 }}>{whole}</Text>
        </>
      )}
    </View>
  );
}

/** A group's name, a thin row in the table (parts; work and services; other costs). */
function Group({ title }: { title: string }) {
  return (
    <View style={{ paddingTop: useAir().group, paddingBottom: 2, borderBottomWidth: 0.6, borderColor: COLOR.boxRule }}>
      <Text style={{ fontSize: 8.5, fontWeight: 'bold', color: COLOR.head }}>{title.toUpperCase()}</Text>
    </View>
  );
}

function Row({ l, v }: { l: OwnerLine; v: OwnerCheckView }) {
  const { W, row } = useAir();
  const w = v.words;
  const seller = l.supplierId ? v.sellers.get(l.supplierId) : undefined;
  const margin = l.buy && l.sale.gross ? l.sale.net - l.buy.net : undefined;
  const note = [l.qty !== 1 ? w.pcs.replace('{n}', String(l.qty)) : '', l.off ? `${w.off} ${n(l.off)}` : ''].filter(Boolean).join(' · ');
  // Whose it is: the supplier (or the one who does it outside), the customer's own part, the garage's own work.
  const who = l.own ? (
    <Cell w={W.supplier} color={DIM}>
      {w.own}
    </Cell>
  ) : seller ? (
    <View style={{ width: W.supplier, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 3 }}>
      <Face name={seller.name} picture={seller.picture} />
      <Text style={{ fontSize: 9.5, flex: 1 }}>{`${seller.name}${l.outside ? ` · ${w.outside}` : ''}`}</Text>
    </View>
  ) : (
    <Cell w={W.supplier} color={l.kind === 'part' || l.outside ? ORANGE : DIM} size={9.5}>
      {l.kind === 'part' || l.outside ? w.noSupplier : w.garageWork}
    </Cell>
  );
  return (
    <View wrap={false} style={{ flexDirection: 'row', paddingVertical: row, borderBottomWidth: 0.4, borderColor: COLOR.rowRule, alignItems: 'center' }}>
      <View style={{ flex: 1, paddingHorizontal: 3 }}>
        <Text style={{ fontSize: 10, fontWeight: 'bold' }}>{l.name}</Text>
        {note ? <Text style={{ fontSize: 8.5, color: DIM, marginTop: 1 }}>{note}</Text> : null}
      </View>
      {who}
      {l.buy && !l.own ? (
        <Amount w={W.buy} net={l.buy.net} vat={l.buy.vat} words={w} each={l.each?.buy} qty={l.qty} />
      ) : (
        <Cell w={W.buy} right color={l.own || l.shelf ? DIM : l.kind === 'part' || l.outside ? ORANGE : DIM}>
          {l.own || l.shelf ? '—' : l.kind === 'part' || l.outside ? w.noCost : '—'}
        </Cell>
      )}
      {l.sale.gross ? (
        <Amount w={W.sell} net={l.sale.net} vat={l.sale.vat} words={w} bold each={l.each?.sale} qty={l.qty} />
      ) : (
        <Cell w={W.sell} right bold color={l.own ? undefined : ORANGE}>
          {l.own ? '0.00' : w.noPrice}
        </Cell>
      )}
      <Cell w={W.margin} right bold color={margin === undefined ? DIM : margin >= 0 ? GREEN : RED}>
        {margin === undefined ? '' : `${margin >= 0 ? '+' : '−'}${n(Math.abs(margin))}`}
      </Cell>
    </View>
  );
}

function Total({ label, value, color, big, sub, total }: { label: string; value: string; color?: string; big?: boolean; sub?: string; total?: string }) {
  return (
    <View style={{ flex: 1, borderWidth: 0.6, borderColor: COLOR.boxBorder, borderRadius: 6, paddingVertical: useAir().box, paddingHorizontal: 10, marginRight: 8 }}>
      <Text style={{ fontSize: 9, color: DIM }}>{label}</Text>
      <Text style={{ fontSize: big ? 17 : 14, fontWeight: 'bold', color: color ?? COLOR.ink, marginTop: 2 }}>{`AED ${value}`}</Text>
      {sub ? <Text style={{ fontSize: 8.5, color: DIM, marginTop: 1 }}>{sub}</Text> : null}
      {total ? <Text style={{ fontSize: 10, fontWeight: 'bold', marginTop: 3 }}>{total}</Text> : null}
    </View>
  );
}

/**
 * The job's lines are its page's, whatever their number: each step is drawn only when the one before took two pages. Few draws — the sheet
 * waits for them, and each one keeps its fonts in memory (pdf/render.tsx): a long job goes from the first step to the last.
 */
export async function renderOwnerCheck(v: OwnerCheckView): Promise<Blob> {
  const lines = v.check.parts.length + v.check.work.length + v.check.extra.length;
  for (const step of lines > 18 ? ([0, 2] as const) : ([0, 1, 2] as const)) {
    const { blob, pages } = await draw(v, step);
    if (pages <= 1) return blob;
  }
  // Longer than an A4 holds at all: the same page, as tall as what is on it.
  return (await draw(v, 2, true)).blob;
}

async function draw(v: OwnerCheckView, step: 0 | 1 | 2, tall = false): Promise<{ blob: Blob; pages: number }> {
  let pages = 1;
  const air = AIR[step];
  const { W } = air;
  const w = v.words;
  const c = v.check;
  const say = (s: string, values: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
  const blob = await renderDoc((fam) => (
    <Document title={`${v.number} ${v.car}`}>
      {/* (A width alone: the page is as tall as its content.) */}
      <Page size={tall ? [A4_WIDTH] : 'A4'} wrap={!tall} style={{ fontSize: 9, paddingTop: air.top, paddingHorizontal: 28, paddingBottom: air.bottom, color: '#000', fontFamily: fam }}>
        <AirContext.Provider value={air}>
        {/* The garage, the job, the car — one band. */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {v.logo ? <Image src={v.logo} style={{ width: 52, height: 24, objectFit: 'contain', marginRight: 8 }} /> : null}
            <View>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: COLOR.head }}>{v.garage}</Text>
              <Text style={{ fontSize: 13, fontWeight: 'bold', marginTop: 1 }}>{w.title}</Text>
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 14, fontWeight: 'bold' }}>{v.number}</Text>
            <Text style={{ fontSize: 9, color: DIM }}>{v.date}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', marginTop: air.band, alignItems: 'center', backgroundColor: COLOR.bar, borderRadius: 6, padding: Math.min(6, air.band) }}>
          {v.photo ? <Image src={v.photo} style={{ width: air.photo[0], height: air.photo[1], objectFit: 'cover', borderRadius: 4, marginRight: 8 }} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: 'bold' }}>{v.car}</Text>
            <Text style={{ fontSize: 10, marginTop: 2 }}>{[v.plate, v.customer ? `${w.customer}: ${v.customer}` : ''].filter(Boolean).join('  ·  ')}</Text>
          </View>
        </View>

        {/* One table: each line, whose it is, the supplier's price, what the garage sells it for, the difference. */}
        <Head w={w} />
        {c.parts.length > 0 && <Group title={w.parts} />}
        {c.parts.map((l, k) => (
          <Row key={`p${k}`} l={l} v={v} />
        ))}
        {c.work.length > 0 && <Group title={w.work} />}
        {c.work.map((l, k) => (
          <Row key={`w${k}`} l={l} v={v} />
        ))}
        {c.extra.length > 0 && <Group title={w.extra} />}
        {c.extra.map((x, k) => (
          <View key={`x${k}`} wrap={false} style={{ flexDirection: 'row', paddingVertical: air.small, borderBottomWidth: 0.4, borderColor: COLOR.rowRule }}>
            <Cell>{x.name}</Cell>
            <Cell w={W.supplier}> </Cell>
            <Amount w={W.buy} net={x.buy.net} vat={x.buy.vat} words={w} />
            <Cell w={W.sell}> </Cell>
            <Cell w={W.margin} right bold color={RED}>
              {`−${n(x.buy.net)}`}
            </Cell>
          </View>
        ))}
        {c.discount.gross !== 0 && (
          <View wrap={false} style={{ flexDirection: 'row', paddingVertical: air.small, borderBottomWidth: 0.4, borderColor: COLOR.rowRule }}>
            <Cell bold color={GREEN}>
              {w.discount}
            </Cell>
            <Cell w={W.supplier}> </Cell>
            <Cell w={W.buy}> </Cell>
            <Amount w={W.sell} net={Math.abs(c.discount.net)} vat={Math.abs(c.discount.vat)} words={w} bold color={GREEN} minus />
            <Cell w={W.margin}> </Cell>
          </View>
        )}

        {/* What it comes to. */}
        <View wrap={false} style={{ flexDirection: 'row', marginTop: air.totals, marginRight: -8 }}>
          <Total label={w.toClient} value={n(c.sale.net)} sub={c.sale.vat ? w.plusVat.replace('{v}', n(c.sale.vat)) : undefined} total={c.sale.vat ? w.withVat.replace('{v}', `AED ${n(c.sale.gross)}`) : undefined} big />
          <Total label={w.spent} value={n(c.buy.net)} sub={c.buy.vat ? w.plusVat.replace('{v}', n(c.buy.vat)) : undefined} total={c.buy.vat ? w.withVat.replace('{v}', `AED ${n(c.buy.gross)}`) : undefined} />
          {/* v1.62: the profit with its VAT too (what is left to pay the tax office, VAT in − out) and the sum with it. */}
          <Total label={w.profit} value={n(c.profit.net)} color={c.profit.net >= 0 ? GREEN : RED} big sub={c.vat.due ? w.plusVat.replace('{v}', n(c.vat.due)) : undefined} total={c.vat.due ? w.withVat.replace('{v}', `AED ${n(c.profit.net + c.vat.due)}`) : undefined} />
        </View>
        <Text style={{ fontSize: 9.5, color: DIM, marginTop: air.after }}>{say(w.vatLine, { out: n(c.vat.out), in: n(c.vat.in), due: n(c.vat.due) })}</Text>
        {(c.unpriced > 0 || c.noCost > 0) && (
          <Text style={{ fontSize: 10, color: ORANGE, marginTop: 5, fontWeight: 'bold' }}>
            {[c.unpriced > 0 ? w.warnUnpriced.replace('{n}', String(c.unpriced)) : '', c.noCost > 0 ? w.warnNoCost.replace('{n}', String(c.noCost)) : ''].filter(Boolean).join('  ·  ')}
          </Text>
        )}
        <Text style={{ fontSize: 8, color: DIM, marginTop: air.after + 2 }}>{w.footer}</Text>
        </AirContext.Provider>
        <Text
          fixed
          style={{ position: 'absolute', bottom: 4, left: 28, fontSize: 1 }}
          render={({ totalPages }) => {
            // (asked while the page is laid out too — no count yet)
            if (totalPages) pages = totalPages;
            return '';
          }}
        />
      </Page>
    </Document>
  ));
  return { blob, pages };
}
