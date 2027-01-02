import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { opKey } from '../domain/finance';
import { readMoneyWorkbook } from '../domain/moneySheet';
import { unzip } from '../domain/zip';
import { moneyLogSettled } from '../db/moneyLog';
import { recordChanges } from './financeDocs';
import { payCredit } from './debts';
import { setOwedTo } from './lenders';
import { addOwnerFunds, linkFunds, loadFinance, reportOf, saveOwner } from './finance';
import { reportFiles } from './financePdf';
import { addIncome, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, closeCashDay } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { addOwnerCategory } from '../testGarage';

/*
 * The owner's report (v1.96) in its three forms — the PDF, the workbook, the WhatsApp text — made from one invented week typed the
 * way the manager types it, and read back: the same figures in the app, in the workbook (its cached values and the «All
 * Transactions» rows the import reads) and in the PDF's text. FIN_OUT=<folder> writes the files there to look at.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ').replace(/\s+/g, ' ');
}

/** A cell's value as the workbook keeps it (its cached value for a formula). */
async function cellsOf(file: File, sheetNo: number): Promise<Map<string, string>> {
  const files = await unzip(new Uint8Array(await file.arrayBuffer()));
  const dec = new TextDecoder();
  const strings = [...dec.decode(files.get('xl/sharedStrings.xml')!).matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => m[1]);
  const xml = dec.decode(files.get(`xl/worksheets/sheet${sheetNo}.xml`)!);
  const out = new Map<string, string>();
  // (an empty cell is self-closed: not to be read with the next one's value)
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const v = /<v>([\s\S]*?)<\/v>/.exec(m[3] ?? '')?.[1] ?? '';
    out.set(m[1], /t="s"/.test(m[2]) ? strings[Number(v)] : v);
  }
  return out;
}

const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const photo = async () => {
  const fs = await import('node:fs');
  const p = decodeURIComponent(new URL('../../e2e/fixtures/car.jpg', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
  return new Blob([fs.readFileSync(p)], { type: 'image/jpeg' });
};
async function keep(file: File) {
  const dir = process.env.FIN_OUT;
  if (!dir) return;
  const fs = await import('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/${file.name}`, Buffer.from(await file.arrayBuffer()));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  forgetLastNow();
  at('2027-03-01', '07:00');
  db.close();
  setDb(new GarageDB(`findocs-${uid()}`));
  await ensureSeed();
  await addOwnerCategory();
  await setOpeningBalances(12_000, 0);
});

/** An invented week: the owner's money, customers, expenses with and without receipts, credit, a count short. */
async function aWeek() {
  await saveOwner({ name: 'Oscar', categories: ['c_oscar'] });
  at('2027-03-14', '09:10');
  const adv = opKey('income', (await addOwnerFunds({ amountFils: 200_000, method: 'cash', purpose: 'Parts for the Patrol', to: 'Rami' })).id);
  const job = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '44144' }, make: 'Nissan', model: 'Patrol', name: 'Invented Customer', phone: '+971500000001', docLanguage: 'en', complaint: '', arrivedNow: true });
  at('2027-03-14', '11:30');
  const wheels = await addExpense({ date: '2027-03-14', categoryId: await cat('other'), amountFils: 16_000, vatFils: 0, method: 'cash', vendor: 'Invented Tyres', note: 'Wheel balancing', orderId: job.id, receipt: await photo(), overLimitComment: 'test' });
  await linkFunds(opKey('expense', wheels.id), [{ adv, fils: 16_000 }]);
  at('2027-03-15', '10:00');
  const pads = await addExpense({ date: '2027-03-15', categoryId: await cat('parts'), amountFils: 52_000, vatFils: 0, method: 'cash', vendor: 'Al Noor Parts', note: 'Brake pads', orderId: job.id, overLimitComment: 'test' });
  await linkFunds(opKey('expense', pads.id), [{ adv, fils: 52_000 }]);
  await addPayment(job.id, { kind: 'prepayment', method: 'cash', amountFils: 45_000 });
  await addPayment(job.id, { kind: 'prepayment', method: 'card', amountFils: 30_000 });
  const credit = await addExpense({ date: '2027-03-15', categoryId: await cat('parts'), amountFils: 90_000, vatFils: 0, method: 'credit', note: 'Gearbox', owedTo: { kind: 'new', name: 'Invented Lender' }, overLimitComment: 'test' });
  at('2027-03-16', '12:00');
  await payCredit(credit.id, { amountFils: 40_000, method: 'cash' });
  await addExpense({ date: '2027-03-16', categoryId: await cat('salaries'), amountFils: 50_000, vatFils: 0, method: 'outside', note: 'Paid by the owner', overLimitComment: 'test' });
  await addIncome({ category: 'service', method: 'outside', amountFils: 120_000, note: 'Debt paid to the owner' });
  at('2027-03-16', '17:00');
  const back = await addCashMovement({ direction: 'out', amountFils: 50_000, reason: 'collection', note: 'Handed to Oscar' });
  await linkFunds(opKey('movement', back), [{ adv, fils: 50_000 }]);
  at('2027-03-16', '19:00');
  await closeCashDay(98_500, 'Change given wrong');
  return { adv };
}

describe('the owner’s report in three forms', () => {
  it('the same figures in the app, the workbook and the PDF; the WhatsApp text in the owner’s form', async () => {
    await aWeek();
    const files = await reportFiles({ from: '2027-03-14', to: '2027-03-16' }, 'en');
    const s = files.v.r.summary;
    // The app: 120.00 + 2,000.00 + 450.00 − (160 + 520 + 400) − 500.00 ± count = closing.
    expect([s.openingFils, s.ownerCashFils, s.customerCashFils, s.spentFils, s.returnedFils]).toEqual([12_000, 200_000, 45_000, 108_000, 50_000]);
    expect(s.closingFils).toBe(s.openingFils + s.ownerCashFils + s.customerCashFils + s.otherCashFils - s.spentFils - s.returnedFils + s.adjustFils + s.countDiffFils);
    expect(s.lastCount?.diffFils).toBe(98_500 - 99_000);
    // Closing — what the records say should be there; the count after the last operation — Actual and Difference.
    expect([s.expectedFils, s.finalCount?.actualFils, s.finalCount?.diffFils, s.adjustFils, s.earlierCountFils]).toEqual([99_000, 98_500, -500, 0, 0]);
    expect(s.outstandingCreditFils).toBe(50_000);
    expect(s.ownerDirect).toEqual({ collectedFils: 120_000, paidFils: 50_000 });

    // The text.
    // The owner's template: each figure follows from the lines above it — 120 + 2,000 + 450 − 1,080 − 500 = 990; counted 985.
    expect(files.text.split('\n').slice(0, 13)).toEqual([
      'CASH REPORT',
      'Period: 14 March 2027 – 16 March 2027',
      '',
      'Opening cash: 120.00 AED',
      'Received from owner: 2,000.00 AED',
      'Received from customers: 450.00 AED',
      'Total expenses: 1,080.00 AED',
      'Returned to owner: 500.00 AED',
      'Closing cash: 990.00 AED',
      'Actual cash: 985.00 AED',
      'Difference: −5.00 AED — reason: Change given wrong',
      '',
      'Expense details:',
    ]);
    expect(files.text).toContain('• Wheel balancing (#');
    expect(files.text).toContain('— 160.00 AED');

    // The workbook: Overview first, its cached figures; «All Transactions» reads back as the import reads it.
    const xlsx = files.excel();
    await keep(xlsx);
    const ov = await cellsOf(xlsx, 1);
    expect([ov.get('B6'), ov.get('B7'), ov.get('B8'), ov.get('B10'), ov.get('B11'), ov.get('B12'), ov.get('B13'), ov.get('B14'), ov.get('B15')]).toEqual(['120', '2000', '450', '1080', '500', '0', '-5', '985', '500']);
    expect(ov.get('B16')).toBe('OK');
    const back = await readMoneyWorkbook(new Uint8Array(await xlsx.arrayBuffer()));
    expect(back.cashStartFils).toBe(12_000);
    expect(back.rows.length).toBe(files.v.r.ops.filter((o) => o.entry).length);
    const cashIn = back.rows.filter((r) => r.type === 'Income' && r.payment === 'Cash').reduce((x, r) => x + r.amountFils, 0);
    const cashOut = back.rows.filter((r) => r.type === 'Expense' && r.payment === 'Cash').reduce((x, r) => x + r.amountFils, 0);
    expect(back.cashStartFils + cashIn - cashOut).toBe(s.closingFils);
    const daily = await cellsOf(xlsx, 3);
    expect(daily.get('A2')).toContain('Period');

    // The PDF: the same figures in its text, every section, the receipt on its page.
    const pdf = await files.pdf();
    await keep(pdf);
    const text = await pdfText(pdf);
    for (const want of ['1 · Summary', '2 · Money from the owner', '3 · Daily cash flow', '4 · Detailed expenses', '5 · Credit and debt', '6 · Cash counts', '7 · Receipts and photos']) expect(text).toContain(want);
    for (const n of ['120.00', '2,000.00', '450.00', '1,080.00', '500.00', '985.00']) expect(text).toContain(n);
    // v1.97 (the manager: «слова, блоки, которые могут вызвать вопросы с меня»; note #85 — no advances): the owner's PDF says
    // the money and the cash in one word, the count with its reason, who paid each expense in plain words — and none of the
    // manager's checks, no advance numbers, no «linked», no «reconciled», no change log.
    expect(text).toContain('Cash short 5.00');
    expect(text).toContain('reason: Change given wrong');
    expect(text).toContain('Paid from the cash box');
    expect(text).toContain('Paid: from the cash box 680.00 · by the owner himself 500.00 · bought on credit 900.00 (400.00 of it already repaid).');
    for (const no of ['ADV-', 'Receipt not attached', 'reconciled', 'linked', 'Funding source', 'FIFO', 'Not recorded', 'Records changed', 'not added twice']) expect(text, no).not.toContain(no);
    // What waits for the manager is his — on his screen, not in the owner's files.
    expect(files.v.checks.length).toBeGreaterThan(0);
    for (const c of files.v.checks) expect(text).not.toContain(c);

    // Russian when asked.
    const ru = await reportFiles({ from: '2027-03-16', to: '2027-03-16' }, 'ru');
    expect(ru.text.split('\n')[0]).toBe('ОТЧЁТ ПО КАССЕ ЗА ДЕНЬ');
    expect(ru.text).toContain('Касса на конец: 990.00 AED');
    expect(ru.text).toContain('Пересчитано: 985.00 AED');
  }, 60_000);

  it('v1.111 (note №127): bought at one shop, paid for by another — the shop is the supplier, the payer the creditor, in the PDF and the workbook', async () => {
    at('2027-03-15');
    for (const [id, name] of [['shop', 'Al Noor Parts'], ['payer', 'AHMAD']]) await db.suppliers.add({ id, name, createdAt: '2027-01-01T00:00:00.000Z' });
    const e = await addExpense({ date: '2027-03-15', categoryId: await cat('parts'), amountFils: 90_000, vatFils: 0, method: 'credit', vendor: 'Al Noor Parts', supplierId: 'shop', note: 'Gearbox', owedTo: { kind: 'supplier', id: 'payer', name: 'AHMAD' }, overLimitComment: 'test' });
    const files = await reportFiles({ from: '2027-03-15', to: '2027-03-15' }, 'en');
    const x = files.v.ops.get(opKey('expense', e.id))!;
    expect([x.who, x.supplier, x.sides]).toEqual(['AHMAD', 'Al Noor Parts', 'bought from Al Noor Parts · owed to AHMAD']);
    expect(files.v.r.credit.creditors.map((c) => [c.name, c.leftFils])).toEqual([['AHMAD', 90_000]]);
    const text = await pdfText(await files.pdf());
    expect(text).toContain('Creditor: AHMAD · Supplier: Al Noor Parts');
    expect(text).toContain('bought from Al Noor Parts · owed to AHMAD');
    expect(text).not.toContain('Supplier: AHMAD');
    // «Credit and Debt»: the creditor, and the shop in a column of its own.
    const credit = [...(await cellsOf(files.excel(), 7))];
    const at7 = (v: string) => credit.filter(([, x]) => x === v).map(([k]) => k.replace(/\d+/, ''));
    expect(at7('Al Noor Parts')).toEqual(['H']);
    expect(at7('AHMAD')).toContain('B');
    // «Expense Details»: nobody was given this money — the one owed, by that word.
    const details = [...(await cellsOf(files.excel(), 4))].map(([, v]) => v);
    expect(details).toContain('owed to AHMAD');
    expect(details).not.toContain('AHMAD');
    // The change log: the one owed is one word, a supplier or a person.
    await moneyLogSettled();
    await setOwedTo(e.id, { kind: 'new', name: 'Omar Khan' });
    await moneyLogSettled();
    const data = await loadFinance();
    const op = data.ops.find((o) => o.id === e.id)!;
    expect(recordChanges(data, op, x, 'en').map((c) => c.detail)).toContain('creditor: AHMAD → Omar Khan');
    // The shop itself owed again: said so, and the words of then do not follow a shop corrected later.
    await setOwedTo(e.id, { kind: 'supplier', id: (await db.expenses.get(e.id))!.supplierId!, name: 'Al Noor Auto' });
    await moneyLogSettled();
    const later = await loadFinance();
    expect(recordChanges(later, later.ops.find((o) => o.id === e.id)!, x, 'en').map((c) => c.detail).join('\n')).toContain('creditor: Omar Khan → the shop');
  }, 60_000);

  it('the owner’s money is a plain list — no advance numbers, no «% used» (note #85)', async () => {
    await aWeek();
    const files = await reportFiles({ from: '2027-03-14', to: '2027-03-16' }, 'en');
    const pdf = await files.pdf();
    const text = await pdfText(pdf);
    expect(text).toContain('Money from the owner (cash)');
    for (const no of ['ADV-', '% used', 'used', 'Unallocated', 'Balance']) expect(text, no).not.toContain(no);
    const owner = await cellsOf(files.excel(), 2);
    const words = [...owner.values()].join(' ');
    expect(words).toContain('Owner Money');
    for (const no of ['ADV-', 'Unallocated', 'Used']) expect(words, no).not.toContain(no);
  }, 60_000);

  it('a report with nothing in it says so and still adds up', async () => {
    const data = await loadFinance();
    const r = reportOf(data, { from: '2027-02-01', to: '2027-02-28' });
    expect(r.summary.openingFils).toBe(12_000);
    expect(r.summary.closingFils).toBe(12_000);
    const files = await reportFiles({ from: '2027-02-01', to: '2027-02-28' }, 'en', data);
    expect(files.text).toContain('• none');
    const pdf = await files.pdf();
    expect(await pdfText(pdf)).toContain('The owner gave no money in this period.');
    const ov = await cellsOf(files.excel(), 1);
    expect(ov.get('B16')).toBe('OK');
  });
});
