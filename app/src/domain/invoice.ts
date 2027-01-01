import { byPosition, itemAmounts, itemOff, itemTitle } from './items';
import type { sectionsOf } from './lineGroups';
import type { Customer, Invoice, InvoiceEdit, InvoiceLine, InvoiceType, Lang, Order, OrderItem, PartySnapshot, Payment, Stage } from './types';
import { tidyDetail } from './lineDetail';

/** The name a customer goes by on a document: a company's name, else the person's. */
export const buyerName = (c: Pick<Customer, 'type' | 'companyName' | 'name'>): string => (c.type === 'company' && c.companyName ? c.companyName : c.name);

/**
 * Whom an invoice is billed to, as shown and printed. An issued invoice never changes and keeps the buyer it
 * was issued to; what that left blank — a car taken in with no name or phone, the customer added on the job
 * after the invoice — comes from the job's customer now, and only when it is the same person (the name and
 * the phone the invoice has, if any, are theirs). The TRN is not filled in: a buyer's TRN makes a full tax
 * invoice — that is a credit note and a new invoice. Nothing to fill in: the invoice's own buyer, the same object.
 */
export function invoiceBuyer(buyer: PartySnapshot, now: Pick<Customer, 'type' | 'companyName' | 'name' | 'phone' | 'email' | 'address'> | undefined): PartySnapshot {
  if (!now) return buyer;
  const name = buyerName(now).trim();
  const had = buyer.name.trim();
  if (had && had.toLowerCase() !== name.toLowerCase()) return buyer;
  if (buyer.phone && buyer.phone !== now.phone) return buyer;
  const fill: Partial<PartySnapshot> = {};
  if (!had && name) fill.name = name;
  if (!buyer.phone && now.phone) fill.phone = now.phone;
  if (!buyer.email?.trim() && now.email?.trim()) fill.email = now.email.trim();
  if (!buyer.address?.trim() && now.address?.trim()) fill.address = now.address.trim();
  return Object.keys(fill).length ? { ...buyer, ...fill } : buyer;
}

/** A name that is a company's by itself («… LLC», «… TRADING»): a card made at the car's arrival is a person's until its type is changed. */
export const companyLike = (name: string): boolean => /\b(L\.?L\.?C|LLC|FZE|FZCO|FZ-LLC|DMCC|TRADING|CONTRACTING|GROUP|COMPANY|CO\.)\b/i.test(name);

/**
 * Whom the words sent with an invoice speak to (v1.135, the owner's note №160: «в тексте сообщения другое название компании»). A
 * company — the very name its PDF bears: the card can be renamed since, or hold a trade name beside the legal one, or still be a
 * person's by its type. A person — by the card.
 */
export function invoiceGreets(buyer: PartySnapshot, now: Pick<Customer, 'type' | 'name'>): string {
  const billed = buyer.name.trim();
  return billed && (now.type === 'company' || !!buyer.trn?.trim() || companyLike(billed)) ? billed : now.name;
}

/**
 * Lines for an invoice: every approved item (including zero-priced customer-supplied parts), in the job's order — but a discount of nothing
 * (v1.154.1: kept at nothing for a line taken off, `fitDiscount`). `sections` (v1.56, the job's parts — domain/lineGroups.ts `sectionsOf`): section by section, each line
 * with its section's name.
 */
export function invoiceLines(items: OrderItem[], lang: Lang, sections: ReturnType<typeof sectionsOf> = null): InvoiceLine[] {
  // (sorted here, not by lineGroups.ts `bySections`: that file reads flow.ts, which reads this one)
  const ranked = [...items].sort(byPosition);
  if (sections) ranked.sort((a, b) => sections.rank(a) - sections.rank(b));
  return ranked
    .filter((i) => i.approvalState === 'approved' && (i.kind !== 'discount' || itemAmounts(i).gross !== 0))
    .map((i) => {
      const a = itemAmounts(i);
      return {
        description: itemTitle(i, lang),
        kind: i.kind,
        qty: i.qty,
        unit: i.unit,
        unitPriceFils: i.customerSupplied ? 0 : i.kind === 'discount' ? -Math.abs(i.unitPriceFils) : i.unitPriceFils,
        net: a.net,
        vatRateBp: i.vatRateBp,
        vat: a.vat,
        gross: a.gross,
        customerSupplied: i.customerSupplied || undefined,
        // Its own discount (v0.82): the price × qty above is before it, `net` after.
        ...(itemOff(i) ? { discountFils: itemOff(i) } : {}),
        // v1.19.4: its description, as it was when the invoice was issued
        ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
        ...(sections?.name(i) ? { section: sections.name(i) } : {}),
      };
    });
}

export function invoiceTotals(lines: InvoiceLine[]): { subtotalFils: number; vatFils: number; totalFils: number } {
  let subtotalFils = 0;
  let vatFils = 0;
  for (const l of lines) {
    subtotalFils += l.net;
    vatFils += l.vat;
  }
  return { subtotalFils, vatFils, totalFils: subtotalFils + vatFils };
}

/** Company with a TRN gets a full Tax Invoice, everyone else a Simplified Tax Invoice. */
export function chooseInvoiceType(customer: Pick<Customer, 'type' | 'trn'>): Exclude<InvoiceType, 'credit_note'> {
  return customer.type === 'company' && customer.trn ? 'tax_invoice' : 'simplified_tax_invoice';
}

/** Money received from the customer minus refunds. */
export function paidNet(payments: Payment[]): number {
  let sum = 0;
  for (const p of payments) sum += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  return sum;
}

/**
 * When a job's invoice was paid in full (v0.38: the PAID stamp on it) — its payments cover it, or the customer paid the
 * garage's owner (closed «Оплата у главного»): the moment the last payment came (or the job was closed so). Never a
 * credit note, an invoice another replaced (its payments count for the new one), a job closed without payment.
 */
/**
 * What the job's payments cover of this invoice, as its PDF shows under the total («Paid», «Balance due» — v1.58.4, the owner:
 * «предоплата не отображается в смете и в инвойсе»): only the invoice in force (not a credit note, not one cancelled by it), no more
 * than its total. «Оплата у главного» — nothing here: the PAID stamp says it.
 */
export function paidOnInvoice(inv: Invoice, invoices: Invoice[], payments: Payment[]): number {
  if (inv.type === 'credit_note' || inv.status !== 'issued' || inv.totalFils <= 0) return 0;
  if (activeInvoice(invoices)?.id !== inv.id) return 0;
  return Math.min(inv.totalFils, Math.max(0, paidNet(payments)));
}

export function invoicePaidAt(inv: Invoice, invoices: Invoice[], payments: Payment[], order: Pick<Order, 'waived'>): string | undefined {
  if (inv.type === 'credit_note' || inv.status !== 'issued' || inv.totalFils <= 0) return undefined;
  if (activeInvoice(invoices)?.id !== inv.id) return undefined;
  if (order.waived?.via === 'owner') return order.waived.at;
  if (amountDue(0, invoices, payments) > 0) return undefined;
  return payments.filter((p) => p.kind !== 'refund').map((p) => p.receivedAt).sort().at(-1) ?? inv.issuedAt;
}

/**
 * An invoice cancelled by a credit note and the new one not issued yet (`amendInvoice`): the job's paper is not done —
 * it does not close, however much is paid (audit 25/11: a car gone on credit, its invoice changed and the debt paid,
 * closed with no invoice in force — the revenue was INV − CN = 0 and the new lines never billed).
 */
export function reissueDue(invoices: Invoice[]): boolean {
  return !activeInvoice(invoices) && (!!amendingInvoice(invoices) || invoices.some((i) => i.type === 'credit_note' && i.status === 'issued'));
}

/**
 * The job's invoice open for changes (v1.107, `editInvoice`): it stands as it was in the books and the reports till the changes are
 * saved into it, but the job reads as one with no invoice — its lines are changed as before «Готово».
 */
export function amendingInvoice(invoices: Invoice[]): Invoice | undefined {
  return invoices.find((i) => i.type !== 'credit_note' && i.status === 'issued' && !!i.amending);
}

/** Since when an invoice says what it says now: its last change in place (v1.107), else its issue. */
export const invoiceSince = (inv: Pick<Invoice, 'issuedAt' | 'edits'>): string => inv.edits?.at(-1)?.at ?? inv.issuedAt;

/** What an invoice says — what a change in place keeps in its `edits`. */
export function invoiceSays(i: Invoice): InvoiceEdit['was'] {
  const { number, type, issuedAt, seller, buyer, lines, subtotalFils, vatFils, totalFils } = i;
  return { number, type, issuedAt, seller, buyer, lines, subtotalFils, vatFils, totalFils };
}

/** The invoice that currently counts for an order (issued, not credited, not open for changes). */
export function activeInvoice(invoices: Invoice[]): Invoice | undefined {
  return invoices
    .filter((i) => i.type !== 'credit_note' && i.status === 'issued' && !i.amending)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
}

/**
 * An issued invoice can still be changed — in place (v1.107), or cancelled by a credit note, the lines changed, a new
 * invoice issued — while the job is open: the car in the garage, or gone on credit (v0.34, the user's call — a signed
 * debt does not freeze the lines: its paper stays as signed, what is owed follows the new invoice). Not once
 * the job is closed.
 */
export function canAmendInvoice(stage: Stage, invoices: Invoice[]): boolean {
  return !!activeInvoice(invoices) && !['booked', 'closed', 'cancelled'].includes(stage);
}

/** Amount still due: active invoice total (or approved total before invoicing) minus what was paid. */
export function amountDue(approvedGross: number, invoices: Invoice[], payments: Payment[]): number {
  const inv = activeInvoice(invoices);
  const base = inv ? inv.totalFils : approvedGross;
  return base - paidNet(payments);
}

export function formatDocNumber(prefix: string, year: number, value: number): string {
  return `${prefix}-${year}-${String(value).padStart(5, '0')}`;
}

/**
 * A job's invoice number (v0.42.3, the user: «job номер и инвойс номер одинаковые … формат простой: INV-2026-319»,
 * as in Eaglecart): the job's own number after the year it is issued in — the invoice in force always has it; one
 * a credit note cancelled becomes «INV-2026-319-1», «-2» (the garage's server renames it, server/src/numbers.mjs); a credit
 * note — «CN-2026-319», «-2».
 */
export function jobDocNumber(prefix: 'INV' | 'CN', year: number, jobNo: number, nth = 1): string {
  return `${prefix}-${year}-${jobNo}${nth > 1 ? `-${nth}` : ''}`;
}
