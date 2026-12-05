import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { statementOf } from '../domain/account';
import { dubaiDate } from '../domain/dates';
import { unzip } from '../domain/zip';
import { customerAccount } from './account';
import { statementExcel } from './debtDocs';
import { addDebtPayment } from './debts';
import { addItem } from './estimate';
import { approveAll, leaveOnDebt } from './flow';
import { checkIn } from './orders';
import { quickInvoice } from './money';
import { ensureSeed } from './seed';

/*
 * «Выписка» → «Excel» (feedback #42, 05/12): the workbook of the statement the PDF is of — the same invoices, the same
 * payments, the same balance due; with the invoices attached, their lines too. Made-up jobs.
 */

async function invoicedJob(aed: number, title: string, customerId?: string) {
  const o = await checkIn({
    plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) },
    make: 'Nissan',
    model: 'Urvan',
    customerId,
    name: customerId ? '' : 'ACME CONTRACTING',
    phone: customerId ? '' : '050 765 4321',
    docLanguage: 'en',
    complaint: '',
    arrivedNow: true,
  });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: title, unitPriceFils: aed * 100, vatRateBp: 0 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return o;
}

async function read(file: File): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, data] of await unzip(new Uint8Array(await file.arrayBuffer()))) out.set(name, new TextDecoder().decode(data));
  return out;
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

describe('the statement as Excel (feedback #42)', () => {
  it('the same invoices, payments and balance due as the statement; the invoices’ lines when they are attached', async () => {
    const a = await invoicedJob(600, 'Brake repair');
    await leaveOnDebt(a.id, { amountFils: 60_000, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
    const b = await invoicedJob(400, 'Oil change', a.customerId);
    await leaveOnDebt(b.id, { amountFils: 40_000, dueDate: '2026-12-31', signature: new Blob(['sig'], { type: 'image/png' }) });
    await addDebtPayment({ customerId: a.customerId, amountFils: 25_000, method: 'transfer' });

    const today = dubaiDate();
    const period = { from: `${today.slice(0, 7)}-01`, to: today };
    const account = (await customerAccount(a.customerId, { issued: true }))!;
    const s = statementOf(account.lines, account.payments, period.from, period.to, today);
    expect([s.invoicedFils, s.paidFils, s.balanceFils]).toEqual([100_000, 25_000, 75_000]);

    const file = await statementExcel(a.customerId, period);
    expect(file.name).toMatch(/^Statement - ACME CONTRACTING - .+\.xlsx$/);
    expect(file.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const f = await read(file);
    expect(f.get('xl/workbook.xml')).toMatch(/"Statement".*"Invoices".*"Payments".*"Invoice lines"/);
    const sst = f.get('xl/sharedStrings.xml')!;
    for (const w of ['ACME CONTRACTING', 'BRAKE REPAIR', 'OIL CHANGE', 'Bank transfer']) expect(sst).toContain(w);
    for (const l of s.lines) expect(sst).toContain(l.number!);
    expect(f.get('xl/worksheets/sheet1.xml')).toMatch(/<f>ROUND\(B\d+-B\d+,2\)<\/f><v>750<\/v>/);
    expect(f.get('xl/worksheets/sheet3.xml')).toContain('<f>SUBTOTAL(109,E2:E2)</f><v>250</v>');

    // Not attached — no sheet of their lines; one invoice picked — only it.
    const one = await read(await statementExcel(a.customerId, period, { invoices: false, keys: [b.id] }));
    expect(one.has('xl/worksheets/sheet4.xml')).toBe(false);
    expect(one.get('xl/worksheets/sheet2.xml')).toContain('<f>SUBTOTAL(109,F2:F2)</f><v>400</v>');
  });
});
