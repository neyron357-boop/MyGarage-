import { db } from '../db/db';
import { activeInvoice, invoiceBuyer, invoicePaidAt, paidNet, paidOnInvoice } from '../domain/invoice';
import { formatPlate } from '../domain/plates';
import { groupsOf } from '../domain/lineGroups';
import type { Media, MediaOwner, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { downloadBlob } from './backup';
import { quoteAgain } from './estimate';
import { addMedia, blobToDataUrl, mediaBlob } from './media';
import { paperPageBlob, type PaperKind } from './paperScan';
import type { ScanPage } from '../pdf/scans';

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

/**
 * A document's file name: what it is, then the car and its plate — "Quotation - Honda Accord - Dubai R 7720.pdf",
 * "INV-2026-00005 - Honda Accord - Dubai R 7720.pdf" — so a file sent or saved says whose it is.
 */
export function documentFileName(what: string, car?: Pick<Vehicle, 'make' | 'model' | 'plate'>): string {
  const name = car ? [[car.make, car.model].filter(Boolean).join(' '), formatPlate(car.plate, 'en')].filter(Boolean).join(' - ') : '';
  return `${[what, name].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.pdf`;
}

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

export async function versionPdf(versionId: string): Promise<PdfFile> {
  const v = await db.versions.get(versionId);
  if (!v) throw new AppError('err.notFound');
  const order = await db.orders.get(v.orderId);
  const filename = documentFileName(v.number > 1 ? `Quotation v${v.number}` : 'Quotation', await carOf(order?.id));
  // A quote sent before v1.51 held only its own lines: going again, it is the whole job as the customer has been told it now —
  // drawn each time, not kept (the one kept is what went then).
  const again = quoteAgain(v, await db.items.where('orderId').equals(v.orderId).toArray());
  if (again.whole && !v.whole) return { blob: await (await pdf()).renderVersion(versionId, again.whole), filename };
  // Paid before the invoice (v1.58.4): the quote shows the advance and what is left — drawn as it is now, not the one kept.
  const [payments, invoices] = await Promise.all([db.payments.where('orderId').equals(v.orderId).toArray(), db.invoices.where('orderId').equals(v.orderId).toArray()]);
  if (!activeInvoice(invoices) && paidNet(payments) > 0) return { blob: await (await pdf()).renderVersion(versionId), filename };
  return keep('version', versionId, filename, async () => (await pdf()).renderVersion(versionId));
}

/**
 * A quote's PDF kept for the customer's page of their car (v1.63, the owner: «клиент может скачать этот файл»): the one kept when it
 * went, else drawn now as it went and kept — the page gives the customer that very file. Its media id (none — not made).
 */
export async function keptVersionPdf(versionId: string): Promise<string | undefined> {
  const had = await stored(versionId);
  if (had) return had.id;
  const v = await db.versions.get(versionId);
  if (!v) return undefined;
  const filename = documentFileName(v.number > 1 ? `Quotation v${v.number}` : 'Quotation', await carOf(v.orderId));
  await keep('version', versionId, filename, async () => (await pdf()).renderVersion(versionId));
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
 * Quotation of the job's current lines (quick path). Not stored: it changes with the lines. v1.45 (#40): `group` — that group's lines
 * (the tab it was printed from), «Quotation 419-2».
 */
export async function quotationPdf(orderId: string, group?: string): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const groups = groupsOf(order);
  const k = group && groups.length > 1 ? groups.findIndex((g) => g.id === group) : -1;
  return { blob: await (await pdf()).renderQuotation(orderId, group), filename: documentFileName(k >= 0 ? `Quotation ${order.number}-${k + 1}` : 'Quotation', await carOf(orderId)) };
}

/** Every group of the job's lines (v1.45.1): one PDF, a page each («419-1», «419-2»). Not stored. */
export async function quotationGroupsPdf(orderId: string): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  return { blob: await (await pdf()).renderQuotationGroups(orderId), filename: documentFileName(`Quotation ${order.number}`, await carOf(orderId)) };
}

/** The quote's options (v0.90, #72): a page each; `ids` — only those (one option — «Quotation 434-2»). */
export async function quoteOptionsPdf(orderId: string, ids?: string[]): Promise<PdfFile> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const k = ids?.length === 1 ? (order.quoteOptions ?? []).findIndex((o) => o.id === ids[0]) : -1;
  return { blob: await (await pdf()).renderQuoteOptions(orderId, ids), filename: documentFileName(k >= 0 ? `Quotation ${order.number}-${k + 1}` : 'Quotation options', await carOf(orderId)) };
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
      const key = [invoiceId, paidAt, customer ? JSON.stringify([customer.name, customer.companyName, customer.phone, customer.trn, customer.address]) : ''].join('|');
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
  return keep('invoice', invoiceId, filename, make, (m) => !m.name || m.name.startsWith(`${inv.number} `) || m.name === `${inv.number}.pdf`);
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
 * Scans of photographed papers to print (v1.67, note №51): each photo's scan from its original (as this device shows it —
 * services/paperScan.ts), a page each. A photo with no scan here — left out.
 */
export async function scansPdf(photos: { id: string; kind?: PaperKind }[], title: string): Promise<PdfFile> {
  const pages: ScanPage[] = [];
  for (const p of photos) {
    const blob = await paperPageBlob(p.id, p.kind, 'full');
    if (!blob) continue;
    const bmp = await createImageBitmap(blob).catch(() => undefined);
    if (!bmp) continue;
    pages.push({ src: await blobToDataUrl(blob), w: bmp.width, h: bmp.height });
    bmp.close();
  }
  if (!pages.length) throw new AppError('err.notFound');
  return { blob: await (await import('../pdf/scans')).renderScans(pages, title), filename: documentFileName(title) };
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
  const url = URL.createObjectURL(file.blob);
  const w = window.open(url, '_blank');
  if (!w) {
    URL.revokeObjectURL(url);
    await downloadBlob(file.blob, file.filename);
  } else setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}
