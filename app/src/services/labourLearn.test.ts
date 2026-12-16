import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { Invoice } from '../domain/types';
import { addItem, ensureLabourLine } from './estimate';
import { learntRates } from './labourLearn';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.85: the labour prices the newest invoices say — every job here is made up. */

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'V', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Hilux', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

/** An invoice of front pads and the labour for them, as issued on that day. */
async function invoice(at: string, net: number, over: Partial<Invoice> = {}) {
  const o = await job();
  const line = (kind: 'part' | 'labor', description: string, n: number) => ({ kind, description, qty: 1, unit: 'pcs' as const, unitPriceFils: n, net: n, vatRateBp: 500, vat: n / 20, gross: n + n / 20 });
  await db.invoices.add({ id: uid(), number: `INV-${o.number}`, type: 'tax_invoice', orderId: o.id, issuedAt: at, seller: { name: 'G' }, buyer: { name: 'C' }, lines: [line('part', 'FRONT BRAKE PADS', 20_000), line('labor', 'LABOUR CHARGES: FRONT BRAKE PADS', net)], subtotalFils: 0, vatFils: 0, totalFils: 0, currency: 'AED', status: 'issued', ...over } as Invoice);
  return o;
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('the price list follows the garage’s newest invoices (v1.85)', () => {
  it('two running at another price — the next job gets it; one cancelled by a credit note does not count', async () => {
    // (after the list's own day, and lately)
    const day = (n: number) => new Date(Math.max(Date.now(), Date.parse('2026-12-18T08:00:00Z')) + n * 60_000).toISOString();
    await invoice(day(1), 15_000);
    expect(await learntRates()).toEqual({});
    await invoice(day(2), 15_000, { status: 'credited' });
    expect(await learntRates()).toEqual({});
    await invoice(day(3), 15_000);
    expect((await learntRates())['padsFront|suv']?.fils).toBe(15_000);
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    const c = await ensureLabourLine(o.id);
    expect((await db.items.get(c!.id))?.unitPriceFils).toBe(15_000);
  });
});
