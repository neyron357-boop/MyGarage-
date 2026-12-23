import { bodyShapeOf, orderMarks, partLabelKey, partOfMark } from '../domain/carBody';
import { liveLines } from '../domain/flow';
import { liveOptions, optionItems, optionName } from '../domain/quoteOptions';
import { bySections, groupName, groupQuote, groupsOf, groupsParts, groupsToSend, sectionsOf } from '../domain/lineGroups';
import { Document, Font, Image, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer';
import { Children, cloneElement, isValidElement, type ReactNode } from 'react';
import { db } from '../db/db';
import { addDays, formatDate, formatDateTime, formatDocDate, nowIso } from '../domain/dates';
import { discountInTotals, discountPctLabel } from '../domain/discount';
import { activeInvoice, buyerName, invoiceBuyer, paidNet, paidOnInvoice } from '../domain/invoice';
import { REQUIRED_SLOTS } from '../domain/inspection';
import { checkLabel, lightLabel } from '../domain/quickLists';
import { itemAmounts, itemOff, itemTitle, lineName } from '../domain/items';
import { formatAed } from '../domain/money';
import { formatPhone } from '../domain/phone';
import { formatPlate, normalizePlate } from '../domain/plates';
import type { Report } from '../domain/reports';
import type { Customer, ExpenseCategory, Invoice, Lang, Order, OrderItem, Payment, PayMethod, Settings, SnapshotItem, Vehicle, WholeQuote } from '../domain/types';
import { shownQuote, isFirstQuote } from '../domain/wholeQuote';
import { tFor } from '../i18n';
import { mediaDataUrl } from '../services/media';
import { loadOrderBundle } from '../services/orders';
import { getSettings } from '../services/settings';
import tinosBold from './fonts/Tinos-Bold.ttf?url';
import tinosRegular from './fonts/Tinos-Regular.ttf?url';
import notoBold from './fonts/NotoSans-Bold.ttf?url';
import notoRegular from './fonts/NotoSans-Regular.ttf?url';
import arabicBold from './fonts/MarkaziText-Bold.ttf?url';
import arabicRegular from './fonts/MarkaziText-Regular.ttf?url';
import { aed, Ar, AR_LABEL, BiLine, BlockLabel, Codes, COLOR, GarageFooter, GarageHeader, ItemsTable, PaidStamp, Sheet, SheetRunContext, Signatures, TitleBar, Totals, useAir, type DocRow, type Fit, type SheetRun } from './garage';
import { tidyDetail } from '../domain/lineDetail';
import { AdvicePage, adviceRows } from './advice';
import { aedWords, receiptFigures, type DebtReceiptRow } from '../domain/payReceipt';
import { onA4 } from '../domain/paperPage';

Font.registerHyphenationCallback((w) => [w]);

const s = StyleSheet.create({
  page: { fontSize: 9, paddingTop: 42, paddingHorizontal: 34.5, paddingBottom: 48, color: '#000' },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  h1: { fontSize: 15, fontWeight: 'bold', marginBottom: 2 },
  h2: { fontSize: 11, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  muted: { color: '#666' },
  box: { borderWidth: 1, borderColor: '#ccc', borderRadius: 3, padding: 6, marginTop: 6 },
  th: { fontWeight: 'bold', backgroundColor: '#eef0f4', paddingVertical: 3, paddingHorizontal: 3 },
  td: { paddingVertical: 2, paddingHorizontal: 3, borderBottomWidth: 0.5, borderColor: '#ddd' },
  footer: { position: 'absolute', bottom: 18, left: 28, right: 28, fontSize: 7, color: '#777', flexDirection: 'row', justifyContent: 'space-between' },
  photo: { width: 120, height: 90, objectFit: 'cover', marginRight: 6, marginBottom: 2 },
  bold: { fontWeight: 'bold' },
});

/** Arabic titles of the documents that are not invoices or quotations. */
const AR_TITLE = {
  intake: 'تقرير استلام المركبة',
  handover: 'تقرير تسليم المركبة',
  receipt: 'إيصال استلام دفعة',
  refund: 'إيصال استرداد',
  debt: 'إقرار بالمديونية',
  report: 'تقرير',
};

/** The garage's header (English · logo · Arabic) and grey title bar, then the document's own line. */
function Header({ settings, title, ar, sub, right, compact }: { settings: Settings; title: string; ar: string; sub?: string; right?: ReactNode; compact?: boolean }) {
  return (
    <View style={{ marginBottom: 8 }}>
      <GarageHeader s={settings} compact={compact} />
      <TitleBar en={title.toUpperCase()} ar={ar} />
      {(sub || right) && (
        <View style={[s.between, { marginTop: 6 }]}>
          <Text style={{ fontSize: 9 }}>{settings.trn ? `TRN: ${settings.trn}` : ''}</Text>
          <View style={{ alignItems: 'flex-end' }}>
            {sub ? <Text style={{ fontSize: 9 }}>{sub}</Text> : null}
            {right}
          </View>
        </View>
      )}
    </View>
  );
}

/** Page footer of the multi-page documents: the garage's thank-you line and page numbers. */
function Footer({ settings, lang }: { settings: Settings; lang: Lang }) {
  return (
    <View style={[s.footer, { borderTopWidth: 0.75, borderColor: COLOR.rowRule, paddingTop: 3, color: COLOR.footer, fontSize: 6.8 }]} fixed>
      <Text>
        {settings.name}: {settings.docFooter[lang] ?? ''}
      </Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}

function Parties({ customer, vehicle, order, lang }: { customer: Customer; vehicle: Vehicle; order: Order; lang: Lang }) {
  const t = tFor(lang);
  return (
    <View style={[s.row, { gap: 8 }]}>
      <View style={[s.box, { flex: 1 }]}>
        <Text style={s.muted}>{t('pdf.customer')}</Text>
        <Text style={s.bold}>{customer.type === 'company' && customer.companyName ? `${customer.companyName} (${customer.name})` : customer.name}</Text>
        <Text>{formatPhone(customer.phone)}</Text>
        {customer.trn ? <Text>TRN: {customer.trn}</Text> : null}
      </View>
      <View style={[s.box, { flex: 1 }]}>
        <Text style={s.muted}>{t('pdf.vehicle')} · №{order.number}</Text>
        <Text style={s.bold}>{vehicle.make} {vehicle.model} {vehicle.year ?? ''}</Text>
        <Text>{formatPlate(vehicle.plate, lang)}</Text>
        {vehicle.vin ? <Text>VIN: {vehicle.vin}</Text> : null}
      </View>
    </View>
  );
}

let queue: Promise<unknown> = Promise.resolve();
let fontSeq = 0;

/** The face a document is set in: Times like the garage's own papers, or a sans for the owner's reports (v1.90, the day report). */
export type DocFace = 'serif' | 'sans';

/**
 * Each document gets its own freshly registered font family: reusing one font object between
 * documents makes react-pdf drop glyphs that an earlier document already used ("AED" became "ED").
 * Rendering is serialized so documents never share a font object.
 */
function draw(build: (fontFamily: string) => ReactNode, sheets: SheetRun, face: DocFace = 'serif'): Promise<Blob> {
  fontSeq += 1;
  // Times-like text (Tinos) with Arabic (Markazi Text) as the fallback for Arabic letters.
  const latin = `${face === 'sans' ? 'Sans' : 'Tinos'}${fontSeq}`;
  const arabic = `Arabic${fontSeq}`;
  // v1.90: the owner's reports in Noto Sans (latin and cyrillic, SIL OFL — fonts/NotoSans-OFL.txt).
  Font.register({ family: latin, fonts: face === 'sans' ? [{ src: notoRegular }, { src: notoBold, fontWeight: 'bold' }] : [{ src: tinosRegular }, { src: tinosBold, fontWeight: 'bold' }] });
  Font.register({ family: arabic, fonts: [{ src: arabicRegular }, { src: arabicBold, fontWeight: 'bold' }] });
  return pdf((<SheetRunContext.Provider value={sheets}>{build([latin, arabic] as unknown as string)}</SheetRunContext.Provider>) as React.ReactElement).toBlob();
}

/** The one-sheet pages of a quotation and of a tax invoice (credit note), as `render` tells them apart. */
const quoteSheet = (number: string) => `q:${number}`;
const invoiceSheet = (v: Pick<InvoicePageView, 'number' | 'dateText'>) => `i:${v.number}:${v.dateText}`;

/**
 * Lines a sheet holds, measured with the full letterhead and a company's every detail (short lines · with a description under each):
 * as designed 8 · 8, at fit 1 14 · 12, at fit 2 21 · 17. More than `FIT1_MOST` — fit 1 is not tried; more than `NEVER_ONE_SHEET` —
 * not tried at all (a shorter head leaves room for a few more).
 */
const FIT1_MOST = 16;
const NEVER_ONE_SHEET = 26;

/** The one-sheet page (garage.tsx `Sheet` id) an element of a document is, if it is one. */
function sheetOf(el: ReactNode): string | undefined {
  if (!isValidElement(el)) return undefined;
  if (el.type === QuotationDocument) return quoteSheet((el.props as { number: string }).number);
  if (el.type === InvoicePage) return invoiceSheet((el.props as { v: InvoicePageView }).v);
  return undefined;
}

/** The document with only its page `id` (a statement's other invoices and its summary are not drawn); `whole` — it has no other. */
function pageOnly(doc: ReactNode, id: string): { doc: ReactNode; whole: boolean } | undefined {
  if (!isValidElement(doc)) return undefined;
  const pages = Children.toArray((doc.props as { children?: ReactNode }).children);
  const page = pages.find((p) => sheetOf(p) === id);
  return page ? { doc: cloneElement(doc, undefined, page), whole: pages.length === 1 } : undefined;
}

/**
 * v1.58.5 (garage.tsx `Sheet`): the document is drawn as designed — most are one sheet a page, and that is all. A one-sheet page
 * that took two is drawn alone with less air (fit 1, then 2; a long one — 2 at once) until it is one sheet, then the document once
 * more with it so (a document of that page alone — the page as drawn alone); one that
 * is not one sheet even at fit 2, took three sheets or has more lines than ever fit stays as designed (its sheets, broken well).
 */
function render(build: (fontFamily: string) => ReactNode, face: DocFace = 'serif'): Promise<Blob> {
  const run = queue.then(async () => {
    const took = new Map<string, { sheets: number; lines: number }>();
    const first = await draw(build, { fit: () => 0, took: (id, sheets, lines) => took.set(id, { sheets, lines }) }, face);
    const fits = new Map<string, Fit>();
    let last: { blob: Blob; whole: boolean } | undefined;
    for (const [id, { sheets, lines }] of took) {
      if (sheets !== 2 || lines > NEVER_ONE_SHEET) continue;
      for (const fit of lines > FIT1_MOST ? ([2] as const) : ([1, 2] as const)) {
        let whole = false;
        let n = 0;
        const blob = await draw(
          (fam) => {
            const only = pageOnly(build(fam), id);
            whole = !only || only.whole;
            return only ? only.doc : build(fam);
          },
          { fit: (k) => (k === id ? fit : 0), took: (k, s) => k === id && (n = s) },
          face,
        );
        if (n === 1) {
          fits.set(id, fit);
          last = { blob, whole };
          break;
        }
      }
    }
    if (!fits.size) return first;
    // A document of that one page only is the page as just drawn.
    if (fits.size === 1 && last?.whole) return last.blob;
    return draw(build, { fit: (id) => fits.get(id) ?? 0, took: () => undefined }, face);
  });
  queue = run.catch(() => undefined);
  return run;
}

/** The same, for documents made in their own files (a statement of account — pdf/statement.tsx). */
export const renderDoc = render;

export async function renderInspection(inspectionId: string): Promise<Blob> {
  const insp = await db.inspections.get(inspectionId);
  if (!insp) throw new Error('not found');
  const b = (await loadOrderBundle(insp.orderId))!;
  const lang = insp.language;
  const t = tFor(lang);
  const media = await db.media.where('ownerId').equals(insp.id).toArray();
  // The points in the order they were put, each named by its part (v1.31): «1. Bonnet — Dent».
  const marks = orderMarks(b.marks.filter((m) => m.inspectionId === insp.id));
  const shape = bodyShapeOf(b.vehicle);
  const photos = media.filter((m) => m.kind === 'photo');
  const ordered = [...photos].sort((a, c) => {
    const ia = (REQUIRED_SLOTS as readonly string[]).indexOf(a.slot);
    const ic = (REQUIRED_SLOTS as readonly string[]).indexOf(c.slot);
    return (ia < 0 ? 99 : ia) - (ic < 0 ? 99 : ic);
  });
  const thumbs = await Promise.all(ordered.map(async (m) => ({ m, url: await mediaDataUrl(m.id, true) })));
  const sig = insp.signatureMediaId ? await mediaDataUrl(insp.signatureMediaId, false) : undefined;
  const intake = insp.kind === 'intake';
  const c = insp.conditions;
  // Checks and lights are the words of the garage's lists (older reports: built-in codes, translated).
  const tl = (k: string, o?: { defaultValue?: string }) => String(t(k, o));
  const fails = Object.entries(insp.functionChecks).filter(([, v]) => v === 'fail').map(([k]) => checkLabel(tl, k));
  const oks = Object.entries(insp.functionChecks).filter(([, v]) => v === 'ok').map(([k]) => checkLabel(tl, k));
  const approved = b.items.filter((i) => i.approvalState === 'approved');
  const declined = b.items.filter((i) => i.approvalState === 'declined');
  const declinedAt = (id: string) => b.decisions.filter((d) => d.itemId === id && d.decision === 'decline').pop()?.decidedAt;
  const warranty = (b.settings.warrantyText[lang] ?? '').replace('{months}', String(b.settings.warrantyLaborMonths)).replace('{km}', String(b.settings.warrantyLaborKm));
  return render((fam) => (
    <Document title={`${t(intake ? 'pdf.intakeTitle' : 'pdf.handoverTitle')} ${b.order.number}`}>
      <Page size="A4" style={[s.page, { fontFamily: fam }]}>
        <Header settings={b.settings} title={t(intake ? 'pdf.intakeTitle' : 'pdf.handoverTitle')} ar={intake ? AR_TITLE.intake : AR_TITLE.handover} sub={`№${b.order.number} · ${formatDateTime(insp.signedAt ?? insp.createdAt)}`} />
        <Parties customer={b.customer} vehicle={b.vehicle} order={b.order} lang={lang} />
        <View style={s.box}>
          <Text>{t('intake.mileage')}: <Text style={s.bold}>{insp.mileageKm !== undefined ? `${insp.mileageKm.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US').replace(/\u00a0/g, ' ')} ${t('unit.km')}` : '—'}</Text> · {t('intake.fuel')}: <Text style={s.bold}>{insp.fuelLevel !== undefined ? t(`fuel.${insp.fuelLevel}`) : '—'}</Text></Text>
          <Text>{t('intake.lights')}: {insp.warningLights.length ? insp.warningLights.map((l) => lightLabel(tl, l)).join(', ') : t('pdf.none')}</Text>
          {intake && <Text>OBD: {insp.obdNoCodes ? t('intake.obdNone') : insp.obdCodes.join(', ') || `${t('pdf.skipped')}: ${insp.obdSkipReason ?? ''}`}</Text>}
          {intake && <Text>{t('pdf.working')}: {oks.join(', ') || '—'}</Text>}
          {intake && <Text>{t('pdf.notWorking')}: {fails.join(', ') || t('pdf.none')}</Text>}
          {intake && <Text>{t('intake.keys')}: {insp.keysCount ?? '—'} · {t('intake.spareWheel')}: {insp.spareWheel ? t('common.yes') : t('common.no')} · {t('intake.jack')}: {insp.jack ? t('common.yes') : t('common.no')} · Mulkiya: {insp.mulkiyaInCar ? t('common.yes') : t('common.no')}</Text>}
          {intake && <Text>{t('intake.belongings')}: {insp.belongings || t('pdf.none')}</Text>}
          {intake && <Text>{t('order.complaint')}: {insp.complaint}</Text>}
          {intake && insp.accidentRepair && <Text>{t('intake.policeReport')}: {insp.policeReportNo}</Text>}
          {!intake && b.order.testDriveStartKm !== undefined && <Text>{t('qc.testDrive')}: {b.order.testDriveStartKm} → {b.order.testDriveEndKm ?? '—'} {t('unit.km')}</Text>}
        </View>
        {intake && (
          <>
            <Text style={s.h2}>{t('pdf.damage')}</Text>
            {insp.noDamage ? <Text>{t('damage.none')}</Text> : marks.map((m, i) => <Text key={m.id}>{i + 1}. {t(partLabelKey(partOfMark(shape, m)))} — {t(`damage.type.${m.type}`)}{m.note ? ` — ${m.note}` : ''}</Text>)}
          </>
        )}
        {!intake && (
          <>
            <Text style={s.h2}>{t('handover.done')}</Text>
            {approved.map((i) => (
              <View key={i.id} style={s.between}>
                <Text>• {itemTitle(i, lang)}{i.partNumber ? ` (${i.partNumber})` : ''}{i.customerSupplied ? ` — ${t('item.customerSupplied')}` : ''}</Text>
                <Text>{formatAed(itemAmounts(i).gross, lang)}</Text>
              </View>
            ))}
            {declined.length > 0 && (
              <>
                <Text style={s.h2}>{t('handover.declined')}</Text>
                {declined.map((i) => <Text key={i.id}>• {itemTitle(i, lang)} — {t('handover.declinedOn', { date: formatDate(declinedAt(i.id)) })}</Text>)}
              </>
            )}
            {b.intake?.conditions?.oldParts && <Text style={{ marginTop: 6 }}>{t('cond.oldParts')}: {t(`cond.${b.intake.conditions.oldParts}`)}</Text>}
            <Text style={[s.box, { fontSize: 8 }]}>{warranty}</Text>
          </>
        )}
        <Text style={s.h2}>{t('pdf.photos')} ({photos.length})</Text>
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          {thumbs.map(({ m, url }) =>
            url ? (
              <View key={m.id} wrap={false} style={{ marginBottom: 4 }}>
                <Image src={url} style={s.photo} />
                <Text style={{ fontSize: 6.5, color: '#555' }}>{t(`slot.${m.slot}`, { defaultValue: m.slot })} · {formatDateTime(m.createdAt)}</Text>
              </View>
            ) : null,
          )}
        </View>
        {Object.keys(insp.skippedPhotos).length > 0 && (
          <Text style={s.muted}>{t('pdf.skippedPhotos')}: {Object.entries(insp.skippedPhotos).map(([k, v]) => `${t(`slot.${k}`)} — ${v}`).join('; ')}</Text>
        )}
        {intake && c && (
          <View style={s.box} wrap={false}>
            <Text style={s.bold}>{t('pdf.conditions')}</Text>
            {/* No-call limit, old parts and parking/diagnostics fees exist only on acts signed before the fast check-in. */}
            {c.noCallLimitFils !== undefined && <Text>{t('cond.noCallLimit')}: {c.noCallLimitFils ? formatAed(c.noCallLimitFils, lang) : t('cond.alwaysCall')}</Text>}
            <Text>
              {c.oldParts ? `${t('cond.oldParts')}: ${t(`cond.${c.oldParts}`)} · ` : ''}
              {t('cond.testDrive')}: {c.testDriveAllowed ? t('common.yes') : t('common.no')}
            </Text>
            {c.freeStorageDays !== undefined && (
              <Text>
                {t('cond.freeStorage')}: {c.freeStorageDays} · {t('cond.storageFee')}: {formatAed(c.storageFeePerDayFils ?? 0, lang)} · {t('cond.diagnosticsFee')}: {formatAed(c.diagnosticsFeeFils ?? 0, lang)}
              </Text>
            )}
            {(b.order.promisedReadyAt ?? c.promisedReadyAt) && <Text>{t('cond.promised')}: {formatDateTime(new Date((b.order.promisedReadyAt ?? c.promisedReadyAt)!).toISOString())}</Text>}
            <Text style={{ marginTop: 4, fontSize: 7.5, color: '#444' }}>{b.settings.intakeTerms[lang]}</Text>
          </View>
        )}
        {!intake && <Text style={[s.box, { fontSize: 8 }]}>{t('pdf.handoverStatement')}</Text>}
        <View style={[s.between, { marginTop: 10 }]} wrap={false}>
          <View>
            <Text>{t('sign.signedBy')}: <Text style={s.bold}>{insp.signerName ?? '—'}</Text></Text>
            <Text style={s.muted}>{formatDateTime(insp.signedAt)}</Text>
          </View>
          {sig && <Image src={sig} style={{ width: 160, height: 60, objectFit: 'contain' }} />}
        </View>
        <Text style={{ marginTop: 8, fontSize: 6, color: '#999' }}>{t('pdf.hashes')}: {media.filter((m) => m.kind !== 'pdf').map((m) => `${m.slot}:${m.sha256.slice(0, 12)}`).join(' ')}</Text>
        <Footer settings={b.settings} lang={lang} />
      </Page>
    </Document>
  ));
}

/* ---------------- Quotation and tax invoice, as the garage's own documents ---------------- */

const METHOD_EN: Record<PayMethod, string> = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', cheque: 'Cheque', outside: 'Paid to the owner' };

/** "CC 78728", "5 / 87920" (a number code, as Abu Dhabi plates were written there). */
const plateText = (v: Vehicle) => {
  const p = normalizePlate(v.plate);
  return [p.code, p.number].filter(Boolean).join(/^\d+$/.test(p.code) ? ' / ' : ' ');
};

function SellerBlock({ s, lines }: { s: { name: string; phone?: string; email?: string; trn?: string }; lines: ReactNode }) {
  const air = useAir();
  return (
    <View style={{ width: 290, paddingLeft: 3.7 }}>
      <BlockLabel en="SELLER" ar={AR_LABEL.seller} />
      <Text style={{ fontSize: 12, marginBottom: air.name }}>{s.name}</Text>
      {s.phone ? <BiLine en="Telephone" ar={AR_LABEL.telephone} value={formatPhone(s.phone)} /> : null}
      {s.email ? <BiLine en="Email" ar={AR_LABEL.email} value={s.email} /> : null}
      <BiLine en="Tax ID" ar={AR_LABEL.taxId} value={`(TRN): ${s.trn || '—'}`} colon={false} />
      {lines}
    </View>
  );
}

/** A car as a document shows it: its make and model, its plate, its VIN. */
const carShown = (v: Vehicle) => ({ name: [v.make, v.model].filter(Boolean).join(' '), plate: plateText(v), ...(v.vin ? { vin: v.vin } : {}) });

/** "BILL TO" / "QUOTATION TO": the customer and the car (as the document has it — `shown`), right-aligned. */
function CustomerBlock({ en, ar, party, vehicle, shown }: { en: string; ar: string; party: { name: string; phone?: string; email?: string; trn?: string; address?: string }; vehicle?: Vehicle; shown?: { name: string; plate: string; vin?: string } }) {
  const as = shown ?? (vehicle ? carShown(vehicle) : { name: '', plate: '' });
  const car = as.name;
  const plate = as.plate;
  const gap = useAir().line - 0.3;
  return (
    <View style={{ width: 236, alignItems: 'flex-end', paddingRight: 3.7 }}>
      <BlockLabel en={en} ar={ar} right />
      <Text style={{ fontSize: 12, textAlign: 'right', marginBottom: gap }}>{party.name || '—'}</Text>
      {party.phone ? <Text style={{ fontSize: 9.8, marginBottom: gap }}>{formatPhone(party.phone)}</Text> : null}
      {party.email ? <Text style={{ fontSize: 9.8, marginBottom: gap }}>{party.email}</Text> : null}
      {party.trn ? <BiLine right en="Tax ID" ar={AR_LABEL.taxId} value={`(TRN): ${party.trn}`} colon={false} /> : null}
      {party.address ? <Text style={{ fontSize: 9, textAlign: 'right', marginBottom: gap }}>{party.address}</Text> : null}
      {car ? <Text style={{ fontSize: 9, marginTop: gap, marginBottom: gap }}>{car}</Text> : null}
      {plate ? <BiLine right en="PLATE" ar={AR_LABEL.plate} value={plate} /> : null}
      {as.vin ? <BiLine right en="VIN / Chassis Num  (VIN)" ar={AR_LABEL.vin} value={as.vin} /> : null}
    </View>
  );
}

/** The seller's and the customer's blocks side by side under the title bar. */
function PartyBlocks({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: useAir().blocks }}>{children}</View>;
}

/** Customer of a quotation (the invoice keeps its own snapshot of the buyer — `invoiceBuyer`). */
const partyOf = (c: Customer) => ({ name: buyerName(c), phone: c.phone, email: c.email, trn: c.trn, address: c.address });

/** A document's discount without VAT (its discount lines' net and the lines' own discounts — v0.82, negative); none — 0. */
const netDiscount = (lines: { kind: string; net: number; discountFils?: number }[]) =>
  lines.filter((l) => l.kind === 'discount').reduce((a, l) => a + l.net, 0) - lines.filter((l) => l.kind !== 'discount').reduce((a, l) => a + (l.discountFils ?? 0), 0);
/** «Discount 10%» only when the job's discount alone is: lines with their own discount say the amount only. */
const pctLabel = (lines: { kind: string; discountFils?: number }[], titles: string[]) => (lines.some((l) => l.kind !== 'discount' && l.discountFils) ? undefined : discountPctLabel(titles));

/** The one VAT rate of a document's lines (not its discounts) — "VAT 5%"; rates that differ — none ("VAT"). */
function oneRate(lines: { kind: string; vatRateBp?: number }[]): number | undefined {
  const rates = new Set(lines.filter((l) => l.kind !== 'discount').map((l) => l.vatRateBp));
  return rates.size === 1 ? [...rates][0] : undefined;
}

function QuotationDocument({ fam, settings, customer, vehicle, number, date, validUntil, rows, totals, note, option, paid }: {
  fam: string;
  settings: Settings;
  customer: Customer;
  vehicle: Vehicle;
  number: string;
  date: string;
  validUntil?: string;
  rows: DocRow[];
  /** gross: the total; discount: without VAT, negative, if any; vatRateBp: the lines' one rate. */
  totals: { gross: number; vat: number; text?: string; discount?: number; discountLabel?: string; vatRateBp?: number };
  note?: string;
  /** One option of the quote (v0.90): its name under the number. */
  option?: string;
  /** Paid on the job before the invoice (v1.58.4): «Advance paid» and «Balance due» under the total. */
  paid?: number;
}) {
  const party = partyOf(customer);
  return (
    <Sheet id={quoteSheet(number)} fam={fam} label={`Quotation ${number}`} lines={rows.length}>
      <GarageHeader s={settings} />
      {/* As the invoice's: capitals, spaced (Б3: «Quotation» in small letters, «TAX INVOICE» in capitals). */}
      <TitleBar en="QUOTATION" ar={AR_LABEL.quotation} />
      <PartyBlocks>
        <SellerBlock
          s={settings}
          lines={
            <>
              <BiLine en="Quotation Number" ar={AR_LABEL.quotationNumber} value={number} />
              {option ? <BiLine en="Option" ar={AR_LABEL.option} value={option} /> : null}
              <BiLine en="Date" ar={AR_LABEL.date} value={formatDocDate(date)} />
              {validUntil ? <BiLine en="Valid until" ar={AR_LABEL.validUntil} value={formatDate(validUntil)} /> : null}
            </>
          }
        />
        <CustomerBlock en="QUOTATION TO" ar={AR_LABEL.quotationTo} party={party} vehicle={vehicle} />
      </PartyBlocks>
      {/* v1.58.5: the totals, the signatures and the footer stay with the last lines — never alone on a sheet. */}
      <ItemsTable rows={rows}>
        <Totals
          qty={rows.reduce((a, r) => a + (r.total < 0 ? 0 : r.qty), 0)}
          discount={totals.discount}
          discountLabel={totals.discountLabel}
          vat={totals.vat}
          vatRateBp={totals.vatRateBp}
          total={totals.gross}
          totalText={totals.text}
          paid={paid}
          advance
          notes={note ? <Text style={{ fontSize: 8, color: COLOR.head, marginTop: 2 }}>{note}</Text> : undefined}
        />
        <Signatures company={settings.name} customer={party.name || '—'} />
        <GarageFooter s={settings} />
      </ItemsTable>
    </Sheet>
  );
}

/** Quotation of a sent estimate version (detailed path): its frozen lines and prices. */
/**
 * A quote as it went: the whole job when it went (v1.51 — every line that counts and the total of them all, `shownQuote`), or
 * `again` (a quote sent before v1.51 going again with the job as the customer has been told it now — services/estimate `quoteAgain`).
 */
export async function renderVersion(versionId: string, again?: WholeQuote): Promise<Blob> {
  const v = await db.versions.get(versionId);
  if (!v) throw new Error('not found');
  const b = (await loadOrderBundle(v.orderId))!;
  const t = tFor(v.language);
  const q = again ?? shownQuote(v);
  const ranged = (i: SnapshotItem) => i.minGross !== undefined && i.maxGross !== undefined && i.minGross !== i.maxGross;
  // The lines at their own prices; the job's discount once, in the totals (v1.62 — not shared over the lines).
  const spread = discountInTotals(q.items);
  const rows: DocRow[] = spread.lines.map(({ line: i, discount, vat, gross }) =>
    ranged(i)
      ? { description: lineName(i.title, i.kind), detail: i.detail, qty: i.qty, total: i.maxGross!, totalText: `${aed(i.minGross!)} – ${formatAed(i.maxGross!, 'en', false)}` }
      : { description: lineName(i.title, i.kind) + (i.customerSupplied ? ' (customer supplied part)' : ''), detail: i.detail, ...(i.section ? { section: i.section } : {}), price: Math.round((i.net + (i.discountFils ?? 0)) / (i.qty || 1)), discount, vat, qty: i.qty, total: gross },
  );
  const vat = rows.reduce((a, r) => a + (r.vat ?? 0), 0) + spread.vat;
  const discountLabel = pctLabel(q.items, q.items.filter((i) => i.kind === 'discount').map((i) => i.title));
  const upTo = q.maxGross !== q.fixedGross;
  const note = [v.reason, q.items.some((i) => i.block === 'B') ? t('msg.bExplain') : ''].filter(Boolean).join(' ');
  const advice = adviceRows(b.order, b.items);
  return render((fam) => (
    <Document title={`Quotation ${b.order.number}${!isFirstQuote(v) ? `-v${v.number}` : ''}`}>
      <QuotationDocument
        fam={fam}
        settings={b.settings}
        customer={b.customer}
        vehicle={b.vehicle}
        number={`${b.order.number}${!isFirstQuote(v) ? `-v${v.number}` : ''}`}
        date={v.sentAt}
        validUntil={v.validUntil}
        rows={rows}
        totals={{ gross: q.fixedGross, vat, discount: netDiscount(q.items), discountLabel, vatRateBp: oneRate(q.items), text: upTo ? `${aed(q.fixedGross)} – ${formatAed(q.maxGross, 'en', false)}` : undefined }}
        note={note || undefined}
        paid={upTo ? undefined : prepaidOf(b)}
      />
      {/* v1.63: the job's recommendations — a page of their own. */}
      {advice.length ? <AdvicePage fam={fam} settings={b.settings} vehicle={b.vehicle} number={b.order.number} rows={advice} /> : null}
    </Document>
  ));
}

/** Paid on the job before its invoice (v1.58.4: «предоплата не отображается в смете»): the quote shows it under the total. */
const prepaidOf = (b: { payments: Payment[]; invoices: Invoice[] }) => (activeInvoice(b.invoices) ? undefined : Math.max(0, paidNet(b.payments)) || undefined);

/** The rows and totals of a quote of these lines: the job's own, or one of its options (v0.90). */
function quoteOf(items: OrderItem[], sections: ReturnType<typeof sectionsOf> = null) {
  const priced = items.map((i) => ({ ...itemAmounts(i), kind: i.kind, vatRateBp: i.vatRateBp, item: i, ...(itemOff(i) ? { discountFils: itemOff(i) } : {}) }));
  const spread = discountInTotals(priced);
  const rows: DocRow[] = spread.lines.map(({ line: { item: i }, discount, vat, gross }) => ({ description: itemTitle(i, 'en') + (i.customerSupplied ? ' (customer supplied part)' : ''), detail: tidyDetail(i.detail), ...(sections?.name(i) ? { section: sections.name(i) } : {}), price: i.customerSupplied ? 0 : i.unitPriceFils, discount, vat, qty: i.qty, total: gross }));
  // The job's discount — in the totals only (v1.62).
  const gross = rows.reduce((x, r) => x + r.total, 0) + spread.discount;
  const vat = rows.reduce((x, r) => x + (r.vat ?? 0), 0) + spread.vat;
  const discountLabel = pctLabel(priced, items.filter((i) => i.kind === 'discount').map((i) => itemTitle(i, 'en')));
  return { rows, totals: { gross, vat, discount: netDiscount(priced), discountLabel, vatRateBp: oneRate(priced) } };
}

/**
 * The quote's options (v0.90, #72): a page each — its lines, its total, «Option» and its name under the number
 * («434-1», «434-2»). `ids` — only those.
 */
export async function renderQuoteOptions(orderId: string, ids?: string[]): Promise<Blob> {
  const b = (await loadOrderBundle(orderId))!;
  const all = liveOptions(b.items, b.order.quoteOptions);
  const now = nowIso();
  return render((fam) => (
    <Document title={`Quotation ${b.order.number} — options`}>
      {all.map((o, k) =>
        ids && !ids.includes(o.id) ? null : (
          <QuotationDocument
            key={o.id}
            fam={fam}
            settings={b.settings}
            customer={b.customer}
            vehicle={b.vehicle}
            number={`${b.order.number}-${k + 1}`}
            option={optionName(o, k + 1, 'en')}
            date={now}
            validUntil={addDays(now, b.settings.estimateValidityDays)}
            {...quoteOf(optionItems(b.items, o))}
          />
        ),
      )}
    </Document>
  ));
}

/**
 * Every group of the job's lines (v1.45.1): a page each — its lines, its total, «419-1», «419-2» and its name under the number; the
 * groups with lines, in their tabs' order (domain/lineGroups.ts `groupsToSend`).
 */
export async function renderQuotationGroups(orderId: string): Promise<Blob> {
  const b = (await loadOrderBundle(orderId))!;
  const groups = groupsOf(b.order);
  const sent = groupsToSend(b.order, b.items, 'en');
  const now = nowIso();
  return render((fam) => (
    <Document title={`Quotation ${b.order.number} — groups`}>
      {sent.map((g) => {
        const k = groups.findIndex((x) => x.id === g.id);
        return (
          <QuotationDocument
            key={g.id}
            fam={fam}
            settings={b.settings}
            customer={b.customer}
            vehicle={b.vehicle}
            number={`${b.order.number}-${k + 1}`}
            option={g.name}
            date={now}
            validUntil={addDays(now, b.settings.estimateValidityDays)}
            {...quoteOf(g.items)}
          />
        );
      })}
    </Document>
  ));
}

/** Quotation of the job's current lines (quick path), before the invoice is issued. */
export async function renderQuotation(orderId: string, group?: string): Promise<Blob> {
  const b = (await loadOrderBundle(orderId))!;
  // The lines that count — not the unconfirmed ones (v0.88). v1.45 (#40): a job with groups — the group asked for (the tab it was
  // printed from: «печатаются позиции именно той группы»), its number «419-2» and its name under it.
  const groups = groupsOf(b.order);
  const k = group && groups.length > 1 ? groups.findIndex((g) => g.id === group) : -1;
  // v1.56: the job's parts on one quote — a section each, the total of them all.
  const sections = k >= 0 ? null : sectionsOf(b.order, b.items);
  const { rows, totals } = quoteOf(k >= 0 ? groupQuote(b.order, b.items, group!) : bySections(liveLines(b.items), sections), sections);
  const advice = adviceRows(b.order, b.items);
  const now = nowIso();
  return render((fam) => (
    <Document title={`Quotation ${b.order.number}${k >= 0 ? `-${k + 1}` : ''}`}>
      <QuotationDocument
        fam={fam}
        settings={b.settings}
        customer={b.customer}
        vehicle={b.vehicle}
        number={k >= 0 ? `${b.order.number}-${k + 1}` : String(b.order.number)}
        option={k >= 0 ? groupName(groups[k], k + 1, 'en', groupsParts(b.order)) : undefined}
        date={now}
        validUntil={addDays(now, b.settings.estimateValidityDays)}
        rows={rows}
        totals={totals}
        paid={k >= 0 ? undefined : prepaidOf(b)}
      />
      {/* v1.63: the job's recommendations — a page of their own (the job's quote, not a group's). */}
      {k < 0 && advice.length ? <AdvicePage fam={fam} settings={b.settings} vehicle={b.vehicle} number={b.order.number} rows={advice} /> : null}
    </Document>
  ));
}

/**
 * Tax invoice (and credit note) as the garage's own: seller with TRN, the invoice number (it is the job's, v0.42.3),
 * the customer with the car, lines with price excl. VAT, their part of the discount and VAT, totals incl.
 * VAT (Subtotal − Discount = Total), barcodes and a QR code with the invoice summary. Always in English
 * with Arabic labels (UAE tax invoice).
 */
/**
 * A tax invoice's page as it is drawn (v0.45: the garage's own invoices and those from before this app, in a customer's
 * report, go through the one page): the letterhead, the seller with the document's number and day, the buyer with the
 * car as the document has it, the lines, the totals, the codes.
 */
export interface InvoicePageView {
  head: Settings;
  seller: { name: string; phone?: string; email?: string; trn?: string };
  credit?: boolean;
  /** "Invoice Number" (or a job's "Job ID" on an invoice from before), and the number. */
  numberLabel: { en: string; ar: string };
  number: string;
  reference?: string;
  dateText: string;
  buyer: { name: string; phone?: string; email?: string; trn?: string; address?: string };
  /** The car as the document has it: "Nissan Urvan (White)", "W 93527", its VIN. */
  car: { name: string; plate: string; vin?: string };
  rows: DocRow[];
  qty: number;
  discount: number;
  discountLabel?: string;
  vat: number;
  vatRateBp?: number;
  total: number;
  /** Paid of it so far (v1.58.4): «Paid» and «Balance due» under the total. */
  paidFils?: number;
  paidAt?: string;
  paymentMethod?: string;
  bankDetails?: string;
  codes?: { invoiceNo: string; qrText: string };
}

export function InvoicePage({ fam, v }: { fam: string; v: InvoicePageView }) {
  return (
    <Sheet id={invoiceSheet(v)} fam={fam} label={`${v.credit ? 'Credit note' : 'Invoice'} ${v.number}`} lines={v.rows.length}>
      <GarageHeader s={v.head} />
      <TitleBar en={v.credit ? 'TAX CREDIT NOTE' : 'TAX INVOICE'} ar={v.credit ? AR_LABEL.creditNote : AR_LABEL.taxInvoice} />
      <PartyBlocks>
        <SellerBlock
          s={v.seller}
          lines={
            <>
              <BiLine en={v.numberLabel.en} ar={v.numberLabel.ar} value={v.number} />
              {v.reference ? <BiLine en="Reference" ar={AR_LABEL.reference} value={v.reference} /> : null}
              <BiLine en="Date" ar={AR_LABEL.date} value={v.dateText} />
            </>
          }
        />
        <CustomerBlock en="BILL TO" ar={AR_LABEL.billTo} party={v.buyer} shown={v.car} />
      </PartyBlocks>
      {/* v1.58.5: the totals, the codes and the footer stay with the last lines — never alone on a sheet. */}
      <ItemsTable rows={v.rows}>
        <Totals
          qty={v.qty}
          discount={v.discount}
          discountLabel={v.discountLabel}
          vat={v.vat}
          vatRateBp={v.vatRateBp}
          total={v.total}
          paid={v.paidFils}
          notes={
            <>
              {v.paidAt ? <PaidStamp on={formatDate(v.paidAt)} /> : null}
              {v.paymentMethod ? <BiLine en="Payment method" ar={AR_LABEL.paymentMethod} value={v.paymentMethod} color={COLOR.head} /> : null}
              {v.bankDetails ? <Text style={{ fontSize: 8, color: COLOR.head, marginTop: 2 }}>{v.bankDetails}</Text> : null}
            </>
          }
        />
        {/* Only the invoice's own number (v0.42.3, the user: «только инвойс номер в инвойсе, убери job номер»). */}
        {v.codes ? <Codes invoiceNo={v.codes.invoiceNo} qrText={v.codes.qrText} /> : null}
        <GarageFooter s={v.head} />
      </ItemsTable>
    </Sheet>
  );
}

/** The page of one of this app's invoices (or credit notes). `paidAt` — paid in full then: the PAID stamp. */
export async function invoicePageView(invoiceId: string, paidAt?: string): Promise<InvoicePageView> {
  const inv = await db.invoices.get(invoiceId);
  if (!inv) throw new Error('not found');
  const b = (await loadOrderBundle(inv.orderId))!;
  const credit = inv.type === 'credit_note';
  const original = inv.originalInvoiceId ? await db.invoices.get(inv.originalInvoiceId) : undefined;
  // The seller as it was when the invoice was issued; Arabic name/address from settings for older invoices.
  const seller = { ...inv.seller, nameAr: inv.seller.nameAr ?? b.settings.nameAr, addressAr: inv.seller.addressAr ?? b.settings.addressAr };
  const head: Settings = { ...b.settings, name: seller.name, address: seller.address ?? '', phone: seller.phone ?? '', nameAr: seller.nameAr, addressAr: seller.addressAr };
  // The lines at their own prices; the job's discount once, in the totals (v1.62).
  const spread = discountInTotals(inv.lines);
  const rows: DocRow[] = [
    ...spread.lines.map(({ line: l, discount, vat, gross }) => ({
      description: lineName(l.description, l.kind) + (l.customerSupplied ? ' (customer supplied part)' : ''),
      detail: l.detail,
      price: l.unitPriceFils,
      ...(l.section ? { section: l.section } : {}),
      discount,
      vat,
      qty: l.qty,
      total: gross,
    })),
  ];
  const discountLabel = pctLabel(inv.lines, inv.lines.filter((l) => l.kind === 'discount').map((l) => l.description));
  const qty = inv.lines.filter((l) => l.kind !== 'discount').reduce((a, l) => a + l.qty, 0);
  const methods = [...new Set(b.payments.filter((p) => p.kind !== 'refund').map((p) => METHOD_EN[p.method]))].join(', ');
  const qrText = [seller.name, `TRN ${seller.trn || '-'}`, `${credit ? 'Tax Credit Note' : 'Tax Invoice'} ${inv.number}`, formatDocDate(inv.issuedAt), `Total ${aed(inv.totalFils)}`, `VAT ${aed(inv.vatFils)}`].join('\n');
  return {
    head,
    seller,
    credit,
    numberLabel: credit ? { en: 'Credit Note Number', ar: AR_LABEL.creditNumber } : { en: 'Invoice Number', ar: AR_LABEL.invoiceNumber },
    number: inv.number,
    ...(original ? { reference: `${original.number}${inv.reason ? ` — ${inv.reason}` : ''}` } : {}),
    dateText: formatDocDate(inv.issuedAt),
    // The buyer it was issued to; what that left blank — the job's customer now (added after the invoice).
    buyer: invoiceBuyer(inv.buyer, b.customer),
    car: carShown(b.vehicle),
    rows,
    qty,
    discount: netDiscount(inv.lines),
    discountLabel,
    vat: inv.vatFils,
    vatRateBp: oneRate(inv.lines),
    total: inv.totalFils,
    ...(paidOnInvoice(inv, b.invoices, b.payments) ? { paidFils: paidOnInvoice(inv, b.invoices, b.payments) } : {}),
    ...(paidAt ? { paidAt } : {}),
    ...(methods ? { paymentMethod: methods } : {}),
    ...(b.settings.bankDetails ? { bankDetails: b.settings.bankDetails } : {}),
    codes: { invoiceNo: inv.number, qrText },
  };
}

/** `paidAt` — paid in full then (v0.38): the PAID stamp beside the totals. */
export async function renderInvoice(invoiceId: string, paidAt?: string): Promise<Blob> {
  const v = await invoicePageView(invoiceId, paidAt);
  // v1.63: the job's recommendations — a page of their own after a tax invoice (not a credit note).
  const inv = await db.invoices.get(invoiceId);
  const b = inv && inv.type !== 'credit_note' ? await loadOrderBundle(inv.orderId) : undefined;
  const advice = b ? adviceRows(b.order, b.items) : [];
  return render((fam) => (
    <Document title={v.number}>
      <InvoicePage fam={fam} v={v} />
      {b && advice.length ? <AdvicePage fam={fam} settings={b.settings} vehicle={b.vehicle} number={b.order.number} rows={advice} /> : null}
    </Document>
  ));
}

/**
 * Papers' scans and a job's invoice in one file (v1.68, the owner: «при отправке расходов владельцу… скан и инвойс работы были в
 * одном файле, но инвойс работы на последней странице»): each scan a page as it is kept (A4 — `onA4`: an A-series sheet edge to
 * edge, a till receipt at a roll's width at the top), the JPEG as it is; then the invoice's own pages, as its PDF draws them.
 */
export async function renderScansAndInvoice(pages: { src: string; w: number; h: number }[], invoiceId: string, title: string, paidAt?: string): Promise<Blob> {
  const v = await invoicePageView(invoiceId, paidAt);
  return render((fam) => (
    <Document title={title}>
      {pages.map((p, i) => {
        const at = onA4(p.w, p.h);
        return (
          <Page key={`scan-${i}`} size="A4" orientation={at.landscape ? 'landscape' : 'portrait'} style={{ position: 'relative' }}>
            <Image src={p.src} style={{ position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h }} />
          </Page>
        );
      })}
      <InvoicePage fam={fam} v={v} />
    </Document>
  ));
}

/** A line of the receipt's sums: the words on the left, the sum on the right. */
function SumRow({ en, ar, value, bold }: { en: string; ar: string; value: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 2.5, borderBottomWidth: 0.5, borderColor: COLOR.rowRule }}>
      <BiLine en={en} ar={ar} bold={bold} mb={0} />
      <Text style={{ fontSize: bold ? 10 : 9, fontWeight: bold ? 'bold' : 'normal' }}>{value}</Text>
    </View>
  );
}

/**
 * A job payment's receipt (v1.67, the owner's note №50: «добавить кнопку скачивания квитанции платежа (receipt)»), as the garage's
 * own documents (the tax invoice's header, title bar, English with Arabic): its number and day, whom it came from and the car, the
 * sum in figures and in words, how and what for, where the invoice stood once it came (paid so far, left — PAID when nothing is),
 * the signatures. Half a sheet (A5).
 */
export async function renderReceipt(paymentId: string): Promise<Blob> {
  const p = await db.payments.get(paymentId);
  if (!p) throw new Error('not found');
  const b = (await loadOrderBundle(p.orderId))!;
  const refund = p.kind === 'refund';
  const fig = receiptFigures(p, b.payments, b.invoices);
  const head = b.settings;
  const who = partyOf(b.customer);
  const car = carShown(b.vehicle);
  const forWhat = p.kind === 'prepayment' ? `Advance payment, job ${b.order.number}` : `${refund ? 'Refund, ' : ''}${fig.invoiceNumber ? `Tax Invoice ${fig.invoiceNumber}` : `job ${b.order.number}`}`;
  const sign = (en: string, ar: string, capEn: string, capAr: string) => ({ en, ar, capEn, capAr });
  return render((fam) => (
    <Document title={p.receiptNumber}>
      <Page size="A5" style={{ fontFamily: fam, fontSize: 9, color: '#000', paddingTop: 26, paddingHorizontal: 26, paddingBottom: 26 }}>
        <GarageHeader s={head} compact />
        <TitleBar en={refund ? 'REFUND RECEIPT' : 'PAYMENT RECEIPT'} ar={refund ? AR_TITLE.refund : AR_TITLE.receipt} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
          <View style={{ width: 178 }}>
            <BiLine en="Receipt No." ar={AR_LABEL.receiptNumber} value={p.receiptNumber} bold />
            <BiLine en="Date" ar={AR_LABEL.date} value={formatDocDate(p.receivedAt)} />
            <BiLine en="Job No." ar={AR_LABEL.order} value={String(b.order.number)} />
            {fig.invoiceNumber ? <BiLine en="Invoice No." ar={AR_LABEL.invoiceNumber} value={fig.invoiceNumber} /> : null}
            {head.trn ? <BiLine en="TRN" ar={AR_LABEL.taxId} value={head.trn} /> : null}
          </View>
          <View style={{ width: 172, alignItems: 'flex-end' }}>
            <BlockLabel en={refund ? 'PAID TO' : 'RECEIVED FROM'} ar={refund ? AR_LABEL.paidTo : AR_LABEL.receivedFrom} right />
            <Text style={{ fontSize: 11, textAlign: 'right', marginBottom: 2 }}>{who.name || '—'}</Text>
            {who.phone ? <Text style={{ fontSize: 9, marginBottom: 2 }}>{formatPhone(who.phone)}</Text> : null}
            {who.trn ? <Text style={{ fontSize: 8.5, marginBottom: 2 }}>TRN: {who.trn}</Text> : null}
            {car.name ? <Text style={{ fontSize: 9, marginTop: 2, marginBottom: 2, textAlign: 'right' }}>{car.name}</Text> : null}
            {car.plate ? <BiLine right en="PLATE" ar={AR_LABEL.plate} value={car.plate} /> : null}
          </View>
        </View>
        {/* The sum, in figures and in words. */}
        <View style={{ marginTop: 12, borderWidth: 0.8, borderColor: COLOR.boxRule, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 10 }} wrap={false}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <BiLine en={refund ? 'Amount refunded' : 'Amount received'} ar={refund ? AR_LABEL.amountRefunded : AR_LABEL.amountReceived} bold mb={0} />
            <Text style={{ fontSize: 16, fontWeight: 'bold' }}>{aed(p.amountFils)}</Text>
          </View>
          <View style={{ marginTop: 5 }}>
            <BiLine en="The sum of" ar={AR_LABEL.sumOf} value={aedWords(p.amountFils)} mb={0} />
          </View>
        </View>
        <View style={{ marginTop: 8 }}>
          <BiLine en="Payment method" ar={AR_LABEL.paymentMethod} value={METHOD_EN[p.method]} />
          {p.reference ? <BiLine en="Reference" ar={AR_LABEL.reference} value={p.reference} /> : null}
          <BiLine en="For" ar={AR_LABEL.forWhat} value={forWhat} />
        </View>
        {/* Where the invoice stood once it came. */}
        {fig.totalFils !== undefined && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 4 }} wrap={false}>
            <View>{!refund && fig.dueFils === 0 ? <PaidStamp on={formatDate(p.receivedAt)} /> : null}</View>
            <View style={{ width: 196 }}>
              <SumRow en="Invoice total" ar={AR_LABEL.invoiceTotal} value={aed(fig.totalFils)} />
              <SumRow en="Paid to date" ar={AR_LABEL.paidToDate} value={aed(fig.paidFils ?? 0)} />
              <SumRow en="Balance due" ar={AR_LABEL.balanceDue} value={aed(fig.dueFils ?? 0)} bold />
            </View>
          </View>
        )}
        <Signatures
          company={head.name}
          customer={who.name}
          left={sign('RECEIVED BY', AR_LABEL.receivedBy, 'Signature & Stamp', AR_LABEL.signStamp)}
          right={sign(refund ? 'RECEIVED BY' : 'CUSTOMER', refund ? AR_LABEL.receivedBy : AR_LABEL.customer, 'Signature', AR_LABEL.signature)}
        />
        <GarageFooter s={head} />
      </Page>
    </Document>
  ));
}

/** A debt payment's receipt, as `services/documents.ts` `debtReceiptPdf` reads it. */
export interface DebtReceiptView {
  settings: Settings;
  /** Its receipt number (its first job payment's), if it has one. */
  number?: string;
  /** "17/12/2026, 15:40" — or the day alone when it was typed in on another day. */
  dateText: string;
  /** DD/MM/YYYY — the PAID stamp's day. */
  day: string;
  party: { name: string; phone?: string; trn?: string };
  amountFils: number;
  method: PayMethod;
  /** The invoices it paid; a total and what was left only where the account knows them. */
  rows: (Omit<DebtReceiptRow, 'totalFils' | 'leftFils' | 'date' | 'key'> & { date?: string; totalFils?: number; leftFils?: number })[];
  restFils: number;
  /** The customer's debt before and after it — none when the account is not known. */
  beforeFils?: number;
  afterFils?: number;
}

/** A column's heading of the receipt's table: the English word, the Arabic under it. */
function DebtTh({ en, ar, w, right }: { en: string; ar: string; w?: number; right?: boolean }) {
  return (
    <View style={{ width: w, flex: w ? undefined : 1, alignItems: right ? 'flex-end' : 'flex-start' }}>
      <Text style={{ fontSize: 7.5, fontWeight: 'bold', color: COLOR.label }}>{en}</Text>
      <Ar size={7.5} inline={false} color={COLOR.label} align={right ? 'right' : 'left'}>
        {ar}
      </Ar>
    </View>
  );
}

/**
 * A debt payment's receipt (v1.91, the owner's note №79: «добавить тут печать пдф квитанции, для подтверждения что я получил
 * деньги»), as the job payment's (v1.67): the garage's header, the title bar, whom it came from, the sum in figures and in words, how;
 * the invoices it paid — each with its total, what this payment set against it and what was left of it — and what none took; the
 * customer's debt before and after it (PAID once nothing is left); the signatures. Half a sheet (A5).
 */
export async function renderDebtReceipt(v: DebtReceiptView): Promise<Blob> {
  const head = v.settings;
  const sign = (en: string, ar: string, capEn: string, capAr: string) => ({ en, ar, capEn, capAr });
  const forWhat = v.rows.length ? 'Payment of outstanding invoices' : 'Payment on account';
  const cell = (w?: number, right?: boolean) => ({ width: w, flex: w ? undefined : 1, textAlign: right ? ('right' as const) : ('left' as const), fontSize: 8.5 });
  return render((fam) => (
    <Document title={v.number ?? 'Receipt'}>
      <Page size="A5" style={{ fontFamily: fam, fontSize: 9, color: '#000', paddingTop: 26, paddingHorizontal: 26, paddingBottom: 26 }}>
        <GarageHeader s={head} compact />
        <TitleBar en="PAYMENT RECEIPT" ar={AR_TITLE.receipt} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
          <View style={{ width: 178 }}>
            {v.number ? <BiLine en="Receipt No." ar={AR_LABEL.receiptNumber} value={v.number} bold /> : null}
            <BiLine en="Date" ar={AR_LABEL.date} value={v.dateText} />
            {head.trn ? <BiLine en="TRN" ar={AR_LABEL.taxId} value={head.trn} /> : null}
          </View>
          <View style={{ width: 172, alignItems: 'flex-end' }}>
            <BlockLabel en="RECEIVED FROM" ar={AR_LABEL.receivedFrom} right />
            <Text style={{ fontSize: 11, textAlign: 'right', marginBottom: 2 }}>{v.party.name || '—'}</Text>
            {v.party.phone ? <Text style={{ fontSize: 9, marginBottom: 2 }}>{formatPhone(v.party.phone)}</Text> : null}
            {v.party.trn ? <Text style={{ fontSize: 8.5, marginBottom: 2 }}>TRN: {v.party.trn}</Text> : null}
          </View>
        </View>
        {/* The sum, in figures and in words. */}
        <View style={{ marginTop: 12, borderWidth: 0.8, borderColor: COLOR.boxRule, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 10 }} wrap={false}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <BiLine en="Amount received" ar={AR_LABEL.amountReceived} bold mb={0} />
            <Text style={{ fontSize: 16, fontWeight: 'bold' }}>{aed(v.amountFils)}</Text>
          </View>
          <View style={{ marginTop: 5 }}>
            <BiLine en="The sum of" ar={AR_LABEL.sumOf} value={aedWords(v.amountFils)} mb={0} />
          </View>
        </View>
        <View style={{ marginTop: 8 }}>
          <BiLine en="Payment method" ar={AR_LABEL.paymentMethod} value={METHOD_EN[v.method]} />
          <BiLine en="For" ar={AR_LABEL.forWhat} value={forWhat} />
        </View>
        {/* The invoices it paid: each one's total, what this payment set against it, what was left of it. */}
        {v.rows.length || v.restFils > 0 ? (
          <View style={{ marginTop: 6 }}>
            <BlockLabel en="INVOICES PAID" ar={AR_LABEL.invoicesPaid} />
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 3, borderBottomWidth: 0.7, borderColor: COLOR.rule }} fixed>
              <DebtTh en="Invoice" ar={AR_LABEL.invoice} />
              <DebtTh en="Date" ar={AR_LABEL.date} w={54} />
              <DebtTh en="Total" ar={AR_LABEL.total} w={62} right />
              <DebtTh en="Paid" ar={AR_LABEL.paid} w={62} right />
              <DebtTh en="Balance" ar={AR_LABEL.remaining} w={62} right />
            </View>
            {v.rows.map((r, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 3, borderBottomWidth: 0.5, borderColor: COLOR.rowRule }} wrap={false}>
                <View style={{ flex: 1, paddingRight: 4 }}>
                  <Text style={{ fontSize: 8.5, fontWeight: 'bold' }}>{r.number ?? '—'}</Text>
                  {r.label ? <Text style={{ fontSize: 7.5, color: COLOR.label }}>{r.label}</Text> : null}
                </View>
                <Text style={cell(54)}>{r.date ? formatDate(r.date) : ''}</Text>
                <Text style={cell(62, true)}>{r.totalFils !== undefined ? aed(r.totalFils) : ''}</Text>
                <Text style={{ ...cell(62, true), fontWeight: 'bold' }}>{aed(r.paidFils)}</Text>
                <Text style={cell(62, true)}>{r.leftFils !== undefined ? (r.leftFils > 0 ? aed(r.leftFils) : 'PAID') : ''}</Text>
              </View>
            ))}
            {v.restFils > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'baseline', paddingVertical: 3, borderBottomWidth: 0.5, borderColor: COLOR.rowRule }} wrap={false}>
                <View style={{ flex: 1 }}>
                  <BiLine en="On account" ar={AR_LABEL.onAccount} size={8.5} mb={0} />
                </View>
                <Text style={{ ...cell(62, true), fontWeight: 'bold' }}>{aed(v.restFils)}</Text>
                <Text style={cell(62, true)}> </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {/* The customer's debt before and after it. */}
        {v.afterFils !== undefined && v.beforeFils !== undefined && v.beforeFils > 0 && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 6 }} wrap={false}>
            <View>{v.afterFils === 0 ? <PaidStamp on={v.day} /> : null}</View>
            <View style={{ width: 196 }}>
              <SumRow en="Balance before" ar={AR_LABEL.balanceBefore} value={aed(v.beforeFils)} />
              <SumRow en="Paid now" ar={AR_LABEL.paid} value={aed(v.beforeFils - v.afterFils)} />
              <SumRow en="Balance due" ar={AR_LABEL.balanceDue} value={aed(v.afterFils)} bold />
            </View>
          </View>
        )}
        <Signatures company={head.name} customer={v.party.name} left={sign('RECEIVED BY', AR_LABEL.receivedBy, 'Signature & Stamp', AR_LABEL.signStamp)} right={sign('CUSTOMER', AR_LABEL.customer, 'Signature', AR_LABEL.signature)} />
        <GarageFooter s={head} />
      </Page>
    </Document>
  ));
}

export async function renderDebt(debtId: string): Promise<Blob> {
  const d = await db.debts.get(debtId);
  if (!d) throw new Error('not found');
  const b = (await loadOrderBundle(d.orderId))!;
  const lang = b.order.docLanguage;
  const t = tFor(lang);
  const sig = await mediaDataUrl(d.signatureMediaId, false);
  return render((fam) => (
    <Document title="debt">
      <Page size="A5" style={[s.page, { fontFamily: fam }]}>
        <Header settings={b.settings} compact title={t('pdf.debtTitle')} ar={AR_TITLE.debt} sub={formatDateTime(d.signedAt)} />
        <Parties customer={b.customer} vehicle={b.vehicle} order={b.order} lang={lang} />
        <Text style={[s.box, { marginTop: 10 }]}>{t('pdf.debtText', { name: b.customer.name, amount: formatAed(d.amountFils, lang), date: formatDate(d.dueDate), number: b.order.number })}</Text>
        {sig && <Image src={sig} style={{ width: 160, height: 60, objectFit: 'contain', marginTop: 10 }} />}
        <Text>{b.customer.name}</Text>
        <Footer settings={b.settings} lang={lang} />
      </Page>
    </Document>
  ));
}

export async function renderReport(r: Report, from: string, to: string, lang: Lang, cats: ExpenseCategory[]): Promise<Blob> {
  const settings = await getSettings();
  const t = tFor(lang);
  const row = (label: string, value: string, strong = false) => (
    <View style={[s.between, s.td]}>
      <Text style={strong ? s.bold : undefined}>{label}</Text>
      <Text style={strong ? s.bold : undefined}>{value}</Text>
    </View>
  );
  const a = (f: number) => formatAed(f, lang);
  return render((fam) => (
    <Document title="report">
      <Page size="A4" style={[s.page, { fontFamily: fam }]}>
        <Header settings={settings} title={t('report.title')} ar={AR_TITLE.report} sub={`${formatDate(from)} – ${formatDate(to)}`} />
        {row(t('report.received'), String(r.ordersReceived))}
        {row(t('report.delivered'), String(r.ordersDelivered))}
        {/* Every sum with VAT, as on the screen (v0.22); the parts of the revenue indented by no-break spaces
            (a plain space at the start of a block is eaten by the engine). */}
        {row(t('report.revenueGross'), a(r.revenueGross), true)}
        {row(`\u00a0\u00a0\u00a0${t('item.kind.labor')}`, a(r.laborGross))}
        {row(`\u00a0\u00a0\u00a0${t('item.kind.part')}`, a(r.partsGross))}
        {row(`\u00a0\u00a0\u00a0${t('report.other')}`, a(r.otherGross))}
        {r.otherIncome > 0 && row(t('report.otherIncome'), a(r.otherIncome))}
        {r.writtenOffGross > 0 && row(t('report.writtenOff'), a(r.writtenOffGross))}
        {row(t('report.partsCost'), a(r.partsCostGross))}
        {row(t('report.expenses'), a(r.expensesGross))}
        {row(t('report.grossProfit'), a(r.grossProfit), true)}
        {row(t('report.avgTicket'), a(r.averageTicketGross))}
        {row(t('payment.method.cash'), a(r.payments.cash))}
        {row(t('payment.method.card'), a(r.payments.card))}
        {row(t('payment.method.transfer'), a(r.payments.transfer))}
        {r.payments.cheque !== 0 && row(t('payment.method.cheque'), a(r.payments.cheque))}
        {r.payments.outside !== 0 && row(t('payment.method.outside'), a(r.payments.outside))}
        {row(t('report.cashDiff'), a(r.cashDiffFils))}
        <Text style={s.h2}>{t('expense.byCategory')}</Text>
        {r.expensesByCategory.map((c) => {
          const cat = cats.find((x) => x.id === c.categoryId);
          return <View key={c.categoryId}>{row(cat ? (lang === 'ru' ? cat.nameRu : cat.nameEn) : c.categoryId, a(c.gross))}</View>;
        })}
        <Text style={[s.muted, { marginTop: 8 }]}>{t('report.note')}</Text>
        <Footer settings={settings} lang={lang} />
      </Page>
    </Document>
  ));
}
