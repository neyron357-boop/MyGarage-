import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * v1.58.5 (the owner: «смета при многих позициях становится на 2 страницы, и вторая печатается парой строк на целый лист… сделать
 * адаптивные сметы и инвойсы»): a quotation or an invoice that can be one sheet is one sheet — with less air, the same design; one
 * that cannot breaks with its last lines on the next sheet together with the totals and the signatures, «2 / 2» at the foot.
 * Made-up data.
 */

const fontDir = decodeURIComponent(new URL('./fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('./fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('./fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('./fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('./fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

/** Each sheet's text (pdf.js, its Node build). */
async function sheets(blob: Blob): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const out: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) out.push((await (await doc.getPage(p)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).join(' '));
  await task.destroy();
  return out;
}

const PARTS: [string, string?][] = [
  ['FRONT BRAKE PADS', 'ORIGINAL · 6 MONTHS WARRANTY'],
  ['ENGINE OIL 5W-30 FULLY SYNTHETIC'],
  ['OIL FILTER'],
  ['AIR FILTER', 'AFTERMARKET'],
  ['GEAR FILTER, TRANSMISSION COOLER'],
  ['AC COMPRESSOR', 'USED · 3 MONTHS WARRANTY'],
  ['SPARK PLUGS'],
  ['WIPER BLADES'],
  ['RADIATOR COOLANT'],
  ['FRONT SHOCK ABSORBER', 'ORIGINAL'],
  ['REAR BRAKE DISCS'],
  ['WHEEL ALIGNMENT'],
  ['BATTERY 70AH', '12 MONTHS WARRANTY'],
  ['CABIN FILTER'],
];

let customerId = '';
let vehicleId = '';

beforeEach(async () => {
  const dbm = await import('../db/db');
  const { ensureSeed } = await import('../services/seed');
  const { getSettings, saveSettings, withGarageIdentity } = await import('../services/settings');
  const { createCustomer, createVehicle } = await import('../services/customers');
  dbm.db.close();
  dbm.setDb(new dbm.GarageDB(`sheet-${dbm.uid()}`));
  await ensureSeed();
  // The garage's whole letterhead (logo, Arabic) and a company with every detail: the fullest heads a sheet can have.
  const patch = withGarageIdentity({ ...(await getSettings()), name: 'MyGarage', trn: '' });
  if (patch) await saveSettings(patch);
  const c = await createCustomer({ name: 'TEST DRIVER', phone: '+971500000001', email: 'fleet@example.com', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'EXAMPLE FLEET LLC', trn: '100000000000003', address: 'Industrial Area 4, Sharjah' } as never);
  const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'CC', number: '11111' }, make: 'Toyota', model: 'Land Cruiser', vin: 'JTMHV05J604123456' });
  customerId = c.id;
  vehicleId = v.id;
});

/** A job of `n` lines (some with a description under the name). */
async function jobOf(n: number) {
  const { createOrder } = await import('../services/orders');
  const { addItem, updateItem } = await import('../services/estimate');
  const o = await createOrder({ customerId, vehicleId, complaint: '', arrivedNow: true });
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const [name, detail] = PARTS[i % PARTS.length];
    const it = await addItem(o.id, { kind: 'part', block: 'A', titleEn: `${name} ${i + 1}`, qty: 1, unitPriceFils: 5000 + i * 1000 });
    if (detail) await updateItem(it.id, { detail });
    ids.push(it.id);
  }
  return { orderId: o.id, ids };
}

describe('one sheet whenever it can be (v1.58.5)', () => {
  it('a quotation and its invoice of 12 lines are one sheet each, everything on it', async () => {
    const docs = await import('./documents');
    const { quickInvoice } = await import('../services/money');
    const { orderId } = await jobOf(12);
    const quote = await sheets(await docs.renderQuotation(orderId));
    expect(quote).toHaveLength(1);
    expect(quote[0]).toContain('WHEEL ALIGNMENT 12');
    expect(quote[0]).toContain('AUTHORIZED BY');
    expect(quote[0]).not.toContain('1 / 2');
    const inv = await quickInvoice(orderId);
    const invoice = await sheets(await docs.renderInvoice(inv.id));
    expect(invoice).toHaveLength(1);
    expect(invoice[0]).toContain('INVOICE#');
    expect(invoice[0]).toContain('Thank you for your business');
  }, 60_000);

  it('a job too long for one sheet: the last lines go on with the totals, the signatures and the footer', async () => {
    const docs = await import('./documents');
    const { orderId } = await jobOf(28);
    const quote = await sheets(await docs.renderQuotation(orderId));
    expect(quote).toHaveLength(2);
    const [one, two] = quote;
    expect(one).toContain('1 / 2');
    expect(one).not.toContain('Subtotal');
    expect(one).not.toContain('AUTHORIZED BY');
    // The columns' heading again, at least three lines, then the totals, the signatures and the footer.
    expect(two).toContain('Description');
    for (const n of [26, 27, 28]) expect(two).toContain(`${n}.`);
    expect(two).toContain('Subtotal');
    expect(two).toContain('AUTHORIZED BY');
    expect(two).toContain('Thank you for your business');
    expect(two).toMatch(/Quotation \d+ · 2 \/ 2/);
  }, 60_000);

  it('each option of a quote is fitted alone: a long one is one sheet beside a short one', async () => {
    const docs = await import('./documents');
    const { putQuoteOptions } = await import('../services/quoteOptions');
    const { orderId, ids } = await jobOf(14);
    await putQuoteOptions(orderId, [
      { id: 'a', name: 'Short', itemIds: ids.slice(0, 3), createdAt: '2026-12-09T08:00:00.000Z' },
      { id: 'b', name: 'Long', itemIds: ids, createdAt: '2026-12-09T08:00:00.000Z' },
    ]);
    const pages = await sheets(await docs.renderQuoteOptions(orderId));
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('Short');
    expect(pages[1]).toContain('Long');
    expect(pages[1]).toContain('CABIN FILTER 14');
    expect(pages[1]).toContain('AUTHORIZED BY');
  }, 60_000);
});
