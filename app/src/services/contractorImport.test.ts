import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { contractorInvoiceOf } from '../domain/contractorImport';
import { addDays, dubaiDate, nowIso } from '../domain/dates';
import { activeInvoice } from '../domain/invoice';
import { itemCostPaid } from '../domain/items';
import { jobDay } from '../domain/jobDay';
import type { ReceiptRead } from '../domain/receipt';
import { applyContractorImport, planContractorImport } from './contractorImport';
import { createCustomer, createVehicle } from './customers';
import { addItem } from './estimate';
import { leaveOnDebt } from './flow';
import { quickInvoice } from './money';
import { bundleAmountDue, createOrder, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.18 — a contractor's invoices put on a company's jobs (the owner: «загрузил ПДФ инвойсы и такую же работу чтобы
 * проделал без тебя сама приложение»). Made-up papers of a made-up tyre shop, never the garage's real ones.
 */

const signature = () => new Blob(['sig'], { type: 'image/png' });
const day = (n: number) => dubaiDate(addDays(nowIso(), -n));
const paper = (no: string, date: string, plate: string, items: ReceiptRead['items'], subtotal: number): ReceiptRead => ({
  isReceipt: true,
  vendor: 'ACME TYRES LLC',
  vendorTrn: '100000000000099',
  invoiceNo: no,
  date,
  dateSure: true,
  carText: `VEH: DUBAI ${plate}`,
  items,
  subtotal,
  total: Math.round(subtotal * 105) / 100,
  confidence: 0.9,
});
const read = (r: ReceiptRead, page = 1) => contractorInvoiceOf(r, { file: 'acme.pdf', page });

let company: string;
let other: string;
beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  company = (await createCustomer({ name: 'FALCON CONTRACTING LLC', companyName: 'FALCON CONTRACTING LLC', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' })).id;
  other = (await createCustomer({ name: 'Someone Else', phone: '+971501112233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' })).id;
});

describe('v1.18: a contractor’s invoices put on a company’s jobs', () => {
  it('a new job on the paper’s day, an existing one gets what it lacks, another customer’s car is left — each invoiced and on debt', async () => {
    const a = await createVehicle(company, { plate: { emirate: 'DXB', code: 'Q', number: '11111' }, make: 'Nissan', model: 'Urvan' });
    const b = await createVehicle(company, { plate: { emirate: 'DXB', code: 'Q', number: '22222' }, make: 'Toyota', model: 'Hilux' });
    const c = await createVehicle(other, { plate: { emirate: 'DXB', code: 'Q', number: '33333' }, make: 'Toyota', model: 'XA' });
    // B came a day before the paper: its alignment invoiced and the car gone on debt.
    const jb = await createOrder({ customerId: company, vehicleId: b.id, complaint: '', arrivedNow: true, day: day(6) });
    await addItem(jb.id, { kind: 'labor', block: 'A', titleEn: 'ALIGNMENT', unitPriceFils: 8000 });
    await quickInvoice(jb.id, { day: day(6) });
    let bb = (await loadOrderBundle(jb.id))!;
    await leaveOnDebt(jb.id, { amountFils: bundleAmountDue(bb), dueDate: day(-7), signature: signature() });

    const papers = [
      read(paper('5001', day(10), 'Q 11111', [{ name: 'NOKIAN 195 R15C 8PR', qty: 2, unitPrice: 320, total: 640 }, { name: 'JOB-FIXING BALANCING FOC', qty: 2, total: 0 }], 640), 1),
      read(paper('5002', day(5), 'Q 22222', [{ name: 'NOKIAN 225/70 R17', qty: 1, unitPrice: 490, total: 490 }, { name: 'JOB-WHEEL ALIGNMENT-4X4', qty: 1, unitPrice: 57.14, total: 57.14 }], 547.14), 2),
      read(paper('5003', day(5), 'Q 33333', [{ name: 'JOB-WHEEL ALIGNMENT-SALOON', qty: 1, unitPrice: 47.62, total: 47.62 }], 47.62), 3),
    ];
    const plan = await planContractorImport(company, papers, 500);
    expect(plan.steps.map((s) => s.kind)).toEqual(['new', 'add', 'other']);
    expect(plan.jobs).toHaveLength(2);

    const done = await applyContractorImport(company, plan, { signature: signature() });
    expect(done.every((d) => !d.error)).toBe(true);

    // A: a new job on the paper's day — the tyres at the purchase with VAT and +5 %, invoiced on that day, on debt
    const ja = (await db.orders.where('vehicleId').equals(a.id).toArray())[0];
    const ab = (await loadOrderBundle(ja.id))!;
    expect(jobDay(ab.order)).toBe(day(10));
    expect(ab.order).toMatchObject({ backdated: true, stage: 'delivered', customerId: company });
    const tyres = ab.items.find((i) => i.kind === 'part')!;
    expect(tyres).toMatchObject({ titleEn: 'TIRE NOKIAN 195 R15C 8PR', qty: 2, costPriceFils: 33600, purchaseVatFils: 0, unitPriceFils: 35280, approvalState: 'approved', fromInvoice: { no: '5001' } });
    expect(itemCostPaid(tyres)).toBe(67200);
    expect(ab.items).toHaveLength(1);
    const ia = activeInvoice(ab.invoices)!;
    expect(dubaiDate(ia.issuedAt)).toBe(day(10));
    expect(ia.totalFils).toBe(74088);
    expect(ab.debts.filter((d) => d.status === 'open')).toHaveLength(1);
    expect(bundleAmountDue(ab)).toBe(74088);

    // B: the tyre added (the alignment was there), the invoice cancelled by a credit note and issued again on its day
    bb = (await loadOrderBundle(jb.id))!;
    expect(bb.items.map((i) => i.titleEn).sort()).toEqual(['ALIGNMENT', 'TIRE NOKIAN 225/70 R17']);
    expect(bb.invoices.filter((i) => i.type === 'credit_note')).toHaveLength(1);
    const ib = activeInvoice(bb.invoices)!;
    expect(dubaiDate(ib.issuedAt)).toBe(day(6));
    expect(ib.totalFils).toBe(65124); // (80.00 + 540.23) + 5 %
    expect(bb.order.stage).toBe('delivered');

    // C: another customer's car — nothing of it
    expect(await db.orders.where('vehicleId').equals(c.id).count()).toBe(0);

    // The same papers again: nothing twice
    const again = await planContractorImport(company, papers, 500);
    expect(again.steps.map((s) => s.kind)).toEqual(['done', 'done', 'other']);
    expect(again.jobs).toHaveLength(0);
  });
});
