import { describe, expect, it } from 'vitest';
import { statementOf, type AccountPayment, type OwedLine } from './account';
import { historyDetail, invoiceDetail, statementDays, statementWorkbook } from './statementExcel';
import type { InvoiceLine } from './types';
import { unzip } from './zip';

/*
 * The statement as Excel (feedback #42, 05/12): the same figures as the statement's PDF — the invoices of the period, what is
 * paid of them, the payments, the months — as values and as formulas over the sheets with those values. Made-up invoices.
 */

const owed = (key: string, date: string, aed: number, number: string, invoiceId?: string): OwedLine => ({
  key,
  owner: 'c1',
  date,
  at: `${date}T09:00:00.000`,
  totalFils: aed * 100,
  number,
  label: 'Nissan Urvan · K 71001',
  ...(invoiceId ? { invoiceId } : {}),
});
const pay = (id: string, date: string, aed: number, parts: [string, number][]): AccountPayment => ({
  id,
  source: 'income',
  owner: 'c1',
  date,
  at: `${date}T12:00:00.000`,
  amountFils: aed * 100,
  method: 'transfer',
  ref: `RC-2026-000${id}`,
  parts: parts.map(([key, a]) => ({ key, amountFils: a * 100 })),
  debt: true,
});

const LINES = [owed('j1', '2026-10-04', 600, 'INV-2026-382', 'i1'), owed('j2', '2026-10-20', 400.1, 'INV-2026-437', 'i2'), owed('h:x', '2026-11-02', 250, '224')];
const PAYS = [pay('1', '2026-11-10', 700, [['j1', 600], ['j2', 100]]), pay('2', '2026-12-01', 300.1, [['j2', 300.1]])];

async function files(bytes: Uint8Array): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, data] of await unzip(bytes)) out.set(name, new TextDecoder().decode(data));
  return out;
}

const META = { garage: { name: 'TEST GARAGE LLC', phone: '+971 4 000 0000', trn: '100000000000003', bank: 'Bank: TEST BANK\nIBAN: AE00 0000 0000 0000 0000 000' }, customer: { name: 'ACME CONTRACTING LLC', trn: '100000000000099' }, today: '2026-12-05' };

describe('the statement as Excel (feedback #42)', () => {
  it('four sheets; the figures are the statement’s — as formulas over the invoices with their values', async () => {
    const s = statementOf(LINES, PAYS, '2026-10-01', '2026-11-30', '2026-12-05', { extras: [{ label: 'Recovery', amountFils: 20_000 }] });
    expect([s.invoicedFils, s.paidFils, s.balanceFils]).toEqual([125_010, 100_010, 45_000]);
    const details = new Map([
      ['j1', [{ description: 'BRAKE PADS', qty: 2, unitNetFils: 28_571, discountFils: 0, netFils: 57_142, vatFils: 2_858, grossFils: 60_000 }]],
      ['h:x', historyDetail([{ description: 'CAR WASH', qty: 1, unitNetFils: 23_810, netFils: 23_810, vatFils: 1_190, grossFils: 25_000 }])],
    ]);
    const f = await files(statementWorkbook(s, META, details));
    expect(f.get('xl/workbook.xml')).toMatch(/<sheet name="Statement".*<sheet name="Invoices".*<sheet name="Payments".*<sheet name="Invoice lines"/);
    const sst = f.get('xl/sharedStrings.xml')!;
    for (const w of ['STATEMENT OF ACCOUNT', 'TEST GARAGE LLC', 'ACME CONTRACTING LLC', '01/10/2026 – 30/11/2026', 'INV-2026-382', 'Recovery', 'Bank transfer', 'Oct 2026: INV-2026-382, INV-2026-437', 'BRAKE PADS', 'CAR WASH'])
      expect(sst).toContain(w);

    // Every invoice: its balance and status are formulas with the statement's values; the totals — SUBTOTAL.
    const inv = f.get('xl/worksheets/sheet2.xml')!;
    expect(inv).toContain('<f>ROUND(F2-G2,2)</f><v>0</v>');
    expect(inv).toContain('<f>ROUND(F3-G3,2)</f><v>0</v>');
    expect(inv).toContain('<f>ROUND(F4-G4,2)</f><v>250</v>');
    expect(inv).toContain('t="str"><f>IF(H2&lt;=0,&quot;PAID&quot;,IF(H2&lt;F2,&quot;PART PAID&quot;,&quot;UNPAID&quot;))</f><v>PAID</v>');
    expect(inv).toMatch(/<v>UNPAID<\/v>/);
    expect(inv).toContain('<f>SUBTOTAL(109,F2:F4)</f><v>1250.1</v>');
    expect(inv).toContain('<f>SUBTOTAL(109,H2:H4)</f><v>250</v>');
    expect(inv).toContain('<autoFilter ref="A1:J4"/>');

    // The statement: invoiced − paid + the charge = the balance due; the months — SUMIFS over the invoices' months.
    const st = f.get('xl/worksheets/sheet1.xml')!;
    expect(st).toContain('<f>SUM(Invoices!$F$2:$F$4)</f><v>1250.1</v>');
    expect(st).toContain('<f>SUM(Invoices!$G$2:$G$4)</f><v>1000.1</v>');
    expect(st).toMatch(/<f>ROUND\(B\d+-B\d+\+B\d+,2\)<\/f><v>450<\/v>/);
    expect(st).toMatch(/<f>COUNTIFS\(Invoices!\$B\$2:\$B\$4,A\d+\)<\/f><v>2<\/v>/);
    expect(st).toMatch(/<f>SUMIFS\(Invoices!\$F\$2:\$F\$4,Invoices!\$B\$2:\$B\$4,A\d+\)<\/f><v>1000.1<\/v>/);
    expect(st).toMatch(/<v>PAID<\/v>.*<v>UNPAID<\/v>/s);

    // The payments that paid them; the lines of the invoices attached.
    const ps = f.get('xl/worksheets/sheet3.xml')!;
    expect(ps).toContain('<f>SUBTOTAL(109,E2:E3)</f><v>1000.1</v>');
    const ls = f.get('xl/worksheets/sheet4.xml')!;
    expect(ls).toContain('<f>SUBTOTAL(109,I2:I3)</f><v>850</v>');
  });

  it('no lines attached — no sheet of them; a period of «all of it» starts at its first invoice; nothing paid yet', async () => {
    const s = statementOf(LINES, [], '2000-01-01', '2026-12-31', '2026-12-05');
    expect(statementDays(s, '2026-12-05')).toEqual({ first: '2026-10-04', last: '2026-12-05' });
    const f = await files(statementWorkbook(s, META));
    expect(f.has('xl/worksheets/sheet4.xml')).toBe(false);
    expect(f.get('xl/sharedStrings.xml')).toContain('04/10/2026 – 05/12/2026');
    expect(f.get('xl/sharedStrings.xml')).toContain('No payments for these invoices yet.');
  });

  it('an invoice’s lines as its Tax Invoice draws them: the lines at their own prices, the job’s discount a row of its own (v1.62)', () => {
    const line = (description: string, net: number, kind: InvoiceLine['kind'] = 'part'): InvoiceLine => ({
      description,
      kind,
      qty: 1,
      unit: 'pcs',
      unitPriceFils: net,
      net,
      vatRateBp: 500,
      vat: Math.round(net * 0.05),
      gross: net + Math.round(net * 0.05),
    });
    const rows = invoiceDetail([line('brake pads', 20_000), line('labour charge', 10_000, 'labor'), line('Discount', -3_000, 'discount')]);
    // v1.62: the lines at their own prices (nothing of the job's discount in them), the discount a row of its own
    expect(rows.slice(0, 2).map((r) => [r.description, r.grossFils, r.discountFils])).toEqual([
      ['BRAKE PADS', 21_000, 0],
      ['LABOUR CHARGE', 10_500, 0],
    ]);
    expect(rows[2]).toMatchObject({ netFils: -3_000, vatFils: -150, grossFils: -3_150, discountFils: 0 });
    expect(rows.reduce((a, r) => a + r.grossFils, 0)).toBe(31_500 - 3_150);
    for (const r of rows) expect(r.netFils + r.vatFils).toBe(r.grossFils);
  });
});
