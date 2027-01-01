import { describe, expect, it } from 'vitest';
import { invoiceDocs, matchInvoices } from './invoiceSearch';
import type { Expense, PaperItem, SupplierPaper } from './types';

/* v1.77: the invoice a part was bought on, found by its line — every invoice here is made up. */

const line = (name: string, more: Partial<PaperItem> = {}): PaperItem => ({ name, qty: 1, kind: 'aftermarket', ...more });

const paper = (id: string, more: Partial<SupplierPaper>): SupplierPaper => ({
  id,
  hash: id,
  mediaId: `m-${id}`,
  state: 'done',
  createdAt: '2026-11-01T08:00:00.000Z',
  updatedAt: '2026-11-01T08:00:00.000Z',
  ...more,
});

const expense = (id: string, more: Partial<Expense>): Expense => ({
  id,
  date: '2026-11-20',
  categoryId: 'parts',
  amountFils: 10_000,
  vatFils: 476,
  method: 'cash',
  createdAt: '2026-11-20T09:00:00.000Z',
  ...more,
});

const PAPERS = [
  paper('p1', { supplierId: 's1', date: '2026-10-05', invoiceNo: 'INV-98352', lines: [line('CAMRY ENGINE GASKET G', { part: 'ENGINE GASKET', make: 'Toyota', model: 'Camry', unitFils: 4_500, partNumber: '11213-0H020' }), line('OIL FILTER', { qty: 2, unitFils: 1_500 })] }),
  paper('p2', { supplierId: 's2', date: '2026-11-12', lines: [line('HEAD GASKET', { make: 'Nissan', model: 'Patrol', unitFils: 12_000 })], expenseId: 'e9' }),
  // being read, a twin, one not read — not searched
  paper('p3', { state: 'reading', lines: [line('ENGINE GASKET')] }),
  paper('p4', { state: 'twin', twinOf: 'p1', lines: [line('ENGINE GASKET')] }),
];

const EXPENSES = [
  // a receipt photographed as an expense: its positions (prices kept since v1.77)
  expense('e1', { receiptMediaId: 'r1', vendor: 'AL NOOR AUTO SPARE PARTS', note: '#77120', vehicleId: 'v1', lines: [{ name: 'ENGINE GASKET SET', qty: 1, unitFils: 6_000 }, { name: 'RADIATOR HOSE', qty: 1 }] }),
  // recorded before v0.77: the positions in its note
  expense('e2', { date: '2026-09-02', receiptMediaId: 'r2', vendor: 'GULF PARTS', note: '#4410 · BRAKE PADS FRONT ×2 · DISC ROTOR' }),
  // the expense the paper p2 already is
  expense('e9', { receiptMediaId: 'r9', lines: [{ name: 'HEAD GASKET', qty: 1 }] }),
  // no photo, cancelled
  expense('e3', { lines: [{ name: 'ENGINE GASKET', qty: 1 }] }),
  expense('e4', { receiptMediaId: 'r4', voidedAt: '2026-11-21T00:00:00.000Z', lines: [{ name: 'ENGINE GASKET', qty: 1 }] }),
  // paid in parts — one receipt, two expenses
  expense('e5', { splitId: 'e5', receiptMediaId: 'r5', lines: [{ name: 'GEAR OIL', qty: 4 }] }),
  expense('e6', { splitId: 'e5', receiptMediaId: 'r6', lines: [{ name: 'GEAR OIL', qty: 4 }] }),
];

const docs = invoiceDocs({ papers: PAPERS, expenses: EXPENSES, suppliers: new Map([['s1', 'EMIRATES AUTO PARTS'], ['s2', 'PATROL SPARES']]), cars: new Map([['v1', 'Toyota Hiace']]) });

describe('the invoices with their photo and lines (v1.77)', () => {
  it('the papers read and the expenses with a receipt, the newest first — not a twin, one being read, the paper twice, the cancelled', () => {
    expect(docs.map((d) => d.key)).toEqual(['expense:e1', 'expense:e5', 'paper:p2', 'paper:p1', 'expense:e2']);
  });

  it('a paper with no day of its own: the garage’s day it came, not the UTC one (after midnight)', () => {
    const [d] = invoiceDocs({ papers: [paper('n1', { createdAt: '2026-11-01T21:30:00.000Z', lines: [line('OIL FILTER')] })], expenses: [], suppliers: new Map(), cars: new Map() });
    expect(d.date).toBe('2026-11-02');
  });

  it('a paper: its seller from the base, its photo, its prices; an expense: its receipt, its number from the note, old positions from the note', () => {
    const p1 = docs.find((d) => d.key === 'paper:p1')!;
    expect(p1).toMatchObject({ mediaId: 'm-p1', seller: 'EMIRATES AUTO PARTS', date: '2026-10-05', invoiceNo: 'INV-98352' });
    expect(p1.lines.map((l) => [l.name, l.unitFils])).toEqual([
      ['CAMRY ENGINE GASKET G', 4_500],
      ['OIL FILTER', 1_500],
    ]);
    const e1 = docs.find((d) => d.key === 'expense:e1')!;
    expect(e1).toMatchObject({ mediaId: 'r1', seller: 'AL NOOR AUTO SPARE PARTS', invoiceNo: '77120', totalFils: 10_000 });
    expect(e1.lines[0]).toMatchObject({ name: 'ENGINE GASKET SET', unitFils: 6_000 });
    expect(docs.find((d) => d.key === 'expense:e2')!.lines.map((l) => [l.name, l.qty])).toEqual([
      ['BRAKE PADS FRONT', 2],
      ['DISC ROTOR', 1],
    ]);
  });
});

describe('found by a line (v1.77)', () => {
  const keys = (q: string) => matchInvoices(docs, q).matches.map((m) => m.doc.key);

  it('an old credit with the payer in the shop’s place (№127): the seller is the shop named on the paper, not he', () => {
    const old = { method: 'credit' as const, vendor: 'CORNER SHOP', supplierId: 's2', receiptMediaId: 'r7', createdAt: '2026-12-20T09:00:00.000Z', lines: [{ name: 'BRAKE PADS', qty: 1 }] };
    const of = (more: Partial<Expense>) => invoiceDocs({ papers: [], expenses: [expense('e7', { ...old, ...more })], suppliers: new Map([['s2', 'PATROL SPARES']]) })[0];
    expect([of({}).seller, of({}).supplierId]).toEqual(['CORNER SHOP', undefined]);
    expect([of({ method: 'cash' }).seller, of({ method: 'cash' }).supplierId]).toEqual(['PATROL SPARES', 's2']);
  });

  it('the words in the line, the newest first; the lines that have them', () => {
    expect(keys('engine gasket')).toEqual(['expense:e1', 'paper:p1']);
    const m = matchInvoices(docs, 'gasket').matches;
    expect(m.map((x) => x.doc.key)).toEqual(['expense:e1', 'paper:p2', 'paper:p1']);
    expect(m.find((x) => x.doc.key === 'paper:p1')!.lines).toEqual([0]);
  });

  it('in Russian too, through the garage dictionary; the beginning of a word', () => {
    expect(keys('прокладка двигателя')).toEqual(['expense:e1', 'paper:p1']);
    expect(keys('колодки')).toEqual(['expense:e2']);
    expect(keys('radiat')).toEqual(['expense:e1']);
  });

  it("a car's word or the seller's narrows, never finds alone", () => {
    expect(keys('gasket camry')).toEqual(['paper:p1']);
    expect(keys('gasket hiace')).toEqual(['expense:e1']);
    expect(keys('gasket patrol')).toEqual(['paper:p2']);
    expect(keys('gasket al noor')).toEqual(['expense:e1']);
    expect(keys('toyota')).toEqual([]);
    expect(keys('emirates auto parts')).toEqual([]);
    expect(keys('gasket bmw')).toEqual([]);
  });

  it("by the part's number, with or without its dashes; by the paper's number", () => {
    expect(keys('112130H020')).toEqual(['paper:p1']);
    expect(keys('11213-0H020')).toEqual(['paper:p1']);
    const byNo = matchInvoices(docs, '#98352').matches;
    expect(byNo.map((x) => [x.doc.key, x.byNumber])).toEqual([['paper:p1', true]]);
    expect(keys('77120')).toEqual(['expense:e1']);
  });

  it('a kind of work alone says nothing beside a part; alone — it is the query', () => {
    expect(keys('replace engine gasket')).toEqual(['expense:e1', 'paper:p1']);
    expect(keys('nothing like this')).toEqual([]);
    expect(matchInvoices(docs, '').total).toBe(0);
  });

  it('at most `limit`, `total` all of them', () => {
    const r = matchInvoices(docs, 'gasket', 1);
    expect(r.matches).toHaveLength(1);
    expect(r.total).toBe(3);
  });
});
