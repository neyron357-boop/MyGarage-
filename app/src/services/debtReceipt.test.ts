import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { debtReceiptOf } from '../domain/payReceipt';
import { customerAccount } from './account';
import { addDebtPayment } from './debts';
import { debtReceiptPdf } from './documents';
import { addItem } from './estimate';
import { approveAll, leaveOnDebt } from './flow';
import { createDebt, quickInvoice } from './money';
import { changeStage, checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.91 (the owner's note №79: «добавить тут печать пдф квитанции, для подтверждения что я получил деньги»): a debt payment's receipt —
 * the invoices it paid, each with its total, what it got and what was left of it, what no debt took, the debt before and after.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ');
}

const signature = () => new Blob(['sig'], { type: 'image/png' });

/** A job of `customerId` (a new customer when none) with one line of `aed` (no VAT), invoiced. */
async function invoicedJob(aed: number, number: string, customerId?: string) {
  const o = await checkIn({
    plate: { emirate: 'DXB', code: 'K', number },
    make: 'Toyota',
    model: 'Hilux',
    customerId,
    name: customerId ? '' : 'Altaj Glass LLC',
    phone: customerId ? '' : '050 765 4321',
    docLanguage: 'en',
    complaint: '',
    arrivedNow: true,
  });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: aed * 100, vatRateBp: 0 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return o;
}

/** One customer, two cars gone with debts of 600 and 400 AED. */
async function twoDebts() {
  const a = await invoicedJob(600, '74997');
  await leaveOnDebt(a.id, { amountFils: 60_000, dueDate: '2026-12-01', signature: signature() });
  const b = await invoicedJob(400, '12345', a.customerId);
  await createDebt(b.id, 40_000, '2026-12-15', signature());
  await changeStage(b.id, 'closed');
  return { a, b, customerId: a.customerId };
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`debt-receipt-${uid()}`));
  await ensureSeed();
});

describe("a debt payment's receipt (v1.91, note №79)", () => {
  it('the invoices it paid, what each was left with, the debt before and after; what no debt took — on account', async () => {
    const { a, b, customerId } = await twoDebts();
    const first = await addDebtPayment({ customerId, amountFils: 75_000, method: 'cash' });
    let acc = (await customerAccount(customerId))!;
    const r1 = debtReceiptOf(acc.lines, acc.payments, first.income.id)!;
    expect(r1.rows.map((r) => ({ key: r.key, total: r.totalFils, paid: r.paidFils, left: r.leftFils }))).toEqual([
      { key: a.id, total: 60_000, paid: 60_000, left: 0 },
      { key: b.id, total: 40_000, paid: 15_000, left: 25_000 },
    ]);
    expect(r1.rows[0].number).toMatch(/^INV-/);
    expect(r1.rows[0].label).toContain('74997');
    expect({ before: r1.beforeFils, after: r1.afterFils, rest: r1.restFils }).toEqual({ before: 100_000, after: 25_000, rest: 0 });
    expect(r1.ref).toMatch(/^RC-/);

    // The second pays the rest and 150 more: that is on account, the debt is nothing — and the first one's receipt stays as it was.
    const second = await addDebtPayment({ customerId, amountFils: 40_000, method: 'card' });
    acc = (await customerAccount(customerId))!;
    const r2 = debtReceiptOf(acc.lines, acc.payments, second.income.id)!;
    expect(r2.rows.map((r) => ({ key: r.key, paid: r.paidFils, left: r.leftFils }))).toEqual([{ key: b.id, paid: 25_000, left: 0 }]);
    expect({ before: r2.beforeFils, after: r2.afterFils, rest: r2.restFils }).toEqual({ before: 25_000, after: 0, rest: 15_000 });
    expect(debtReceiptOf(acc.lines, acc.payments, first.income.id)).toMatchObject({ beforeFils: 100_000, afterFils: 25_000 });

    // The PDF says it: whom from, how much in figures and in words, each invoice, the debt left.
    const f1 = await debtReceiptPdf(first.income.id);
    expect(f1.filename).toMatch(/^RC-.*\.pdf$/);
    const t1 = await pdfText(f1.blob);
    for (const w of ['Receipt No.', 'Altaj Glass LLC', 'AED 750.00', 'Seven Hundred Fifty UAE Dirhams Only', 'Cash', 'INVOICES PAID', 'AED 150.00', 'AED 250.00', 'Balance before', 'AED 1,000.00', 'Balance due', 'RECEIVED BY'])
      expect(t1, w).toContain(w);
    expect(t1).not.toContain('On account');
    const t2 = await pdfText((await debtReceiptPdf(second.income.id)).blob);
    for (const w of ['AED 400.00', 'Card', 'On account', 'PAID']) expect(t2, w).toContain(w);
  }, 60_000);

  it('only a debt payment has one: another income — not found', async () => {
    const { customerId } = await twoDebts();
    const { income } = await addDebtPayment({ customerId, amountFils: 10_000, method: 'cash' });
    await expect(debtReceiptPdf('nope')).rejects.toMatchObject({ code: 'err.notFound' });
    await db.incomes.update(income.id, { category: 'other' });
    await expect(debtReceiptPdf(income.id)).rejects.toMatchObject({ code: 'err.notFound' });
  });
});
