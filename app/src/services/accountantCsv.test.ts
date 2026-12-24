import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { accountantFiles, accountantSheets } from './accountantCsv';
import { addItem } from './estimate';
import { setOpeningBalances } from './ledger';
import { addExpense, addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.118 (№138): the accountant's three files — from the page «Отчёты», which is gone, to the Money Tracker's export. Invented days. */
const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  forgetLastNow();
  at('2027-02-01', '07:00');
  db.close();
  setDb(new GarageDB(`accountant-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(1_000_000, 0);
});

async function month() {
  at('2027-02-10');
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Omar Haddad', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 100_000 });
  const inv = await quickInvoice(o.id);
  await addPayment(o.id, { kind: 'payment', amountFils: 105_000, method: 'card', reference: 'POS 7' });
  await addExpense({ date: '2027-02-09', categoryId: await cat('parts'), amountFils: 21_000, vatFils: 1_000, method: 'cash', vendor: 'Noor Spare Parts', note: 'Pads, "front"', overLimitComment: 'test' });
  await addExpense({ date: '2027-02-10', categoryId: await cat('parts'), amountFils: 31_500, vatFils: 1_500, method: 'credit', vendor: 'Al Noor Auto', owedTo: { kind: 'new', name: 'Karim Lender' } });
  // Another month's: in no file of this one.
  at('2027-03-02');
  await addExpense({ date: '2027-03-02', categoryId: await cat('rent'), amountFils: 90_000, vatFils: 0, method: 'cash', note: 'Rent', overLimitComment: 'test' });
  return { o, inv };
}

describe('the accountant’s CSV', () => {
  it('invoices with VAT apart, expenses with whom they are owed to, payments — of the days asked only', async () => {
    const { o, inv } = await month();
    const [invoices, expenses, payments] = await accountantSheets('2027-02-01', '2027-02-28', 'en');
    expect(invoices).toEqual({
      filename: 'invoices-2027-02-01-2027-02-28.csv',
      rows: [
        ['number', 'type', 'date', 'buyer', 'buyer_trn', 'net_aed', 'vat_aed', 'total_aed', 'status'],
        [inv.number, inv.type, '10/02/2027', 'Omar Haddad', inv.buyer.trn, '1000.00', '50.00', '1050.00', 'issued'],
      ],
    });
    const parts = (await db.expenseCategories.where('code').equals('parts').first())!;
    expect(expenses.rows.map((r) => r.slice(0, 7))).toEqual([
      ['date', 'category', 'vendor', 'method', 'owed_to', 'gross_aed', 'vat_aed'],
      ['09/02/2027', parts.nameEn, 'Noor Spare Parts', 'cash', '', '210.00', '10.00'],
      ['10/02/2027', parts.nameEn, 'Al Noor Auto', 'credit', 'Karim Lender', '315.00', '15.00'],
    ]);
    const paid = (await db.payments.toArray())[0];
    expect(payments.rows.slice(1)).toEqual([[paid.receiptNumber, '10/02/2027', o.number, 'payment', 'card', '1050.00', 'POS 7']]);
    // Russian — the categories only: the headers are the accountant's own.
    const ru = await accountantSheets('2027-02-01', '2027-02-28', 'ru');
    expect([ru[1].rows[0][0], ru[1].rows[1][1]]).toEqual(['date', parts.nameRu]);
  });

  it('the files themselves: UTF-8 with its mark, a quote and a comma kept in their cell; a month with nothing — the headers', async () => {
    await month();
    const files = await accountantFiles('2027-02-01', '2027-02-28', 'en');
    expect(files.map((f) => [f.name, f.type])).toEqual(['invoices', 'expenses', 'payments'].map((n) => [`${n}-2027-02-01-2027-02-28.csv`, 'text/csv']));
    const bytes = new Uint8Array(await files[1].arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain('"Pads, ""front"""');
    expect((await accountantSheets('2027-01-01', '2027-01-31', 'en')).map((s) => s.rows.length)).toEqual([1, 1, 1]);
  });
});
