import { bodyShapeOf, orderMarks, partLabelKey, partOfMark } from '../domain/carBody';
import { liveLines } from '../domain/flow';
import { liveOptions, optionItems, optionName } from '../domain/quoteOptions';
import { bySections, groupName, groupQuote, groupsOf, groupsParts, groupsToSend, sectionsOf } from '../domain/lineGroups';
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { db } from '../db/db';
import { addDays, formatDate, formatDateTime, formatDocDate, nowIso } from '../domain/dates';
import { discountInTotals } from '../domain/discount';
import { activeInvoice, buyerName, paidNet } from '../domain/invoice';
import { REQUIRED_SLOTS } from '../domain/inspection';
import { checkLabel, lightLabel } from '../domain/quickLists';
import { itemAmounts, itemOff, itemTitle, lineName } from '../domain/items';
import { formatAed } from '../domain/money';
import { formatPhone } from '../domain/phone';
import { formatPlate } from '../domain/plates';
import type { Report } from '../domain/reports';
import type { Customer, ExpenseCategory, Invoice, Lang, Order, OrderItem, Payment, PayMethod, Settings, SnapshotItem, Vehicle, WholeQuote } from '../domain/types';
import { shownQuote, isFirstQuote } from '../domain/wholeQuote';
import { tFor } from '../i18n';
import { mediaDataUrl } from '../services/media';
import { loadOrderBundle } from '../services/orders';
import { getSettings } from '../services/settings';
import notoBold from './fonts/NotoSans-Bold.ttf?url';
import notoRegular from './fonts/NotoSans-Regular.ttf?url';
import { aed, Ar, AR_LABEL, BiLine, BlockLabel, COLOR, GarageFooter, GarageHeader, ItemsTable, PaidStamp, Sheet, Signatures, TitleBar, Totals, type DocRow } from './garage';
import { tidyDetail } from '../domain/lineDetail';
import { AdvicePage } from './advice';
import { CustomerBlock, InvoicePage, PartyBlocks, SellerBlock } from './invoicePage';
import { FACES, render } from './render';
import { adviceCar, adviceRows, invoicePageOf, METHOD_EN, netDiscount, oneRate, pctLabel, carShown, type InvoicePageView } from '../domain/invoicePage';
import { aedWords, receiptFigures, type DebtReceiptRow } from '../domain/payReceipt';
import { onA4 } from '../domain/paperPage';

// v1.90: the owner's reports in Noto Sans (latin and cyrillic, SIL OFL — fonts/NotoSans-OFL.txt).
FACES.sans = { regular: notoRegular, bold: notoBold };
export { InvoicePage } from './invoicePage';
export { render as renderDoc, type DocFace } from './render';
export type { InvoicePageView } from '../domain/invoicePage';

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

/** Customer of a quotation (the invoice keeps its own snapshot of the buyer — `invoiceBuyer`). */
const partyOf = (c: Customer) => ({ name: buyerName(c), phone: c.phone, email: c.email, trn: c.trn, address: c.address });

/** (its one-sheet page, as `render` tells it apart) */
QuotationDocument.sheet = (p: { number: string }) => `q:${p.number}`;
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
    <Sheet id={QuotationDocument.sheet({ number })} fam={fam} label={`Quotation ${number}`} lines={rows.length}>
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
      {advice.length ? <AdvicePage fam={fam} settings={b.settings} car={adviceCar(b.vehicle)} number={b.order.number} rows={advice} /> : null}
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
      {k < 0 && advice.length ? <AdvicePage fam={fam} settings={b.settings} car={adviceCar(b.vehicle)} number={b.order.number} rows={advice} /> : null}
    </Document>
  ));
}

/** The page of one of this app's invoices (or credit notes). `paidAt` — paid in full then: the PAID stamp. */
export async function invoicePageView(invoiceId: string, paidAt?: string): Promise<InvoicePageView> {
  const inv = await db.invoices.get(invoiceId);
  if (!inv) throw new Error('not found');
  const b = (await loadOrderBundle(inv.orderId))!;
  const original = inv.originalInvoiceId ? await db.invoices.get(inv.originalInvoiceId) : undefined;
  return invoicePageOf({ invoice: inv, original, invoices: b.invoices, payments: b.payments, customer: b.customer, vehicle: b.vehicle, settings: b.settings }, paidAt);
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
      {b && advice.length ? <AdvicePage fam={fam} settings={b.settings} car={adviceCar(b.vehicle)} number={b.order.number} rows={advice} /> : null}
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

/** The report as its screen says it (v1.117): the net profit from the money paid down to the result of the period, then what is not in it. */
export async function renderReport(r: Report, from: string, to: string, lang: Lang, cats: ExpenseCategory[], kind: 'day' | 'week' | 'month' | 'custom' = 'custom'): Promise<Blob> {
  const settings = await getSettings();
  const t = tFor(lang);
  const row = (label: string, value: string, strong = false) => (
    <View style={[s.between, s.td]}>
      <Text style={strong ? s.bold : undefined}>{label}</Text>
      <Text style={strong ? s.bold : undefined}>{value}</Text>
    </View>
  );
  // (Never «−0.00».)
  const a = (f: number) => formatAed(f || 0, lang);
  return render((fam) => (
    <Document title="report">
      <Page size="A4" style={[s.page, { fontFamily: fam }]}>
        <Header settings={settings} title={t('report.title')} ar={AR_TITLE.report} sub={`${formatDate(from)} – ${formatDate(to)}`} />
        {/* Every sum with VAT, as on the screen (v0.22). */}
        {row([t('fin.profit.invoices'), r.jobs.filter((j) => j.received > 0).length].filter(Boolean).join(' · '), a(r.received))}
        {row(t('fin.profit.costs'), a(-r.jobCosts.total))}
        {(r.otherIncome !== 0 || r.oldInvoicesPaid !== 0) && row(t('fin.profit.fromInvoices'), a(r.invoicesProfit))}
        {r.oldInvoicesPaid !== 0 && row(`${t('fin.profit.old')} (${t('fin.profit.oldWhy')})`, a(r.oldInvoicesPaid))}
        {r.otherIncome !== 0 && row(t('fin.profit.other'), a(r.otherIncome))}
        {row(t('fin.profit.title'), a(r.net), true)}
        {row(t('fin.profit.general'), a(-r.general))}
        {row(t(`fin.profit.result.${kind}`), a(r.result), true)}
        {(r.otherCars.gross > 0 || r.prepaid.gross !== 0) && <Text style={s.h2}>{t('fin.profit.outside')}</Text>}
        {r.otherCars.gross > 0 && row(`${t('fin.profit.cars')} (${t('fin.profit.carsWhy')})`, a(r.otherCars.gross))}
        {r.prepaid.gross !== 0 && row(`${t('fin.profit.prepaid')} (${t('fin.profit.prepaidWhy')})`, a(r.prepaid.gross))}
        <Text style={s.h2}>{t('report.revenueSplit')}</Text>
        {row(t('item.kind.labor'), a(r.laborGross))}
        {row(t('item.kind.part'), a(r.partsGross))}
        {row(t('report.other'), a(r.otherGross))}
        {row(t('report.avgTicket'), a(r.averageTicketGross))}
        {row(t('report.received'), String(r.ordersReceived))}
        {row(t('report.delivered'), String(r.ordersDelivered))}
        <Text style={s.h2}>{t('report.paymentsTitle')}</Text>
        {row(t('payment.method.cash'), a(r.payments.cash))}
        {row(t('payment.method.card'), a(r.payments.card))}
        {row(t('payment.method.transfer'), a(r.payments.transfer))}
        {r.payments.cheque !== 0 && row(t('payment.method.cheque'), a(r.payments.cheque))}
        {r.payments.outside !== 0 && row(t('payment.method.outside'), a(r.payments.outside))}
        {row(t('report.cashDiff'), a(r.cashDiffFils))}
        {(r.generalByCategory.length > 0 || r.generalBack !== 0) && <Text style={s.h2}>{t('fin.profit.general')}</Text>}
        {r.generalByCategory.map((c) => {
          const cat = cats.find((x) => x.id === c.categoryId);
          return <View key={c.categoryId}>{row(cat ? (lang === 'ru' ? cat.nameRu : cat.nameEn) : c.categoryId, a(c.gross))}</View>;
        })}
        {r.generalBack !== 0 && row(t('report.back'), a(-r.generalBack))}
        <Text style={[s.muted, { marginTop: 8 }]}>{t('report.note')}</Text>
        <Footer settings={settings} lang={lang} />
      </Page>
    </Document>
  ));
}
