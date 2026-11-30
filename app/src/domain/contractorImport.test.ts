import { describe, expect, it } from 'vitest';
import { cleanName, contractorInvoiceOf, planImport, plateOfText, priceOf, topicOf, vendorKey, type PlanCar, type PlanJob, type PlanInput } from './contractorImport';
import type { ReceiptRead } from './receipt';

// Made-up papers of a made-up tyre shop: never the garage's real ones.
const paper = (over: Partial<ReceiptRead> = {}): ReceiptRead => ({
  isReceipt: true,
  vendor: 'ACME TYRES LLC',
  vendorTrn: '100000000000099',
  invoiceNo: '5001',
  date: '2026-11-11',
  dateSure: true,
  carText: 'VEH: DUBAI Q 11111 KM: 120000',
  items: [
    { name: 'NOKIAN 195 R15C 8PR VAN', qty: 2, unitPrice: 300, total: 630 },
    { name: 'JOB-FIXING BALANCING FOC', qty: 2, total: 0 },
    { name: 'JOB-WHEEL ALIGNMENT-LTR', qty: 1, unitPrice: 57.14, total: 60 },
  ],
  subtotal: 657.14,
  vat: 32.86,
  total: 690,
  confidence: 0.95,
  ...over,
});

describe('a contractor’s page', () => {
  it('is taken when its sums prove it: the lines, free ones aside, the purchase with VAT', () => {
    const inv = contractorInvoiceOf(paper(), { file: 'a.pdf', page: 1 });
    expect(inv.ok).toBe(true);
    expect(inv.key).toBe('trn100000000000099#5001');
    expect(inv.plate).toMatchObject({ emirate: 'DXB', code: 'Q', number: '11111' });
    expect(inv.km).toBe(120000);
    expect(inv.lines.map((l) => [l.name, l.qty, l.netFils, l.grossFils, l.unitCostFils, l.kind, l.topic, l.free])).toEqual([
      ['TIRE NOKIAN 195 R15C 8PR VAN', 2, 60000, 63000, 31500, 'part', 'tyre', false],
      ['FIXING BALANCING FOC', 2, 0, 0, 0, 'labor', 'balancing', true],
      ['WHEEL ALIGNMENT LTR', 1, 5714, 6000, 6000, 'labor', 'alignment', false],
    ]);
    expect(inv.totalFils).toBe(69000);
  });
  it('is not taken when the sums do not add up, or without a number or a sure day', () => {
    expect(contractorInvoiceOf(paper({ subtotal: 700, total: 735 }), { file: 'a', page: 1 }).why).toBe('sums');
    expect(contractorInvoiceOf(paper({ invoiceNo: '' }), { file: 'a', page: 1 }).why).toBe('noNumber');
    expect(contractorInvoiceOf(paper({ dateSure: false }), { file: 'a', page: 1 }).why).toBe('noDate');
    expect(contractorInvoiceOf(paper({ isReceipt: false }), { file: 'a', page: 1 }).why).toBe('notInvoice');
  });
  it('takes a line’s total with VAT when its price is not printed', () => {
    const inv = contractorInvoiceOf(paper({ items: [{ name: 'BATTERY ACME 55AH', qty: 1, total: 262.5 }], subtotal: undefined, vat: undefined, total: 262.5 }), { file: 'a', page: 1 });
    expect(inv.ok).toBe(true);
    expect(inv.lines[0]).toMatchObject({ netFils: 25000, grossFils: 26250, unitCostFils: 26250, kind: 'part', topic: 'battery' });
  });
});

describe('plates and words', () => {
  it('reads the plate as printed, the km aside', () => {
    expect(plateOfText('VEH: DUBAI EE 12345 KM: 83311').plate).toMatchObject({ emirate: 'DXB', code: 'EE', number: '12345' });
    expect(plateOfText('AJMAN C 12345').plate).toMatchObject({ emirate: 'AJM', code: 'C', number: '12345' });
    expect(plateOfText('VEH: 18888').plate).toMatchObject({ code: '', number: '18888' });
    expect(plateOfText('VEH: 18888').plate?.emirate).toBeUndefined();
    expect(plateOfText('VEH: KM:').plate).toBeUndefined();
    expect(plateOfText('').plate).toBeUndefined();
  });
  it('knows what a line is', () => {
    expect(topicOf('JOB-TYRE REPAIR- PUNCTURE-EXTERNAL')).toBe('puncture');
    expect(topicOf('TIRE PUNCTURE REPAIRED')).toBe('puncture');
    expect(topicOf('TYRE CHANGE')).toBe('tyre');
    expect(topicOf('TIRES 2PCS')).toBe('tyre');
    expect(topicOf('225/70 R17 108T')).toBe('tyre');
    expect(topicOf('BATTERY ACME 57270 DIN72')).toBe('battery');
    expect(topicOf('ALIGHMENT')).toBe('alignment');
    expect(topicOf('ALINMENT')).toBe('alignment');
    expect(topicOf('REAR LEFT TIRE BOLTS AND NUTS')).toBe('bolts');
    expect(topicOf('ACS-RUBBER VALVE SENSER TYPE')).toBe('valve');
    expect(cleanName('JOB-PATCH- INSIDE PUNCTURE- TYRE REPAIR-CAR / VAN')).toBe('PATCH INSIDE PUNCTURE TYRE REPAIR CAR / VAN');
    expect(vendorKey('Acme Tyres L.L.C')).toBe('ACMETYRES');
  });
  it('prices the sale on the purchase with VAT', () => {
    expect(priceOf(33600, 500)).toEqual({ costFils: 33600, priceFils: 35280 });
    expect(priceOf(6000, 500)).toEqual({ costFils: 6000, priceFils: 6300 });
  });
});

const ME = 'c-co';
const car = (id: string, code: string, number: string, customerId = ME): PlanCar => ({ id, plate: { emirate: 'DXB', code, number }, make: 'Toyota', model: 'Hiace', customerId });
const job = (over: Partial<PlanJob> & Pick<PlanJob, 'id' | 'number' | 'vehicleId'>): PlanJob => ({
  customerId: ME,
  arrivedAt: '2026-11-11T08:00:00.000Z',
  createdAt: '2026-11-11T08:00:00.000Z',
  stage: 'delivered',
  items: [],
  invoiceDay: '2026-11-11',
  reissue: false,
  debt: true,
  ...over,
});
const base = (over: Partial<PlanInput>): PlanInput => ({
  customerId: ME,
  invoices: [],
  cars: [car('v1', 'Q', '11111')],
  jobs: [],
  names: new Map([['c-other', 'SOMEONE ELSE']]),
  markupBp: 500,
  vatRateBp: 500,
  imported: new Set(),
  today: '2026-11-30',
  ...over,
});
const inv = (over: Partial<ReceiptRead> = {}, page = 1) => contractorInvoiceOf(paper(over), { file: 'a.pdf', page });

describe('the plan', () => {
  it('a new job when the car has none within two days — the paid lines at the purchase with VAT and +5 %', () => {
    const p = planImport(base({ invoices: [inv()], jobs: [job({ id: 'j0', number: 400, vehicleId: 'v1', arrivedAt: '2026-11-05T08:00:00.000Z' })] }));
    expect(p.steps[0].kind).toBe('new');
    expect(p.steps[0].notes.map((n) => n.code)).toEqual(['free']);
    expect(p.jobs).toHaveLength(1);
    expect(p.jobs[0]).toMatchObject({ fresh: true, vehicleId: 'v1', day: '2026-11-11', km: 120000, invoice: 'issue', invoiceDay: '2026-11-11', debt: true });
    expect(p.jobs[0].adds.map((a) => [a.line.name, a.line.qty, a.costFils, a.priceFils])).toEqual([
      ['TIRE NOKIAN 195 R15C 8PR VAN', 2, 31500, 33075],
      ['WHEEL ALIGNMENT LTR', 1, 6000, 6300],
    ]);
  });
  it('the car’s job a day before: only what it does not have, its invoice issued again on its day', () => {
    const j = job({ id: 'j1', number: 401, vehicleId: 'v1', arrivedAt: '2026-11-10T08:00:00.000Z', invoiceDay: '2026-11-10', items: [{ id: 'i1', kind: 'labor', qty: 1, unitPriceFils: 8000, approvalState: 'approved', titleEn: 'ALIGNMENT' }] });
    const p = planImport(base({ invoices: [inv()], jobs: [j] }));
    expect(p.steps[0]).toMatchObject({ kind: 'add', jobId: 'j1', number: 401 });
    expect(p.steps[0].have.map((h) => h.title)).toEqual(['ALIGNMENT']);
    expect(p.jobs[0]).toMatchObject({ jobId: 'j1', invoice: 'again', invoiceDay: '2026-11-10', debt: false });
    expect(p.jobs[0].adds.map((a) => a.line.topic)).toEqual(['tyre']);
  });
  it('everything there: nothing to do; a tyre there in another number — to look at, not added', () => {
    const have = job({ id: 'j1', number: 401, vehicleId: 'v1', items: [{ id: 'i1', kind: 'part', qty: 1, unitPriceFils: 30000, approvalState: 'approved', titleEn: 'TIRES 2PCS' }, { id: 'i2', kind: 'labor', qty: 1, unitPriceFils: 8000, approvalState: 'approved', titleEn: 'WHEEL ALIGNMENT' }] });
    const p = planImport(base({ invoices: [inv()], jobs: [have] }));
    expect(p.steps[0].kind).toBe('have');
    expect(p.jobs).toHaveLength(0);
    const one = job({ ...have, items: [{ ...have.items[0], titleEn: 'TIRE ACME BRAND' }, have.items[1]] });
    const q = planImport(base({ invoices: [inv()], jobs: [one] }));
    expect(q.steps[0].kind).toBe('check');
    expect(q.steps[0].notes.find((n) => n.code === 'qty')?.number).toBe(401);
    // «TIRE × 1» at the price of both (the garage's way of writing two): there
    const both = job({ ...have, items: [{ ...have.items[0], titleEn: 'TIRE', unitPriceFils: 66000 }, have.items[1]] });
    expect(planImport(base({ invoices: [inv()], jobs: [both] })).steps[0].kind).toBe('have');
  });
  it('a line there at no price is priced (with the paper’s number)', () => {
    const open = job({ id: 'j1', number: 402, vehicleId: 'v1', stage: 'diagnostics', invoiceDay: undefined, debt: false, items: [{ id: 'i1', kind: 'part', qty: 1, unitPriceFils: 0, approvalState: 'draft', titleEn: 'TIRE REAR 2PCS' }] });
    const p = planImport(base({ invoices: [inv({ items: [{ name: 'NOKIAN 195 R15C 8PR VAN', qty: 2, unitPrice: 300, total: 630 }], subtotal: 600, total: 630 })], jobs: [open] }));
    expect(p.steps[0].kind).toBe('add');
    expect(p.jobs[0]).toMatchObject({ invoice: 'issue', invoiceDay: '2026-11-11', debt: true });
    expect(p.jobs[0].adds[0]).toMatchObject({ itemId: 'i1', costFils: 31500, priceFils: 33075 });
  });
  it('an open job with drafts of its own: the lines added, its invoice left to the manager', () => {
    const open = job({ id: 'j1', number: 403, vehicleId: 'v1', stage: 'in_progress', invoiceDay: undefined, debt: false, items: [{ id: 'i1', kind: 'part', qty: 1, unitPriceFils: 50000, approvalState: 'draft', titleEn: 'AC CONDENSER' }] });
    const p = planImport(base({ invoices: [inv()], jobs: [open] }));
    expect(p.steps[0].kind).toBe('add');
    expect(p.steps[0].notes.map((n) => n.code)).toContain('drafts');
    expect(p.jobs[0]).toMatchObject({ invoice: 'none', debt: false });
  });
  it('a job whose invoice was cancelled with no new one: issued again with its lines', () => {
    const j = job({ id: 'j1', number: 404, vehicleId: 'v1', invoiceDay: undefined, reissue: true, items: [{ id: 'i1', kind: 'part', qty: 2, unitPriceFils: 33000, approvalState: 'draft', titleEn: 'TIRE ACME 2PCS' }, { id: 'i2', kind: 'labor', qty: 1, unitPriceFils: 8000, approvalState: 'approved', titleEn: 'WHEEL ALIGNMENT' }] });
    const p = planImport(base({ invoices: [inv()], jobs: [j] }));
    expect(p.steps[0].kind).toBe('add');
    expect(p.jobs[0]).toMatchObject({ jobId: 'j1', invoice: 'issue', debt: false });
    expect(p.jobs[0].adds).toHaveLength(0);
  });
  it('another customer’s car is not billed to this one; a car not in the base, a page without a plate — told', () => {
    const p = planImport(
      base({
        cars: [car('v1', 'Q', '11111', 'c-other')],
        jobs: [job({ id: 'j9', number: 383, vehicleId: 'v1', customerId: 'c-other' })],
        invoices: [inv(), inv({ invoiceNo: '5002', carText: 'VEH: DUBAI Q 22222' }), inv({ invoiceNo: '5003', carText: 'VEH:' })],
      }),
    );
    expect(p.steps.map((s) => s.kind)).toEqual(['other', 'nocar', 'noplate']);
    expect(p.steps[0]).toMatchObject({ owner: 'SOMEONE ELSE', number: 383 });
    expect(p.jobs).toHaveLength(0);
  });
  it('a number alone is the customer’s car of that number', () => {
    const p = planImport(base({ cars: [car('v1', 'S', '18888'), car('v2', 'A', '18888', 'c-other')], invoices: [inv({ carText: 'VEH: 18888' })] }));
    expect(p.steps[0]).toMatchObject({ kind: 'new' });
    expect(p.steps[0].car?.id).toBe('v1');
  });
  it('two papers of a car two days apart are one new job; a paper put on before is not put on again', () => {
    const p = planImport(
      base({
        invoices: [inv(), inv({ invoiceNo: '5002', date: '2026-11-13', items: [{ name: 'BATTERY ACME 55AH', qty: 1, unitPrice: 250, total: 262.5 }], subtotal: 250, total: 262.5 })],
      }),
    );
    expect(p.steps.map((s) => s.kind)).toEqual(['new', 'add']);
    expect(p.jobs).toHaveLength(1);
    expect(p.jobs[0].adds.map((a) => a.line.topic)).toEqual(['tyre', 'alignment', 'battery']);
    const again = planImport(base({ invoices: [inv()], imported: new Set(['trn100000000000099#5001']) }));
    expect(again.steps[0].kind).toBe('done');
  });
  it('the same things on two jobs of these days, and a draft elsewhere with the paper’s sum — told', () => {
    const tyres = (id: string, number: number, day: string) => job({ id, number, vehicleId: 'v1', arrivedAt: `${day}T08:00:00.000Z`, items: [{ id: `${id}i`, kind: 'part', qty: 2, unitPriceFils: 33000, approvalState: 'approved', titleEn: 'TIRES' }, { id: `${id}a`, kind: 'labor', qty: 1, unitPriceFils: 6000, approvalState: 'approved', titleEn: 'ALIGNMENT' }] });
    const p = planImport(base({ invoices: [inv()], jobs: [tyres('j1', 444, '2026-11-10'), tyres('j2', 433, '2026-11-11')] }));
    expect(p.steps[0].notes.filter((n) => n.code === 'twin').map((n) => n.number)).toEqual([444]);
    const later = job({ id: 'j3', number: 457, vehicleId: 'v1', arrivedAt: '2026-11-24T08:00:00.000Z', items: [{ id: 'x', kind: 'labor', qty: 1, unitPriceFils: 79000, approvalState: 'draft', titleEn: 'TYRE CHANGE', costPriceFils: 69000 }] });
    const q = planImport(base({ invoices: [inv()], jobs: [later] }));
    expect(q.steps[0].kind).toBe('new');
    expect(q.steps[0].notes.filter((n) => n.code === 'twin').map((n) => n.number)).toEqual([457]);
  });
  it('the customer’s car of a plate one sign off with the same things these days — to look at, not a new job', () => {
    const typo = car('v9', 'Q', '11117');
    const j = job({ id: 'j9', number: 449, vehicleId: 'v9', items: [{ id: 't', kind: 'part', qty: 1, unitPriceFils: 68200, approvalState: 'approved', titleEn: 'TIRE' }] });
    const p = planImport(base({ cars: [car('v1', 'Q', '11111'), typo], jobs: [j], invoices: [inv()] }));
    expect(p.steps[0].kind).toBe('check');
    expect(p.steps[0].notes.find((n) => n.code === 'like')).toMatchObject({ number: 449, text: 'DXB Q 11117' });
    expect(p.jobs).toHaveLength(0);
  });
  it('a work line «TYRE CHANGE» × 1 for two tyres is not a wrong number', () => {
    const j = job({ id: 'j1', number: 433, vehicleId: 'v1', items: [{ id: 'w', kind: 'labor', qty: 1, unitPriceFils: 115000, approvalState: 'approved', titleEn: 'TYRE CHANGE' }, { id: 'a', kind: 'labor', qty: 1, unitPriceFils: 6000, approvalState: 'approved', titleEn: 'ALIGNMENT' }] });
    expect(planImport(base({ jobs: [j], invoices: [inv()] })).steps[0].kind).toBe('have');
  });
  it('a closed job missing a line — to look at (a paid job is not opened by an import)', () => {
    const j = job({ id: 'j1', number: 405, vehicleId: 'v1', stage: 'closed', items: [] });
    const p = planImport(base({ invoices: [inv()], jobs: [j] }));
    expect(p.steps[0].kind).toBe('check');
    expect(p.steps[0].notes.map((n) => n.code)).toContain('closed');
    expect(p.jobs).toHaveLength(0);
  });
});
