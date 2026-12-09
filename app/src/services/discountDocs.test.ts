import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { discountInTotals } from '../domain/discount';
import { createCustomer, createVehicle } from './customers';
import { setDiscount } from './discount';
import { invoicePdf, quotationPdf } from './documents';
import { addItem } from './estimate';
import { quickInvoice } from './money';
import { createOrder } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.62 (the owner: «когда добавляю общую скидку, в инвойсе или в смете она распределяется по всем позициям — этого не нужно; все цены
 * позиций такими же, какими были до скидки, просто итог суммы уменьшается»): the quote and the invoice print each line at its own price
 * and total; the job's discount is only in the totals.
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

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`discdocs-${uid()}`));
  await ensureSeed();
});

async function job() {
  const c = await createCustomer({ name: 'Disc Test', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Toyota', model: 'Camry' });
  const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
  // 2 × 140 + VAT = 294.00; 300 + VAT = 315.00; together 609.00 — 109.00 off: 500.00 to pay.
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT WHEEL BEARING LEFT & RIGHT', qty: 2, unitPriceFils: 14000 });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 30000 });
  await setDiscount(o.id, { grossFils: 10900 });
  return o;
}

describe('v1.62: the job’s discount only in the totals', () => {
  it('discountInTotals: the lines as they are, the discount apart', () => {
    const line = (kind: 'part' | 'discount', net: number) => ({ kind, net, vat: Math.round(net * 0.05), gross: net + Math.round(net * 0.05), vatRateBp: 500 });
    const r = discountInTotals([line('part', 28_000), line('part', 30_000), line('discount', -10_381)]);
    expect(r.lines.map((l) => [l.gross, l.vat, l.discount])).toEqual([
      [29_400, 1_400, 0],
      [31_500, 1_500, 0],
    ]);
    expect(r.discount).toBe(-10_381 - 519);
    expect(r.vat).toBe(-519);
  });

  it('the quote and the invoice: each line at its own total, no Discount column; the discount in the totals; the total after it', async () => {
    const o = await job();
    const quote = await pdfText((await quotationPdf(o.id)).blob);
    // the lines' own totals — not lowered by a share of the discount
    expect(quote).toContain('294.00');
    expect(quote).toContain('315.00');
    expect(quote).toContain('500.00');
    // the Subtotal before the discount (without VAT): 580.00
    expect(quote).toContain('580.00');
    // no line has a discount of its own — no Discount column, only the totals' row
    expect(quote.match(/Discount/g)?.length).toBe(1);

    const inv = await quickInvoice(o.id);
    const text = await pdfText((await invoicePdf(inv.id)).blob);
    expect(text).toContain('294.00');
    expect(text).toContain('315.00');
    expect(text).toContain('500.00');
    expect(text.match(/Discount/g)?.length).toBe(1);
    // the invoice's own figures are the job's: 500.00 with VAT
    expect(inv.totalFils).toBe(50_000);
  }, 60_000);
});
