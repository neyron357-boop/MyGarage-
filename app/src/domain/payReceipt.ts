import { activeInvoice, paidNet } from './invoice';
import type { Invoice, Payment } from './types';

/*
 * A job payment's receipt (v1.67, the owner's note №50: «добавить кнопку скачивания квитанции платежа (receipt)»): what it says
 * besides the payment itself — the sum in words, and where the job's invoice stood once this payment came.
 */

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const SCALES: [number, string][] = [
  [1_000_000_000, 'Billion'],
  [1_000_000, 'Million'],
  [1_000, 'Thousand'],
];

function underThousand(n: number): string {
  const words: string[] = [];
  if (n >= 100) {
    words.push(ONES[Math.floor(n / 100)], 'Hundred');
    n %= 100;
  }
  if (n >= 20) {
    words.push(TENS[Math.floor(n / 10)]);
    n %= 10;
  }
  if (n > 0) words.push(ONES[n]);
  return words.join(' ');
}

/** A whole number in English words: 1250 → "One Thousand Two Hundred Fifty". */
export function numberWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (!n) return 'Zero';
  const words: string[] = [];
  for (const [size, name] of SCALES) {
    if (n >= size) {
      words.push(underThousand(Math.floor(n / size)), name);
      n %= size;
    }
  }
  if (n) words.push(underThousand(n));
  return words.join(' ');
}

/** A sum in words, as receipts in the UAE write it: "One Thousand Two Hundred Fifty UAE Dirhams and Fifty Fils Only". */
export function aedWords(fils: number): string {
  const all = Math.round(Math.abs(fils));
  const dirhams = Math.floor(all / 100);
  const rest = all % 100;
  const main = `${numberWords(dirhams)} UAE ${dirhams === 1 ? 'Dirham' : 'Dirhams'}`;
  return `${main}${rest ? ` and ${numberWords(rest)} Fils` : ''} Only`;
}

/** The job's payments up to this one, as they came (by the day received, then typed, then id) — this one included. */
export function paymentsUpTo(payments: Payment[], p: Payment): Payment[] {
  const key = (x: Payment) => `${x.receivedAt}|${x.typedAt ?? x.receivedAt}|${x.id}`;
  const mine = key(p);
  return payments.filter((x) => x.orderId === p.orderId && key(x) <= mine);
}

export interface ReceiptFigures {
  /** The job's invoice in force (none — not invoiced yet). */
  invoiceNumber?: string;
  totalFils?: number;
  /** Paid on it by this payment, this one included (never more than the invoice). */
  paidFils?: number;
  /** Left to pay after this payment. */
  dueFils?: number;
}

/** Where the job's invoice stood once this payment came: its total, paid so far, left. Not invoiced — nothing. */
export function receiptFigures(p: Payment, payments: Payment[], invoices: Invoice[]): ReceiptFigures {
  const inv = activeInvoice(invoices);
  if (!inv) return {};
  const paid = paidNet(paymentsUpTo(payments, p));
  return { invoiceNumber: inv.number, totalFils: inv.totalFils, paidFils: Math.min(inv.totalFils, Math.max(0, paid)), dueFils: Math.max(0, inv.totalFils - paid) };
}
