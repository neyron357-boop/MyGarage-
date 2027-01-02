import { formatDocDate } from './dates';
import { discountInTotals, discountPctLabel } from './discount';
import { invoiceBuyer, invoicePaidAt, invoiceSince, paidOnInvoice } from './invoice';
import { itemAmounts, itemTitle, lineName } from './items';
import { tidyDetail } from './lineDetail';
import { adviceLines } from './lineGroups';
import { formatAed } from './money';
import { formatPlate, hasPlate, normalizePlate } from './plates';
import type { Customer, Invoice, Media, Order, OrderItem, Payment, PayMethod, Settings, Vehicle } from './types';

/*
 * What a tax invoice's page says (v0.45; pure since v1.112): the records → the page's words and figures, drawn by pdf/invoicePage.tsx.
 * One file for two readers: the manager's app (pdf/documents.tsx reads its own database) and the garage's server, which hands the same
 * page to the owner's app (src/owner/feed.ts `invoicePaper`) — the owner opens the very invoice the customer was given.
 */

/** A line of a document's table. */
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

/** What the letterhead and the footer of the garage's papers are made of. */
export type Letterhead = Pick<Settings, 'name' | 'nameAr' | 'address' | 'addressAr' | 'phone' | 'logoDataUrl' | 'docFooter' | 'docFooterAr'>;

/** "AED 571.43", as the garage's documents write amounts. */
export const aed = (fils: number) => `${fils < 0 ? '-' : ''}AED ${formatAed(Math.abs(fils), 'en', false)}`;

export const METHOD_EN: Record<PayMethod, string> = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', cheque: 'Cheque', outside: 'Paid to the owner' };

/** A tax invoice is a registered seller's: without a TRN the paper is a plain invoice. */
export const invoiceTitle = (seller: { trn?: string }, credit = false): string => `${seller.trn?.trim() ? 'Tax ' : ''}${credit ? 'Credit Note' : 'Invoice'}`;

/** What stands before a document's number. */
export const NUMBER_LABEL = { invoice: { en: 'Invoice Number', ar: 'رقم الفاتورة' }, credit: { en: 'Credit Note Number', ar: 'رقم الإشعار' } };

/** "CC 78728", "5 / 87920" (a number code, as Abu Dhabi plates were written there). */
const plateText = (v: Pick<Vehicle, 'plate'>) => {
  const p = normalizePlate(v.plate);
  return [p.code, p.number].filter(Boolean).join(/^\d+$/.test(p.code) ? ' / ' : ' ');
};
/** A car as a document shows it: its make and model, its plate, its VIN. */
export const carShown = (v: Pick<Vehicle, 'make' | 'model' | 'plate' | 'vin'>) => ({ name: [v.make, v.model].filter(Boolean).join(' '), plate: plateText(v), ...(v.vin ? { vin: v.vin } : {}) });

/** A document's discount without VAT (its discount lines' net and the lines' own discounts — v0.82, negative); none — 0. */
export const netDiscount = (lines: { kind: string; net: number; discountFils?: number }[]) =>
  lines.filter((l) => l.kind === 'discount').reduce((a, l) => a + l.net, 0) - lines.filter((l) => l.kind !== 'discount').reduce((a, l) => a + (l.discountFils ?? 0), 0);
/** «Discount 10%» only when the job's discount alone is: lines with their own discount say the amount only. */
export const pctLabel = (lines: { kind: string; discountFils?: number }[], titles: string[]) => (lines.some((l) => l.kind !== 'discount' && l.discountFils) ? undefined : discountPctLabel(titles));

/** The one VAT rate of a document's lines (not its discounts) — "VAT 5%"; rates that differ — none ("VAT"). */
export function oneRate(lines: { kind: string; vatRateBp?: number }[]): number | undefined {
  const rates = new Set(lines.filter((l) => l.kind !== 'discount').map((l) => l.vatRateBp));
  return rates.size === 1 ? [...rates][0] : undefined;
}

/**
 * A tax invoice's page as it is drawn (v0.45: the garage's own invoices and those from before this app, in a customer's
 * report, go through the one page): the letterhead, the seller with the document's number and day, the buyer with the
 * car as the document has it, the lines, the totals, the codes.
 */
export interface InvoicePageView {
  head: Letterhead;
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

/** The records an invoice's page is made of. */
export interface InvoiceRecords {
  invoice: Invoice;
  /** Of a credit note: the invoice it cancels. */
  original?: Pick<Invoice, 'number'>;
  /** The job's. */
  invoices: Invoice[];
  payments: Payment[];
  customer: Customer;
  vehicle: Vehicle;
  settings: Settings;
}

/** The page of one of this app's invoices (or credit notes). `paidAt` — paid in full then: the PAID stamp. */
export function invoicePageOf({ invoice: inv, original, invoices, payments, customer, vehicle, settings }: InvoiceRecords, paidAt?: string): InvoicePageView {
  const credit = inv.type === 'credit_note';
  // The seller as it was when the invoice was issued; Arabic name/address from settings for older invoices.
  const seller = { ...inv.seller, nameAr: inv.seller.nameAr ?? settings.nameAr, addressAr: inv.seller.addressAr ?? settings.addressAr };
  const head: Letterhead = {
    name: seller.name,
    address: seller.address ?? '',
    phone: seller.phone ?? '',
    nameAr: seller.nameAr,
    addressAr: seller.addressAr,
    docFooter: settings.docFooter,
    docFooterAr: settings.docFooterAr,
    ...(settings.logoDataUrl ? { logoDataUrl: settings.logoDataUrl } : {}),
  };
  // The lines at their own prices; the job's discount once, in the totals (v1.62).
  const spread = discountInTotals(inv.lines);
  const rows: DocRow[] = spread.lines.map(({ line: l, discount, vat, gross }) => ({
    description: lineName(l.description, l.kind) + (l.customerSupplied ? ' (customer supplied part)' : ''),
    detail: l.detail,
    price: l.unitPriceFils,
    ...(l.section ? { section: l.section } : {}),
    discount,
    vat,
    qty: l.qty,
    total: gross,
  }));
  const discountLabel = pctLabel(inv.lines, inv.lines.filter((l) => l.kind === 'discount').map((l) => l.description));
  const qty = inv.lines.filter((l) => l.kind !== 'discount').reduce((a, l) => a + l.qty, 0);
  const methods = [...new Set(payments.filter((p) => p.kind !== 'refund').map((p) => METHOD_EN[p.method]))].join(', ');
  const qrText = [seller.name, ...(seller.trn?.trim() ? [`TRN ${seller.trn}`] : []), `${invoiceTitle(seller, credit)} ${inv.number}`, formatDocDate(inv.issuedAt), `Total ${aed(inv.totalFils)}`, `VAT ${aed(inv.vatFils)}`].join('\n');
  const paid = paidOnInvoice(inv, invoices, payments);
  return {
    head,
    seller,
    credit,
    numberLabel: credit ? NUMBER_LABEL.credit : NUMBER_LABEL.invoice,
    number: inv.number,
    ...(original ? { reference: `${original.number}${inv.reason ? ` — ${inv.reason}` : ''}` } : {}),
    dateText: formatDocDate(inv.issuedAt),
    // The buyer it was issued to; what that left blank — the job's customer now (added after the invoice).
    buyer: invoiceBuyer(inv.buyer, customer),
    car: carShown(vehicle),
    rows,
    qty,
    discount: netDiscount(inv.lines),
    discountLabel,
    vat: inv.vatFils,
    vatRateBp: oneRate(inv.lines),
    total: inv.totalFils,
    ...(paid ? { paidFils: paid } : {}),
    ...(paidAt ? { paidAt } : {}),
    ...(methods ? { paymentMethod: methods } : {}),
    ...(settings.bankDetails ? { bankDetails: settings.bankDetails } : {}),
    codes: { invoiceNo: inv.number, qrText },
  };
}

/* ---------- The job's recommendations: a page after it (v1.63) ---------- */

export interface AdviceRow {
  name: string;
  detail?: string;
  qty: number;
  /** With VAT; none — not priced. */
  gross?: number;
}

/** The recommendations of a job as the page prints them (none — no page). */
export function adviceRows(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): AdviceRow[] {
  return adviceLines(order, items).map((i) => ({
    name: itemTitle(i, 'en'),
    ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
    qty: i.qty || 1,
    ...(i.unitPriceFils > 0 ? { gross: itemAmounts(i).gross } : {}),
  }));
}
/** «Toyota Camry · Dubai A 11111» — the car over the recommendations. */
export const adviceCar = (v: Pick<Vehicle, 'make' | 'model' | 'plate'>) => [[v.make, v.model].filter(Boolean).join(' '), hasPlate(v.plate) ? formatPlate(v.plate, 'en') : ''].filter(Boolean).join(' · ');

/** A document's file name: what it is, then the car and its plate — "INV-2026-00005 - Honda Accord - Dubai R 7720.pdf". */
export function documentName(what: string, car?: Pick<Vehicle, 'make' | 'model' | 'plate'>): string {
  const name = car ? [[car.make, car.model].filter(Boolean).join(' '), hasPlate(car.plate) ? formatPlate(car.plate, 'en') : ''].filter(Boolean).join(' - ') : '';
  return `${[what, name].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.pdf`;
}

/**
 * The PDF kept when the invoice was issued is the paper the customer has (v1.112 — one rule for the manager's app and the owner's): nothing
 * is paid of it yet — else it is drawn with its payments —, and its buyer was written on it.
 */
export const givenAsIssued = (inv: Invoice, invoices: Invoice[], payments: Payment[], order: Pick<Order, 'waived'>, customer: Customer | undefined): boolean =>
  !invoicePaidAt(inv, invoices, payments, order) && invoiceBuyer(inv.buyer, customer) === inv.buyer && paidOnInvoice(inv, invoices, payments) <= 0;
/** A PDF kept of it that still says what it says: under its number of now, made since its last change in place (v1.107). */
export const keptPdfHolds = (inv: Invoice, m: Pick<Media, 'createdAt' | 'name'>): boolean => (!inv.edits?.length || m.createdAt >= invoiceSince(inv)) && (!m.name || m.name.startsWith(`${inv.number} `) || m.name === `${inv.number}.pdf`);
