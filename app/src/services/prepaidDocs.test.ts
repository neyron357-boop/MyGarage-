import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { itemAmounts } from '../domain/items';
import { createCustomer, createVehicle } from './customers';
import { setDiscount } from './discount';
import { invoicePdf, quotationPdf, versionPdf } from './documents';
import { addItem, sendVersion } from './estimate';
import { addPayment, quickInvoice } from './money';
import { createOrder } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.58.4 (the owner 09/12: «предоплата не отображается в смете и возможно в инвойсе»): an advance paid before the invoice is on the
 * quote under its total («Advance paid», «Balance due»), and on the invoice («Paid», «Balance due») — as the payments are now.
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
  setDb(new GarageDB(`prepaid-${uid()}`));
  await ensureSeed();
});

async function job() {
  const c = await createCustomer({ name: 'Ali Test', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Toyota', model: 'Camry' });
  const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 100000 });
  return o;
}

describe('the advance on the documents (v1.58.4)', () => {
  it('is on the quote and on the invoice, with what is left', async () => {
    const o = await job();
    // 1 000.00 + VAT 50.00 = 1 050.00; 300.00 paid before the invoice.
    let quote = await pdfText((await quotationPdf(o.id)).blob);
    expect(quote).not.toContain('Advance paid');
    await addPayment(o.id, { kind: 'prepayment', method: 'cash', amountFils: 30000 });
    quote = await pdfText((await quotationPdf(o.id)).blob);
    expect(quote).toContain('Advance paid');
    expect(quote).toContain('-AED 300.00');
    expect(quote).toContain('Balance due');
    expect(quote).toContain('AED 750.00');
    // The quote that went — drawn again with the advance, not the copy kept when it went.
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    expect(await pdfText((await versionPdf(v.id)).blob)).toContain('AED 750.00');
    const o3 = await job();
    await addPayment(o3.id, { kind: 'prepayment', method: 'cash', amountFils: 30000 });
    const inv = await quickInvoice(o3.id);
    expect(inv.totalFils).toBe(105000);
    const invFile = (await invoicePdf(inv.id)).blob;
    const text = await pdfText(invFile);
    expect(text).toContain('Paid');
    expect(text).toContain('-AED 300.00');
    expect(text).toContain('Balance due');
    expect(text).toContain('AED 750.00');
    // Nothing paid — no rows.
    const o2 = await job();
    const inv2 = await quickInvoice(o2.id);
    expect(await pdfText((await invoicePdf(inv2.id)).blob)).not.toContain('Balance due');
  }, 60_000);

  it('a discount set by the total after it: 1 050.00 → 800.00 leaves 250.00 off, the total is 800.00', async () => {
    const o = await job();
    await setDiscount(o.id, { grossFils: 105000 - 80000 });
    const items = await db.items.where('orderId').equals(o.id).toArray();
    expect(items.reduce((a, i) => a + itemAmounts(i).gross, 0)).toBe(80000);
  });
});
