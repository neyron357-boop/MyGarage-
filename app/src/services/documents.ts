import { isFirstQuote, unsaidIn } from '../domain/wholeQuote';
import { db } from '../db/db';
import { dubaiDate, formatDate, formatDocDate } from '../domain/dates';
import { activeInvoice, buyerName, invoiceBuyer, invoicePaidAt, invoiceSince, paidNet, paidOnInvoice } from '../domain/invoice';
import { debtReceiptOf } from '../domain/payReceipt';
import type { DebtReceiptView } from '../pdf/documents';
import { formatPlate } from '../domain/plates';
import { documentName, keptPdfHolds } from '../domain/invoicePage';
import { groupsOf } from '../domain/lineGroups';
import type { EstimateVersion, Invoice, Media, MediaOwner, Vehicle, WholeQuote } from '../domain/types';
import { AppError } from './errors';
import { downloadBlob } from './backup';
import { redrawnQuote } from './estimate';
import { garageNameOnPaper } from './firstStart';
import { addMedia, mediaBlob } from './media';
import { paperKindOf, paperPdfPages, scanChoice, type PaperKind } from './paperScan';
import { proofsOf } from './proofs';
import { scanPdf, type ScanPage } from '../domain/scanPdf';

export interface PdfFile {
  blob: Blob;
  filename: string;
}

async function stored(ownerId: string, ok?: (m: Media) => boolean): Promise<Media | undefined> {
  return db.media
    .where('ownerId')
    .equals(ownerId)
    .filter((m) => m.kind === 'pdf' && m.slot === 'document_pdf' && (!ok || ok(m)))
    .first();
}

const inFlight = new Map<string, Promise<PdfFile>>();

/** Generate once and keep: the stored PDF is what the customer received. */
async function keep(ownerType: MediaOwner, ownerId: string, filename: string, make: () => Promise<Blob>, ok?: (m: Media) => boolean): Promise<PdfFile> {
  const existing = await stored(ownerId, ok);
  if (existing) {
    const blob = await mediaBlob(existing.id);
    if (blob) return { blob, filename };
    // Kept on the garage's server and out of reach now (v0.40): drawn again for this time, not kept twice.
    return { blob: await make(), filename };
  }
  // Two taps (or a tap during the background generation after signing) must not store two PDFs.
  const running = inFlight.get(ownerId);
  if (running) return running;
  const job = (async () => {
    const blob = await make();
    const m = await addMedia({ ownerType, ownerId, slot: 'document_pdf', file: blob, kind: 'pdf', compress: false, locked: true, name: filename });
    if (ownerType === 'inspection') await db.inspections.update(ownerId, { pdfMediaId: m.id, pdfSha256: m.sha256 });
    return { blob, filename };
  })();
  inFlight.set(ownerId, job);
  try {
    return await job;
  } finally {
    inFlight.delete(ownerId);
  }
}

const pdf = () => import('../pdf/documents');
/** A quote is the garage's: with no name yet it is asked for, not drawn without a seller. */
const quotePdf = async () => (await garageNameOnPaper(), pdf());

/**
 * A document's file name: what it is, then the car and its plate — "Quotation - Honda Accord - Dubai R 7720.pdf",
 * "INV-2026-00005 - Honda Accord - Dubai R 7720.pdf" — so a file sent or saved says whose it is.
 */
export const documentFileName = documentName;

/** The car of a job (for the file name of its documents). */
async function carOf(orderId: string | undefined): Promise<Vehicle | undefined> {
  const order = orderId ? await db.orders.get(orderId) : undefined;
  return order ? db.vehicles.get(order.vehicleId) : undefined;
}

export async function inspectionPdf(inspectionId: string): Promise<PdfFile> {
  const insp = await db.inspections.get(inspectionId);
  if (!insp) throw new AppError('err.notFound');
  const filename = documentFileName(insp.kind === 'intake' ? 'Check-in' : 'Hand-over', await carOf(insp.orderId));
  if (!insp.locked) return { blob: await (await pdf()).renderInspection(inspectionId), filename };
  return keep('inspection', inspectionId, filename, async () => (await pdf()).renderInspection(inspectionId));
}

/** The job a version is of: its record, its lines, its journal. */
const jobOf = async (v: EstimateVersion) => {
  const [order, items, events] = await Promise.all([db.orders.get(v.orderId), db.items.where('orderId').equals(v.orderId).toArray(), db.events.where('orderId').equals(v.orderId).toArray()]);
  return { order, items, events };
};

/** A quote's PDF. `again` — the lines it goes again with (services/estimate.ts `quoteAgain`): the message and its paper name one sum. */
export async function versionPdf(versionId: string, again?: WholeQuote): Promise<PdfFile> {
  const v = await db.versions.get(versionId);
  if (!v) throw new AppError('err.notFound');
  const order = await db.orders.get(v.orderId);
  const filename = documentFileName(!isFirstQuote(v) ? `Quotation v${v.number}` : 'Quotation', await carOf(order?.id));
  // Drawn each time, not kept — the one kept is what went then: a quote going again as the job is told now; one from before v1.51, that held
  // only its own lines; the record of a yes of which something was taken back (v1.118).
  const job = again ? undefined : await jobOf(v);
  const redrawn = again ?? redrawnQuote(v, job!.items, job!.order && { order: job!.order, events: job!.events });
  if (redrawn) return { blob: await (await quotePdf()).renderVersion(versionId, redrawn), filename };
  // Paid before the invoice (v1.58.4): the quote shows the advance and what is left — drawn as it is now, not the one kept.
  const [payments, invoices] = await Promise.all([db.payments.where('orderId').equals(v.orderId).toArray(), db.invoices.where('orderId').equals(v.orderId).toArray()]);
  if (!activeInvoice(invoices) && paidNet(payments) > 0) return { blob: await (await quotePdf()).renderVersion(versionId), filename };
  return keep('version', versionId, filename, async () => (await quotePdf()).renderVersion(versionId));
}

/**
 * A quote's PDF kept for the customer's page of their car (v1.63, the owner: «клиент может скачать этот файл»): the one kept when it
 * went, else drawn now as it went and kept — the page gives the customer that very file. Its media id (none — not made).
 */
export async function keptVersionPdf(versionId: string): Promise<string | undefined> {
  const v = await db.versions.get(versionId);
  if (!v) return undefined;
  // (its lines are the page's words then; its paper would show what is in the draft again)
  const job = await jobOf(v);
  if (unsaidIn(v, job.order, job.items, job.events).size) return undefined;
  const filename = documentFileName(!isFirstQuote(v) ? `Quotation v${v.number}` : 'Quotation', await carOf(v.orderId));
  await keep('version', versionId, filename, async () => (await quotePdf()).renderVersion(versionId));
  return (await stored(versionId))?.id;
}

/**
 * The job card for the customer (v1.31, pdf/jobCard.tsx): the car from its sides with its damage points, each part and its
 * damage, their photos. Not stored: it changes with the points.
 */
export async function jobCardPdf(orderId: string): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const { renderJobCard } = await import('../pdf/jobCard');
  return { blob: await renderJobCard(orderId), filename: documentFileName('Job card', await carOf(orderId)) };
}

/**
 * The job's photos in one file (v1.135, note №161; pdf/gallery.tsx): all the gallery has now, videos apart. Not stored: it changes with
 * every shot.
 */
export function galleryPdf(orderId: string): Promise<PdfFile> {
  // (closed and asked again while it is being made: the same one, not the photos read twice)
  const made = galleries.get(orderId);
  if (made) return made;
  const file = (async () => {
    const [{ loadOrderBundle }, { loadGallery }, { renderGallery }] = await Promise.all([import('./orders'), import('./jobGallery'), import('../pdf/gallery')]);
    const b = await loadOrderBundle(orderId);
    if (!b) throw new AppError('err.notFound');
    // (in English, as the garage's papers are: the parts' names too)
    return { blob: await renderGallery(b, await loadGallery(b, 'en')), filename: documentFileName(`Photos ${b.order.number}`, b.vehicle) };
  })().finally(() => galleries.delete(orderId));
  galleries.set(orderId, file);
  return file;
}
const galleries = new Map<string, Promise<PdfFile>>();

/**
 * Quotation of the job's current lines (quick path). Not stored: it changes with the lines. v1.45 (#40): `group` — that group's lines
 * (the tab it was printed from), «Quotation 419-2».
 */
export async function quotationPdf(orderId: string, group?: string): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const groups = groupsOf(order);
  const k = group && groups.length > 1 ? groups.findIndex((g) => g.id === group) : -1;
  return { blob: await (await quotePdf()).renderQuotation(orderId, group), filename: documentFileName(k >= 0 ? `Quotation ${order.number}-${k + 1}` : 'Quotation', await carOf(orderId)) };
}

/** Every group of the job's lines (v1.45.1): one PDF, a page each («419-1», «419-2»). Not stored. */
export async function quotationGroupsPdf(orderId: string): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  return { blob: await (await quotePdf()).renderQuotationGroups(orderId), filename: documentFileName(`Quotation ${order.number}`, await carOf(orderId)) };
}

/** The quote's options (v0.90, #72): a page each; `ids` — only those (one option — «Quotation 434-2»). */
export async function quoteOptionsPdf(orderId: string, ids?: string[]): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const k = ids?.length === 1 ? (order.quoteOptions ?? []).findIndex((o) => o.id === ids[0]) : -1;
  return { blob: await (await quotePdf()).renderQuoteOptions(orderId, ids), filename: documentFileName(k >= 0 ? `Quotation ${order.number}-${k + 1}` : 'Quotation options', await carOf(orderId)) };
}

/** Paid invoices stamped this session (made when asked: a payment taken back takes the stamp off). */
const stampedNow = new Map<string, Promise<Blob>>();

export async function invoicePdf(invoiceId: string): Promise<PdfFile> {
  const inv = await db.invoices.get(invoiceId);
  if (!inv) throw new AppError('err.notFound');
  const order = await db.orders.get(inv.orderId);
  const filename = documentFileName(inv.number, order ? await db.vehicles.get(order.vehicleId) : undefined);
  const make = async () => (await pdf()).renderInvoice(invoiceId);
  // Issued with the buyer blank, it prints the job's customer as it is now (`invoiceBuyer`): made each time,
  // not kept — the PDF kept before the customer was added (with no name) is not the one given any more.
  const customer = order ? await db.customers.get(order.customerId) : undefined;
  // Paid in full (v0.38): printed, sent and opened with the PAID stamp — made from the invoice when asked (it is paid
  // after it is issued); the PDF kept at its issue stays as it was.
  if (order) {
    const [invoices, payments] = await Promise.all([db.invoices.where('orderId').equals(order.id).toArray(), db.payments.where('orderId').equals(order.id).toArray()]);
    const paidAt = invoicePaidAt(inv, invoices, payments, order);
    if (paidAt) {
      const key = [invoiceId, invoiceSince(inv), paidAt, customer ? JSON.stringify([customer.name, customer.companyName, customer.phone, customer.trn, customer.address]) : ''].join('|');
      if (!stampedNow.has(key)) stampedNow.set(key, (async () => (await pdf()).renderInvoice(invoiceId, paidAt))().catch((e) => (stampedNow.delete(key), Promise.reject(e))));
      return { blob: await stampedNow.get(key)!, filename };
    }
  }
  if (invoiceBuyer(inv.buyer, customer) !== inv.buyer) return { blob: await make(), filename };
  // Part paid (v1.58.4): «Paid» and «Balance due» under the total — drawn as the payments are now, not the PDF kept at its issue.
  if (order) {
    const [invoices, payments] = await Promise.all([db.invoices.where('orderId').equals(order.id).toArray(), db.payments.where('orderId').equals(order.id).toArray()]);
    if (paidOnInvoice(inv, invoices, payments) > 0) return { blob: await make(), filename };
  }
  // Kept under its number: an invoice numbered again (v0.42.3 — as its job, as in Eaglecart) is drawn and kept anew.
  // Changed in place (v1.107) — drawn anew too: only a PDF kept since its last change is it.
  return keep('invoice', invoiceId, filename, make, (m) => keptPdfHolds(inv, m));
}

/**
 * A job payment's receipt (v1.67, the owner's note №50: «добавить кнопку скачивания квитанции платежа»): drawn each time, as the
 * payment is now — its sum, day and way can be changed (v0.23), so no copy is kept.
 */
export async function receiptPdf(paymentId: string): Promise<PdfFile> {
  const p = await db.payments.get(paymentId);
  if (!p) throw new AppError('err.notFound');
  return { blob: await (await pdf()).renderReceipt(paymentId), filename: documentFileName(p.receiptNumber || 'Receipt', await carOf(p.orderId)) };
}

/**
 * A debt payment's receipt (v1.91, the owner's note №79: «добавить тут печать пдф квитанции, для подтверждения что я получил
 * деньги»): drawn each time, as the payment and the customer's account are now — a payment can be changed or moved (v0.23), so
 * no copy is kept. The invoices it paid come from the account (`debtReceiptOf`); a job it paid that the account no longer lists (opened
 * again) — by its number and car, what it got.
 */
export async function debtReceiptPdf(incomeId: string): Promise<PdfFile> {
  const income = await db.incomes.get(incomeId);
  if (!income || income.category !== 'debt' || income.voidedAt) throw new AppError('err.notFound');
  const [{ customerAccount }, { debtPaymentParts }, { getSettings }] = await Promise.all([import('./account'), import('./debts'), import('./settings')]);
  const customer = income.customerId ? await db.customers.get(income.customerId) : undefined;
  const acc = customer ? await customerAccount(customer.id) : undefined;
  const got = acc ? debtReceiptOf(acc.lines, acc.payments, incomeId) : undefined;
  const rows: DebtReceiptView['rows'] = [...(got?.rows ?? [])];
  const listed = new Set(got?.rows.map((r) => r.key));
  let rest = got ? got.restFils : income.amountFils;
  for (const p of await debtPaymentParts(incomeId)) {
    if (listed.has(p.orderId)) continue;
    const o = await db.orders.get(p.orderId);
    const v = o ? await db.vehicles.get(o.vehicleId) : undefined;
    rows.push({ number: o ? `Job #${o.number}` : undefined, label: v ? [[v.make, v.model].filter(Boolean).join(' '), formatPlate(v.plate, 'en')].filter(Boolean).join(' · ') : undefined, paidFils: p.amountFils });
    if (!got) rest -= p.amountFils;
  }
  // Not on an account (its customer gone): the invoices from before the app it paid, by their own record.
  for (const h of got ? [] : (income.historyParts ?? [])) {
    const inv = await db.historyInvoices.get(h.invoiceId);
    rows.push({ number: inv?.number, label: inv ? [inv.vehicleText, inv.plate].filter(Boolean).join(' · ') : undefined, date: inv?.date, paidFils: h.amountFils });
    rest -= h.amountFils;
  }
  const number = got?.ref ?? (await db.payments.where('incomeId').equals(incomeId).first())?.receiptNumber;
  const view: DebtReceiptView = {
    settings: await getSettings(),
    ...(number ? { number } : {}),
    dateText: dubaiDate(income.createdAt) === income.date ? formatDocDate(income.createdAt) : formatDate(income.date),
    day: formatDate(income.date),
    party: { name: customer ? buyerName(customer) : '', ...(customer?.phone ? { phone: customer.phone } : {}), ...(customer?.trn ? { trn: customer.trn } : {}) },
    amountFils: income.amountFils,
    method: income.method,
    rows,
    restFils: Math.max(0, rest),
    ...(got ? { beforeFils: got.beforeFils, afterFils: got.afterFils } : {}),
  };
  return { blob: await (await pdf()).renderDebtReceipt(view), filename: documentFileName(number || `Receipt ${income.date}`) };
}

/**
 * Scans of photographed papers to print (v1.67, note №51): each photo's scan from its original (as this device shows it —
 * services/paperScan.ts), a page each. A photo with no scan here — left out.
 */
export async function scansPdf(photos: { id: string; kind?: PaperKind }[], title: string): Promise<PdfFile> {
  // v1.67.1: each scan's kept PDF page as it is (its JPEG — not compressed again), on A4 as kept (domain/scanPdf.ts).
  const pages: ScanPage[] = [];
  for (const p of photos) pages.push(...(await paperPdfPages(p.id, p.kind).catch(() => [])));
  if (!pages.length) throw new AppError('err.notFound');
  return { blob: new Blob([scanPdf(pages, title) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), filename: documentFileName(title) };
}

/** An invoice's PAID day, when it is paid in full now (v0.38) — what its PDF is stamped with. */
async function paidDayOf(inv: Invoice): Promise<string | undefined> {
  const order = await db.orders.get(inv.orderId);
  if (!order) return undefined;
  const [invoices, payments] = await Promise.all([db.invoices.where('orderId').equals(order.id).toArray(), db.payments.where('orderId').equals(order.id).toArray()]);
  return invoicePaidAt(inv, invoices, payments, order);
}

const bytesBase64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A file of papers and an invoice — and which of the photos went into it as scans. */
export type PapersFile = PdfFile & { scans: string[] };

/**
 * Papers' scans and a job's invoice as one PDF (v1.68, the owner: «скан и инвойс работы были в одном файле, но инвойс работы на
 * последней странице»): the scans first, each page as kept (services/paperScan.ts — not compressed again), the invoice its last
 * page(s), stamped PAID when it is paid. Only scans — their PDF; only the invoice — its PDF; neither — nothing. `scans` — the
 * photos that went in (a photo that is no paper, or «Фото» picked for it, goes as a photo).
 */
export async function papersWithInvoicePdf(photos: { id: string; kind?: PaperKind }[], invoiceId: string | undefined, what: string, car?: Vehicle): Promise<PapersFile | undefined> {
  const pages: ScanPage[] = [];
  const scans: string[] = [];
  for (const p of photos) {
    const got = await paperPdfPages(p.id, p.kind).catch(() => []);
    if (!got.length) continue;
    pages.push(...got);
    scans.push(p.id);
  }
  const inv = invoiceId ? await db.invoices.get(invoiceId) : undefined;
  const filename = documentFileName(inv && pages.length ? `${what} - ${inv.number}` : what, car);
  if (!inv) return pages.length ? { blob: new Blob([scanPdf(pages, what) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), filename, scans } : undefined;
  if (!pages.length) return { ...(await invoicePdf(inv.id)), scans };
  const src = pages.map((p) => ({ src: `data:image/jpeg;base64,${bytesBase64(p.jpeg)}`, w: p.w, h: p.h }));
  return { blob: await (await pdf()).renderScansAndInvoice(src, inv.id, `${what} - ${inv.number}`, await paidDayOf(inv)), filename, scans };
}

/**
 * An expense as one file (v1.68): its papers' scans (a split's parts carry copies of one paper — the first part's), then the
 * invoice of the job it is on. What goes to the boss with it, and what its «Поделиться» gives.
 */
export async function expenseFilePdf(expenseId: string): Promise<PapersFile | undefined> {
  const e = await db.expenses.get(expenseId);
  if (!e) return undefined;
  const parts = e.splitId ? await db.expenses.filter((x) => x.splitId === e.splitId && !x.voidedAt).toArray() : [e];
  let papers: Media[] = [];
  for (const x of [e, ...parts.filter((y) => y.id !== e.id)]) {
    papers = (await proofsOf(x.id)).filter((m) => paperKindOf(m) || scanChoice(m.id) === 'scan');
    if (papers.length) break;
  }
  const order = e.orderId ? await db.orders.get(e.orderId) : undefined;
  const inv = order ? activeInvoice(await db.invoices.where('orderId').equals(order.id).toArray()) : undefined;
  const car = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const what = ['Expense', e.date, e.vendor?.trim()].filter(Boolean).join(' ');
  return papersWithInvoicePdf(papers.map((m) => ({ id: m.id, kind: paperKindOf(m) })), inv?.id, what, car);
}

export async function debtPdf(debtId: string): Promise<PdfFile> {
  const debt = await db.debts.get(debtId);
  return keep('debt', debtId, documentFileName('Debt', await carOf(debt?.orderId)), async () => (await pdf()).renderDebt(debtId));
}

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
const isIosDevice = () => /iPad|iPhone|iPod/.test(ua()) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/i.test(ua());

type PdfShow = (file: PdfFile | Promise<PdfFile | undefined>, title?: string) => void;
let viewer: PdfShow | undefined;

/**
 * The app's own PDF viewer (v0.90, the owner: «удобный просмотр PDF файлов внутри приложения» — ui/PdfViewer.tsx): set
 * by the app when it starts; every «open the PDF» shows the file there. Without it (tests) — the device's own way below.
 */
export function setPdfViewer(show: PdfShow | undefined): void {
  viewer = show;
}

/** The PDF in the app's own viewer — a file still being made or fetched is shown the moment it is here. */
export function viewPdf(file: PdfFile | Promise<PdfFile | undefined>, title?: string): boolean {
  if (!viewer) return false;
  viewer(file, title);
  return true;
}

/**
 * Open a PDF: in the app's own viewer (v0.90); where there is none, the way each device handles it best:
 * - iPhone/iPad: the system share sheet with the file (preview, Print, Save to Files, WhatsApp) —
 *   a new tab with a blob link opens blank in an installed app;
 * - Android: download, then the notification opens it in the PDF viewer;
 * - PC: a new tab with the browser's PDF viewer (download if pop-ups are blocked or in the preview).
 */
export async function openPdf(file: PdfFile): Promise<void> {
  if (viewPdf(file)) return;
  const pdfFile = typeof File !== 'undefined' ? new File([file.blob], file.filename, { type: 'application/pdf' }) : undefined;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (isIosDevice() && pdfFile && nav.canShare?.({ files: [pdfFile] })) {
    try {
      await navigator.share({ files: [pdfFile], title: file.filename });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // share not allowed (e.g. the tap was too long ago) — fall back to a download below
    }
  }
  if (isIosDevice() || isAndroid()) return downloadBlob(file.blob, file.filename);
  // (v1.143.5: a file that says it is a PDF, never the type it came with — a page would run as the app itself)
  const url = URL.createObjectURL(pdfFile ?? new Blob([file.blob], { type: 'application/pdf' }));
  const w = window.open(url, '_blank');
  if (!w) {
    URL.revokeObjectURL(url);
    await downloadBlob(file.blob, file.filename);
  } else setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

/** «Parts confirmation report» (v1.133, pdf/partsReport.tsx): what the garage's server has on record of these parts, nothing else. Not stored. */
export async function partsReportPdf(orderId: string, parts: string[]): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const { renderPartsReport } = await import('../pdf/partsReportJob');
  return { blob: await renderPartsReport(orderId, parts), filename: documentFileName(`Parts confirmation ${order.number}`, await carOf(orderId)) };
}
