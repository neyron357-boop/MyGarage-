import { describe, expect, it } from 'vitest';
import { aedWords, numberWords, paymentsUpTo, receiptFigures } from './payReceipt';
import type { Invoice, Payment } from './types';

describe('the sum in words (v1.67, note №50)', () => {
  it('numbers', () => {
    expect(numberWords(0)).toBe('Zero');
    expect(numberWords(7)).toBe('Seven');
    expect(numberWords(15)).toBe('Fifteen');
    expect(numberWords(40)).toBe('Forty');
    expect(numberWords(105)).toBe('One Hundred Five');
    expect(numberWords(1250)).toBe('One Thousand Two Hundred Fifty');
    expect(numberWords(20_000)).toBe('Twenty Thousand');
    expect(numberWords(1_000_001)).toBe('One Million One');
  });
  it('dirhams and fils', () => {
    expect(aedWords(10000)).toBe('One Hundred UAE Dirhams Only');
    expect(aedWords(100)).toBe('One UAE Dirham Only');
    expect(aedWords(125050)).toBe('One Thousand Two Hundred Fifty UAE Dirhams and Fifty Fils Only');
    expect(aedWords(5)).toBe('Zero UAE Dirhams and Five Fils Only');
  });
});

const pay = (id: string, amountFils: number, receivedAt: string, kind: Payment['kind'] = 'payment'): Payment => ({ id, orderId: 'o', customerId: 'c', kind, method: 'cash', amountFils, receiptNumber: `RC-${id}`, receivedAt });
const inv = (totalFils: number): Invoice => ({ id: 'i', orderId: 'o', type: 'tax_invoice', status: 'issued', number: 'INV-2026-536', issuedAt: '2026-12-01T08:00:00.000Z', totalFils }) as unknown as Invoice;

describe('where the invoice stood', () => {
  const list = [pay('a', 30000, '2026-12-01T09:00:00.000Z', 'prepayment'), pay('b', 50000, '2026-12-03T09:00:00.000Z'), pay('c', 25000, '2026-12-05T09:00:00.000Z')];
  it('payments up to this one, as they came', () => {
    expect(paymentsUpTo(list, list[1]).map((p) => p.id)).toEqual(['a', 'b']);
    expect(paymentsUpTo(list, list[0]).map((p) => p.id)).toEqual(['a']);
  });
  it('paid so far and left after each payment', () => {
    // 1 050.00 invoiced; 300 + 500 + 250 paid.
    expect(receiptFigures(list[1], list, [inv(105000)])).toEqual({ invoiceNumber: 'INV-2026-536', totalFils: 105000, paidFils: 80000, dueFils: 25000 });
    expect(receiptFigures(list[2], list, [inv(105000)])).toMatchObject({ paidFils: 105000, dueFils: 0 });
  });
  it('a refund takes off what was paid', () => {
    const withRefund = [...list, pay('d', 10000, '2026-12-06T09:00:00.000Z', 'refund')];
    expect(receiptFigures(withRefund[3], withRefund, [inv(105000)])).toMatchObject({ paidFils: 95000, dueFils: 10000 });
  });
  it('not invoiced — nothing about an invoice', () => {
    expect(receiptFigures(list[0], list, [])).toEqual({});
  });
});
