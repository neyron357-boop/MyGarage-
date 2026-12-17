import { Image, Page, Rect, Svg, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';
import { detailCaps } from '../domain/lineDetail';
import { formatAed } from '../domain/money';
import { formatPhone } from '../domain/phone';
import type { Settings } from '../domain/types';
import { barRuns, code128, qrModules } from './codes';

/*
 * v1.40 (design audit 02/12, У8): @react-pdf/layout asks `Buffer.isBuffer(source)` after an image of the document has loaded —
 * a browser has no Buffer, and every PDF with a picture (the logo, a supplier's WhatsApp picture) said «Buffer is not defined»
 * (the picture stayed, its cache key did not). What a document draws from is a data URL or a Blob, never a Buffer: a stand-in
 * that says so. Only where there is no Buffer (the tests run in Node, which has one).
 */
const g = globalThis as unknown as { Buffer?: unknown };
if (typeof g.Buffer === 'undefined') {
  const NoBuffer = function NoBuffer() {} as unknown as { isBuffer: (x: unknown) => boolean };
  NoBuffer.isBuffer = () => false;
  g.Buffer = NoBuffer;
}

/*
 * The garage's own document design, measured from its Eaglecart tax invoice and quotation:
 * Times (Tinos, metrically the same) with Arabic (Markazi Text), company in English on the left,
 * logo in the middle, the same in Arabic on the right, a grey title bar, seller and customer
 * blocks, a ruled table, a rounded totals box, barcodes/QR (invoice) or signatures (quotation).
 */

/** Arabic glyphs of the Arabic face look smaller than Times at the same size. */
const AR = 1.17;
/** The Arabic face sits a little high on a shared baseline: nudged down by this share of its size. */
const AR_DROP = 0.11;
/** Spaces at the edge of a run are dropped by the PDF layout; a no-break space keeps them. */
const SP = ' ';

export const COLOR = {
  ink: '#000000',
  head: '#333333',
  rule: '#333333',
  bar: '#e5e5e5',
  rowRule: '#eeeeee',
  boxBorder: '#e5e7eb',
  boxRule: '#d1d5db',
  label: '#374151',
  strong: '#111827',
  sign: '#232629',
  footer: '#454545',
  /** The PAID stamp's ink (v0.38): a rubber stamp's red. */
  paid: '#c62828',
};

/** Arabic labels as on the garage's documents. */
export const AR_LABEL = {
  taxInvoice: 'فاتورة ضريبية',
  creditNote: 'إشعار دائن ضريبي',
  quotation: 'عرض سعر',
  seller: 'البائع',
  billTo: 'الفاتورة إلى',
  quotationTo: 'عرض سعر إلى',
  telephone: 'الهاتف',
  email: 'البريد الإلكتروني',
  taxId: 'الرقم الضريبي',
  invoiceNumber: 'رقم الفاتورة',
  creditNumber: 'رقم الإشعار',
  quotationNumber: 'رقم عرض السعر',
  option: 'الخيار',
  order: 'رقم الطلب',
  date: 'التاريخ',
  validUntil: 'صالح حتى',
  plate: 'اللوحة',
  vin: 'رقم الشاصي',
  description: 'الوصف',
  price: 'السعر',
  discount: 'الخصم',
  qty: 'الكمية',
  total: 'الإجمالي',
  totalQty: 'إجمالي الكمية',
  paymentMethod: 'طريقة الدفع',
  subtotal: 'المجموع الفرعي',
  vatIncl: 'شامل',
  vat: 'ضريبة القيمة المضافة',
  jobId: 'معرف المهمة',
  invoiceNo: 'رقم الفاتورة',
  authorizedBy: 'مفوض من قبل',
  customerApproval: 'موافقة العميل',
  signStamp: 'التوقيع والختم',
  signDate: 'التوقيع والتاريخ',
  reference: 'المرجع',
  advancePaid: 'الدفعة المقدمة',
  paid: 'المدفوع',
  balanceDue: 'المبلغ المستحق',
  // A payment's receipt (v1.67, note №50).
  receiptNumber: 'رقم الإيصال',
  receivedFrom: 'استلمنا من',
  paidTo: 'دفعنا إلى',
  amountReceived: 'المبلغ المستلم',
  amountRefunded: 'المبلغ المسترد',
  sumOf: 'مبلغ وقدره',
  forWhat: 'وذلك عن',
  invoiceTotal: 'إجمالي الفاتورة',
  paidToDate: 'المدفوع حتى تاريخه',
  receivedBy: 'المستلم',
  customer: 'العميل',
  signature: 'التوقيع',
  // A debt payment's receipt (v1.91, note №79).
  invoicesPaid: 'الفواتير المسددة',
  invoice: 'الفاتورة',
  remaining: 'المتبقي',
  onAccount: 'دفعة على الحساب',
  balanceBefore: 'الرصيد السابق',
};

/** "AED 571.43", as the garage's documents write amounts. */
export const aed = (fils: number) => `${fils < 0 ? '-' : ''}AED ${formatAed(Math.abs(fils), 'en', false)}`;

/*
 * v1.58.5 (the owner: «при многих позициях смета становится на 2 страницы, и вторая печатается парой строк на целый лист… сделать
 * адаптивные сметы и инвойсы, не терять общий дизайн и качество»): a quotation or an invoice is one sheet whenever it can be. Its
 * page (`Sheet`) is drawn as designed (`Fit` 0); a page that took two sheets is drawn again with less air between the blocks and the
 * lines (1, then 2) — the same type, columns, boxes and order — and the first that keeps it one sheet is the document
 * (documents.tsx `render`). One that cannot be one sheet even so stays as designed, and breaks well: the last lines go with the totals,
 * the signatures or codes and the footer (`ItemsTable` children), the columns' heading above them, «2 / 2» at the foot.
 */
export type Fit = 0 | 1 | 2;

/** The air at each fit, in pt — the page's margins, the gaps between blocks, the lines' padding. */
export const AIR = [
  { top: 42, bottom: 48, bar: 10, barH: 24, blocks: 10, label: 7, name: 5, line: 3.3, table: 14, head: 5, row: 5, detail: 1.5, end: 13, totals: 13, boxTop: 12, boxBottom: 13, gap: 8, ruleTop: 4, ruleBottom: 10, sign: 20, signSpace: 44, codes: 24, footer: 14 },
  { top: 32, bottom: 34, bar: 8, barH: 22, blocks: 8, label: 5, name: 4, line: 2.2, table: 10, head: 4, row: 3.5, detail: 1, end: 8, totals: 9, boxTop: 9, boxBottom: 10, gap: 6, ruleTop: 3, ruleBottom: 7, sign: 14, signSpace: 36, codes: 16, footer: 10 },
  { top: 24, bottom: 26, bar: 6, barH: 20, blocks: 6, label: 4, name: 3, line: 1.2, table: 7, head: 3, row: 2.2, detail: 0.5, end: 5, totals: 6, boxTop: 7, boxBottom: 8, gap: 4, ruleTop: 2, ruleBottom: 5, sign: 9, signSpace: 30, codes: 10, footer: 7 },
] as const;

const FitContext = createContext<Fit>(0);
/** The air of the sheet this is drawn on (as designed outside a `Sheet`). */
export const useAir = () => AIR[useContext(FitContext)];

/** What `render` asks of each one-sheet page and what it learns of it: the fit to draw it at, and how many sheets it took. */
export interface SheetRun {
  fit: (id: string) => Fit;
  took: (id: string, sheets: number, lines: number) => void;
}
export const SheetRunContext = createContext<SheetRun>({ fit: () => 0, took: () => undefined });

/**
 * An A4 page meant to be one sheet (a quotation, a tax invoice): drawn at the fit `render` gives `id`, it tells how many sheets it
 * took. On two sheets or more — «Quotation 351 · 1 / 2» at the foot of each. `lines` — the table's rows (`render` does not try to
 * fit a page that many could never be one sheet).
 */
export function Sheet({ id, fam, label, lines, children }: { id: string; fam: string; label: string; lines: number; children: ReactNode }) {
  const run = useContext(SheetRunContext);
  const fit = run.fit(id);
  const a = AIR[fit];
  return (
    <Page size="A4" style={{ fontFamily: fam, fontSize: 9, color: '#000', paddingTop: a.top, paddingHorizontal: 34.5, paddingBottom: a.bottom }}>
      <FitContext.Provider value={fit}>{children}</FitContext.Provider>
      <Text
        fixed
        style={{ position: 'absolute', bottom: 18, right: 34.5, fontSize: 6.8, color: COLOR.footer }}
        render={({ subPageNumber, subPageTotalPages }) => {
          // Asked once while the page is laid out (no count yet), then for each sheet it took.
          if (!subPageTotalPages) return '';
          run.took(id, subPageTotalPages, lines);
          return subPageTotalPages > 1 ? `${label}${SP}·${SP}${subPageNumber} / ${subPageTotalPages}` : '';
        }}
      />
    </Page>
  );
}

/** Arabic text run (bigger, so it matches the Latin next to it). */
export function Ar({ children, size, bold, color, align, inline = true }: { children: ReactNode; size: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; inline?: boolean }) {
  return (
    <Text style={{ fontSize: size * AR, fontWeight: bold ? 'bold' : 'normal', color, textAlign: align, ...(inline ? { position: 'relative', top: size * AR_DROP } : {}) }}>
      {children}
    </Text>
  );
}

/**
 * "PAID" on an invoice paid in full (v0.38), as a rubber stamp: a frame a little turned, the day it was paid under it
 * — and the Arabic word apart from the English and the date (`Ar`).
 */
export function PaidStamp({ on }: { on: string }) {
  return (
    <View style={{ alignSelf: 'flex-start', marginTop: 6, marginBottom: 10, marginLeft: 8, transform: 'rotate(-8deg)', borderWidth: 2.4, borderColor: COLOR.paid, borderRadius: 6, paddingTop: 2, paddingBottom: 3, paddingHorizontal: 14, alignItems: 'center' }}>
      <Text style={{ fontSize: 26, fontWeight: 'bold', color: COLOR.paid, letterSpacing: 5 }}>PAID</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <Text style={{ fontSize: 8, fontWeight: 'bold', color: COLOR.paid }}>
          {on}
          {SP}
          {SP}
        </Text>
        <Ar size={9} bold color={COLOR.paid}>
          مدفوع
        </Ar>
      </View>
    </View>
  );
}

/**
 * "Telephone  الهاتف: +971 54 788 8330". English, Arabic and the value are separate runs: in one run
 * the bidirectional algorithm would carry the number into the Arabic and print it reversed.
 */
export function BiLine({ en, ar, value, size = 9, color, right, bold, colon = true, mb }: { en: string; ar: string; value?: ReactNode; size?: number; color?: string; right?: boolean; bold?: boolean; colon?: boolean; mb?: number }) {
  const fw = bold ? 'bold' : 'normal';
  const air = useAir();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: right ? 'flex-end' : 'flex-start', flexWrap: 'wrap', marginBottom: mb ?? air.line }}>
      <Text style={{ fontSize: size, color, fontWeight: fw }}>
        {en}
        {SP}
        {SP}
      </Text>
      <Ar size={size} color={color} bold={bold}>
        {ar}
      </Ar>
      {value !== undefined && value !== '' && (
        // A space at the start of a run is dropped, so without a colon the gap is a margin.
        <Text style={{ fontSize: size, color, fontWeight: fw, marginLeft: colon ? 0 : size * 0.3 }}>
          {colon ? `:${SP}` : ''}
          {value}
        </Text>
      )}
    </View>
  );
}

/** Company in English (left), logo (middle), company in Arabic (right). `compact`: half-page (A5) documents. */
export function GarageHeader({ s, compact }: { s: Settings; compact?: boolean }) {
  const phone = s.phone ? formatPhone(s.phone) : '';
  const k = compact ? 0.72 : 1;
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 66 * k }}>
      <View style={{ flex: 1, maxWidth: 168 * k + (compact ? 20 : 0) }}>
        <Text style={{ fontSize: 15 * k, fontWeight: 'bold', color: COLOR.head, lineHeight: 1.15 }}>{s.name}</Text>
        {s.address ? <Text style={{ fontSize: 9 * Math.max(k, 0.85), marginTop: 5 * k }}>{s.address}</Text> : null}
        {phone ? <Text style={{ fontSize: 9 * Math.max(k, 0.85), marginTop: 3 * k }}>{phone}</Text> : null}
      </View>
      <View style={{ width: 120 * k, alignItems: 'center' }}>
        {s.logoDataUrl ? <Image src={s.logoDataUrl} style={{ width: 82.5 * k, height: 38.2 * k, objectFit: 'contain' }} /> : null}
      </View>
      <View style={{ flex: 1, maxWidth: 176 * k + (compact ? 20 : 0), alignItems: 'flex-end' }}>
        {s.nameAr ? (
          <Ar size={15 * k} bold color={COLOR.head} align="right" inline={false}>
            {s.nameAr}
          </Ar>
        ) : null}
        {s.addressAr ? (
          <Ar size={9 * Math.max(k, 0.85)} align="right" inline={false}>
            {s.addressAr}
          </Ar>
        ) : null}
        {phone ? <Text style={{ fontSize: 9 * Math.max(k, 0.85), marginTop: 2 }}>{phone}</Text> : null}
      </View>
    </View>
  );
}

/** Grey bar across the page: "TAX INVOICE  فاتورة ضريبية". */
export function TitleBar({ en, ar, spaced = true }: { en: string; ar: string; spaced?: boolean }) {
  const air = useAir();
  return (
    <View style={{ backgroundColor: COLOR.bar, height: air.barH, marginTop: air.bar, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
      <Text style={{ fontSize: 9.8, fontWeight: 'bold', letterSpacing: spaced ? 1.1 : 0.4 }}>{en}{SP}{SP}</Text>
      <Ar size={9.8} bold>
        {ar}
      </Ar>
    </View>
  );
}

/** Underlined block label: "SELLER  البائع", "BILL TO  الفاتورة إلى". */
export function BlockLabel({ en, ar, right }: { en: string; ar: string; right?: boolean }) {
  const air = useAir();
  return (
    <View style={{ alignSelf: right ? 'flex-end' : 'flex-start', flexDirection: 'row', alignItems: 'baseline', borderBottomWidth: 0.7, borderColor: COLOR.rule, paddingBottom: 1, marginBottom: air.label }}>
      <Text style={{ fontSize: 8.2, fontWeight: 'bold' }}>{en}{SP}{SP}</Text>
      <Ar size={8.2} bold>
        {ar}
      </Ar>
    </View>
  );
}

export interface DocRow {
  description: string;
  /** v1.19.4: a few words under the name, small and grey (what the part is, its warranty) — `OrderItem.detail`. */
  detail?: string;
  /** Unit price excl. VAT; undefined → shown empty (a price range). */
  price?: number;
  /** The line's part of the discount, excl. VAT (positive). */
  discount?: number;
  /** VAT of the line (after its discount). */
  vat?: number;
  qty: number;
  /** The line's total after its discount. */
  total: number;
  /** Shown instead of the total (a price range "AED 300.00 – 500.00"). */
  totalText?: string;
  /** v1.56: the job's part it is in — two or more in a table: a heading before each and its total after it. */
  section?: string;
}

/** Table text size and the cells' side padding. */
const FS = 9.8;
const PAD = 3.7;
/** Width (pt) the headings need: "#", "Price  السعر", "Discount  الخصم", "VAT", "Qty  الكمية", "Total  الإجمالي". */
const HEAD = { no: 10, price: 50, discount: 69, vat: 19, qty: 45, total: 59 };
type Col = keyof typeof HEAD;
/** Advance widths of Tinos (Times) for what amounts are made of, in em; anything else about 0.6 em. */
const EM: Record<string, number> = { ' ': 0.25, ' ': 0.25, '.': 0.25, ',': 0.25, '-': 0.333, '–': 0.5, A: 0.722, E: 0.611, D: 0.722 };
const textWidth = (text: string) => [...text].reduce((w, ch) => w + (ch >= '0' && ch <= '9' ? 0.5 : (EM[ch] ?? 0.6)), 0) * FS;
/** Fixed-width cell, or the description (the rest of the line) when no width is given. */
const box = (w?: number) => (w ? { width: w, flexGrow: 0, flexShrink: 0 } : { flexGrow: 1, flexShrink: 1, flexBasis: 0 });

function HeadCell({ en, ar, w, align = 'left' }: { en: string; ar?: string; w?: number; align?: 'left' | 'center' | 'right' }) {
  return (
    <View style={{ ...box(w), flexDirection: 'row', alignItems: 'baseline', justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start', paddingHorizontal: PAD }}>
      <Text style={{ fontSize: 9.8, fontWeight: 'bold' }}>{en}</Text>
      {ar ? (
        <>
          <Text style={{ fontSize: 9.8 }}>
            {SP}
            {SP}
          </Text>
          <Ar size={9.8} bold>
            {ar}
          </Ar>
        </>
      ) : (
        // An invisible Arabic mark gives this cell the same line as its neighbours, so all headings share a baseline.
        <Text style={{ opacity: 0 }}>
          <Ar size={9.8} bold>
            ـ
          </Ar>
        </Text>
      )}
    </View>
  );
}

const cell = (w: number | undefined, align: 'left' | 'center' | 'right' = 'left') => ({ ...box(w), fontSize: FS, paddingHorizontal: PAD, textAlign: align });

/** Lines that go to the next sheet with the totals when they do not all fit on one (v1.58.5): never the totals alone. */
const WITH_TOTALS = 3;

/**
 * The ruled table of lines: # · Description · Price · Discount · VAT · Qty · Total. Like a web table, each
 * amount column is as wide as its heading or its longest amount and the description takes the rest; a
 * description breaks after its commas too ("GAS,VACUUM,OIL"), so it never runs into the prices.
 * `children` — what follows the table (the totals, the signatures or codes, the footer): they stay on one sheet with its last
 * lines (v1.58.5), and on a next sheet the columns' heading is above them.
 */
export function ItemsTable({ rows, children }: { rows: DocRow[]; children?: ReactNode }) {
  const air = useAir();
  const texts = rows.map((r, i): Record<Col, string> => ({
    no: `${i + 1}.`,
    price: r.price !== undefined ? aed(r.price) : '',
    discount: r.discount ? aed(r.discount) : '',
    vat: r.vat !== undefined ? aed(r.vat) : '',
    qty: String(r.qty),
    total: r.totalText ?? aed(r.total),
  }));
  const w = Object.fromEntries((Object.keys(HEAD) as Col[]).map((k) => [k, Math.ceil(Math.max(HEAD[k], ...texts.map((t) => textWidth(t[k])))) + 2 * PAD + 1])) as Record<Col, number>;
  // No discount on any line — no Discount column (Б4: an empty column down the whole table).
  const off = rows.some((r) => !!r.discount);
  // v1.56 (the job's parts): two sections or more — each its heading and its total (with VAT); the numbers run on through them.
  const sectioned = new Set(rows.map((r) => r.section).filter(Boolean)).size >= 2;
  const starts = (i: number) => sectioned && !!rows[i].section && rows[i].section !== rows[i - 1]?.section;
  const ends = (i: number) => sectioned && !!rows[i].section && rows[i].section !== rows[i + 1]?.section;
  const sectionTotal = (name: string) => rows.filter((r) => r.section === name).reduce((a, r) => a + r.total, 0);
  // A line is one piece: with its section's heading before it and its section's total after it, so neither is left at a sheet's edge.
  const line = (r: DocRow, i: number) => (
    <View key={i} wrap={false}>
      {starts(i) && (
        <View style={{ flexDirection: 'row', paddingTop: air.row + (i ? 4 : 1), paddingBottom: air.row - 1, borderBottomWidth: 0.7, borderColor: COLOR.rule }} data-section={r.section}>
          <Text style={{ fontSize: FS, fontWeight: 'bold', color: COLOR.strong, paddingHorizontal: PAD, letterSpacing: 0.4 }}>{r.section!.toUpperCase()}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', paddingVertical: air.row, borderBottomWidth: i < rows.length - 1 && !ends(i) ? 0.7 : 0, borderColor: COLOR.rowRule }}>
        <Text style={cell(w.no)}>{texts[i].no}</Text>
        {r.detail ? (
          // v1.19.4: the description under the name — smaller and grey, the row's columns as they were
          <View style={{ ...box(undefined), paddingHorizontal: PAD }}>
            <Text style={{ fontSize: FS }}>{r.description.replace(/,(?=\S)/g, ', ')}</Text>
            {/* v1.33: in capitals, as the name above it — also on a version or an invoice kept before */}
            <Text style={{ fontSize: FS - 1.8, color: COLOR.label, marginTop: air.detail }}>{detailCaps(r.detail)}</Text>
          </View>
        ) : (
          <Text style={cell(undefined)}>{r.description.replace(/,(?=\S)/g, ', ')}</Text>
        )}
        <Text style={cell(w.price)}>{texts[i].price}</Text>
        {off && <Text style={cell(w.discount)}>{texts[i].discount}</Text>}
        <Text style={cell(w.vat)}>{texts[i].vat}</Text>
        <Text style={cell(w.qty, 'center')}>{texts[i].qty}</Text>
        <Text style={cell(w.total, 'right')}>{texts[i].total}</Text>
      </View>
      {ends(i) && (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingVertical: air.row, borderTopWidth: 0.7, borderColor: COLOR.rule }}>
          <Text style={{ fontSize: FS, color: COLOR.label, paddingHorizontal: PAD }}>Total {r.section} (incl. VAT)</Text>
          <Text style={{ ...cell(w.total, 'right'), fontWeight: 'bold', color: COLOR.strong }}>{aed(sectionTotal(r.section!))}</Text>
        </View>
      )}
    </View>
  );
  const kept = rows.length - Math.min(rows.length, WITH_TOTALS);
  return (
    <View style={{ marginTop: air.table }}>
      <View style={{ flexDirection: 'row', borderTopWidth: 0.7, borderBottomWidth: 0.7, borderColor: COLOR.rule, paddingVertical: air.head }} fixed>
        <HeadCell en="#" w={w.no} />
        <HeadCell en="Description" ar={AR_LABEL.description} />
        <HeadCell en="Price" ar={AR_LABEL.price} w={w.price} />
        {off && <HeadCell en="Discount" ar={AR_LABEL.discount} w={w.discount} />}
        <HeadCell en="VAT" w={w.vat} />
        <HeadCell en="Qty" ar={AR_LABEL.qty} w={w.qty} align="center" />
        <HeadCell en="Total" ar={AR_LABEL.total} w={w.total} align="right" />
      </View>
      {rows.slice(0, kept).map((r, i) => line(r, i))}
      <View wrap={false}>
        {rows.slice(kept).map((r, k) => line(r, kept + k))}
        <View style={{ borderTopWidth: 0.7, borderColor: COLOR.rule, marginTop: air.end }} />
        {children}
      </View>
    </View>
  );
}

/**
 * Left: total quantity and other notes; right: the rounded totals box — Subtotal without VAT (before the discount),
 * the discount without VAT if there is one, the VAT at its rate, Total: Subtotal + Discount + VAT = Total, to the fils.
 * (Before v0.45 the Subtotal was printed with VAT, then "VAT (Incl.)" — Eaglecart's layout.) `discount` — net,
 * negative; `vatRateBp` — the lines' one rate ("VAT 5%"), none when they differ ("VAT").
 */
export function Totals({ qty, notes, discount, discountLabel, vat, vatRateBp, total, totalText, paid, advance }: { qty: number; notes?: ReactNode; discount?: number; discountLabel?: string; vat: number; vatRateBp?: number; total: number; totalText?: string; /** Paid on the job so far (fils, > 0): «Advance paid» / «Paid» and «Balance due» under the total. */ paid?: number; /** Before the invoice — «Advance paid». */ advance?: boolean }) {
  const subtotal = total - vat - (discount ?? 0);
  const air = useAir();
  const row = (en: string, ar: string, value: string, big?: boolean, after?: string) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: big ? 0 : air.gap }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <Text style={{ fontSize: big ? 12 : 9.8, fontWeight: big ? 'bold' : 'normal', color: big ? COLOR.strong : COLOR.label }}>{en}{SP}{SP}</Text>
        <Ar size={big ? 12 : 9.8} bold={big} color={big ? COLOR.strong : COLOR.label}>
          {ar}
        </Ar>
        {/* A closing bracket after Arabic would be mirrored inside the Arabic run: it is set as Latin. */}
        {after ? <Text style={{ fontSize: big ? 12 : 9.8, color: big ? COLOR.strong : COLOR.label }}>{after}</Text> : null}
      </View>
      <Text style={{ fontSize: big ? 12 : 9.8, fontWeight: 'bold', color: COLOR.strong }}>{value}</Text>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: air.totals }} wrap={false}>
      <View style={{ flex: 1, paddingTop: air.boxTop - 2, paddingLeft: 3.7, paddingRight: 12 }}>
        <BiLine en="Total Qty" ar={AR_LABEL.totalQty} value={String(qty)} colon={false} color={COLOR.head} />
        {notes}
      </View>
      <View style={{ width: 256, borderWidth: 0.75, borderColor: COLOR.boxBorder, borderRadius: 10, paddingHorizontal: 12, paddingTop: air.boxTop, paddingBottom: air.boxBottom }}>
        {row('Subtotal', AR_LABEL.subtotal, aed(subtotal))}
        {discount ? row(discountLabel ? `Discount ${discountLabel}` : 'Discount', AR_LABEL.discount, aed(discount)) : null}
        {row(vatRateBp !== undefined ? `VAT ${vatRateBp / 100}%` : 'VAT', AR_LABEL.vat, aed(vat))}
        <View style={{ borderTopWidth: 0.7, borderColor: COLOR.boxRule, marginTop: air.ruleTop, marginBottom: air.ruleBottom }} />
        {row('Total', AR_LABEL.total, totalText ?? aed(total), true)}
        {paid && paid > 0 ? (
          <>
            <View style={{ borderTopWidth: 0.7, borderColor: COLOR.boxRule, marginTop: air.ruleBottom, marginBottom: air.ruleBottom }} />
            {row(advance ? 'Advance paid' : 'Paid', advance ? AR_LABEL.advancePaid : AR_LABEL.paid, aed(-paid))}
            {row('Balance due', AR_LABEL.balanceDue, aed(Math.max(0, total - paid)), true)}
          </>
        ) : null}
      </View>
    </View>
  );
}

/** Code 128 barcode with its label above and the value below. */
function Barcode({ value, en, ar }: { value: string; en: string; ar: string }) {
  const bits = code128(value);
  const module = Math.min(0.71, 150 / bits.length);
  const w = bits.length * module;
  return (
    <View style={{ alignItems: 'center', width: 170 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: 5 }}>
        <Text style={{ fontSize: 7.5 }}>{en}{SP}{SP}</Text>
        <Ar size={7.5}>{ar}</Ar>
      </View>
      <Svg width={w} height={37.5} viewBox={`0 0 ${bits.length} 37.5`}>
        {barRuns(bits).map((r) => (
          <Rect key={r.x} x={r.x} y={0} width={r.w} height={37.5} fill="#000" />
        ))}
      </Svg>
      <Text style={{ fontSize: 7.5, marginTop: 3 }}>{value}</Text>
    </View>
  );
}

/** QR code (dark modules as squares), 56 pt like on the garage's invoice. */
function QrCode({ text, size = 56.3 }: { text: string; size?: number }) {
  const q = qrModules(text);
  const rects: ReactNode[] = [];
  for (let r = 0; r < q.size; r++) {
    for (let c = 0; c < q.size; ) {
      if (!q.dark[r * q.size + c]) {
        c++;
        continue;
      }
      let e = c;
      while (e < q.size && q.dark[r * q.size + e]) e++;
      rects.push(<Rect key={`${r}-${c}`} x={c} y={r} width={e - c} height={1} fill="#000" />);
      c = e;
    }
  }
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${q.size} ${q.size}`}>
      {rects}
    </Svg>
  );
}

/** Invoice: job barcode, QR with the invoice summary, invoice barcode. */
export function Codes({ jobNo, invoiceNo, qrText }: { jobNo?: string; invoiceNo: string; qrText: string }) {
  const air = useAir();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: air.codes, paddingHorizontal: 0 }} wrap={false}>
      {/* No job barcode on an invoice (v0.42.3): its place stays, so the QR code stays in the middle. */}
      {jobNo ? <Barcode value={jobNo} en="JOB ID" ar={AR_LABEL.jobId} /> : <View style={{ width: 170 }} />}
      <QrCode text={qrText} />
      <Barcode value={invoiceNo} en="INVOICE#" ar={AR_LABEL.invoiceNo} />
    </View>
  );
}

/** A signature column's words: its heading and the caption under the line. */
export interface SignWords {
  en: string;
  ar: string;
  capEn: string;
  capAr: string;
}

/**
 * Quotation: "Authorized by — garage" and "Customer approval — customer" with signature lines. Other documents name the columns
 * their own way (`left`, `right` — a receipt: "Received by", "Customer").
 */
export function Signatures({ company, customer, left, right }: { company: string; customer: string; left?: SignWords; right?: SignWords }) {
  const air = useAir();
  const col = (en: string, ar: string, who: string, capEn: string, capAr: string) => (
    <View style={{ flex: 1, paddingHorizontal: 2 }}>
      {/* Same height on both sides, so the two signature lines are level even if a name wraps. */}
      {/* The heading, then the name on its own line (Б6: «… — RUKN ZAMZAM GARAGE LLC» and «… — AHMED AL MANSOORI» met in the
          middle); the same height on both sides, so the two signature lines are level. */}
      <View style={{ height: 30 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text style={{ fontSize: 8.2, fontWeight: 'bold', color: COLOR.label }}>{en}{SP}{SP}</Text>
          <Ar size={8.2} bold color={COLOR.label}>
            {ar}
          </Ar>
        </View>
        <Text style={{ fontSize: 8.2, color: COLOR.strong, marginTop: 2 }}>{who}</Text>
      </View>
      <View style={{ borderTopWidth: 0.75, borderColor: COLOR.rule, marginTop: air.signSpace }} />
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', marginTop: 4 }}>
        <Text style={{ fontSize: 7.5, color: COLOR.sign }}>{capEn}{SP}{SP}</Text>
        <Ar size={7.5} color={COLOR.sign}>
          {capAr}
        </Ar>
      </View>
    </View>
  );
  return (
    <View style={{ borderTopWidth: 0.7, borderColor: COLOR.boxRule, marginTop: air.sign, paddingTop: 5, flexDirection: 'row', gap: 28 }} wrap={false}>
      {col(left?.en ?? 'AUTHORIZED BY', left?.ar ?? AR_LABEL.authorizedBy, company.toUpperCase(), left?.capEn ?? 'Signature & Stamp', left?.capAr ?? AR_LABEL.signStamp)}
      {col(right?.en ?? 'CUSTOMER APPROVAL', right?.ar ?? AR_LABEL.customerApproval, customer.toUpperCase(), right?.capEn ?? 'Signature & Date', right?.capAr ?? AR_LABEL.signDate)}
    </View>
  );
}

/** Thin rule and "GARAGE: Thank you for your business…  نشكركم…" under the document. */
export function GarageFooter({ s, en }: { s: Settings; en?: string }) {
  const text = en ?? s.docFooter.en ?? '';
  const air = useAir();
  return (
    <View style={{ borderTopWidth: 0.75, borderColor: COLOR.rowRule, marginTop: air.footer, paddingTop: 3, flexDirection: 'row', justifyContent: 'center', alignItems: 'baseline', flexWrap: 'wrap' }} wrap={false}>
      <Text style={{ fontSize: 6.8, color: COLOR.footer }}>
        {s.name}
        {text ? `: ${text}` : ''}
        {'  '}
      </Text>
      {s.docFooterAr ? (
        <Ar size={6.8} color={COLOR.footer}>
          {s.docFooterAr}
        </Ar>
      ) : null}
    </View>
  );
}
