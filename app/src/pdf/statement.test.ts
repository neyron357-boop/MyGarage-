import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { statementOf } from '../domain/account';
import { customerAccount, statementChoice } from '../services/account';
import { statementPdf } from '../services/debtDocs';
import { addItem } from '../services/estimate';
import { amendInvoice, approveAll, closeUnpaid, leaveOnDebt } from '../services/flow';
import { addPayment, quickInvoice } from '../services/money';
import { checkIn } from '../services/orders';
import { ensureSeed } from '../services/seed';

// In the app the fonts are bundled files (Vite "?url"); here they are read from disk.
const fontDir = decodeURIComponent(new URL('./fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('./fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('./fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('./fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('./fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`statement-${uid()}`));
  await ensureSeed();
});

/** A job (the same car again, as the owner's two jobs of one Ford; a new private customer and car when none) with one line of `aed` + 5 % VAT, invoiced at «Готово» — the car still here. */
async function invoiced(aed: number, customerId?: string, vehicleId?: string) {
  const o = await checkIn({
    vehicleId,
    plate: { emirate: 'AUH', code: '21', number: '73764' },
    make: 'Ford',
    model: 'EcoSport',
    customerId,
    name: customerId ? '' : 'MR. Juan',
    phone: customerId ? '' : '056 626 0858',
    docLanguage: 'en',
    complaint: '',
    arrivedNow: true,
  });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'OVERHAUL', unitPriceFils: aed * 100 });
  await approveAll(o.id);
  const inv = await quickInvoice(o.id);
  return { o, inv };
}

/** Pages of a PDF made by react-pdf (each page is an object of its own `/Type /Page`). */
const pagesOf = async (b: Blob) => (new TextDecoder('latin1').decode(await b.arrayBuffer()).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('the statement with its invoices (v1.36: «два отдельных заказа и инвойса… один файл», any customer, right after the invoices)', () => {
  it('a private customer, two invoices just issued (cars still here): both on the statement — not on the debts account', async () => {
    const a = await invoiced(2570);
    const b = await invoiced(1450, a.o.customerId, a.o.vehicleId);
    // The debts account: nothing — no car has left.
    expect((await customerAccount(a.o.customerId))!.lines).toEqual([]);
    // The statement's: both invoices, with their invoices.
    const account = (await customerAccount(a.o.customerId, { issued: true }))!;
    expect(account.lines.map((l) => [l.number, l.totalFils, l.invoiceId]).sort()).toEqual(
      [
        [a.inv.number, 269_850, a.inv.id],
        [b.inv.number, 152_250, b.inv.id],
      ].sort(),
    );
    // 2 000 paid to the owner's hands on the first.
    await addPayment(a.o.id, { kind: 'payment', method: 'outside', amountFils: 200_000 });
    const choice = (await statementChoice(a.o.customerId))!;
    const today = dubaiDate();
    expect(choice.period).toEqual({ from: `${today.slice(0, 7)}-01`, to: today, owed: true });
    expect(choice.lines.map((l) => [l.number, l.paidFils, l.balanceFils, l.status])).toEqual([
      [b.inv.number, 0, 152_250, 'unpaid'],
      [a.inv.number, 200_000, 69_850, 'part'],
    ]);
  });

  it('only the invoices picked; a charge beside them («Recovery + 200») in the balance due, not in what the invoices owe', async () => {
    const a = await invoiced(2570);
    const b = await invoiced(1450, a.o.customerId, a.o.vehicleId);
    await addPayment(a.o.id, { kind: 'payment', method: 'outside', amountFils: 200_000 });
    const account = (await customerAccount(a.o.customerId, { issued: true }))!;
    const today = dubaiDate();
    const all = statementOf(account.lines, account.payments, '2000-01-01', today, today, { extras: [{ label: ' Recovery ', amountFils: 20_000 }, { label: '', amountFils: 5_000 }, { label: 'Nothing', amountFils: 0 }] });
    // As on the owner's statement: 4 221.00 invoiced − 2 000.00 paid + Recovery 200.00 = 2 421.00.
    expect([all.invoicedFils, all.paidFils, all.dueFils, all.extras, all.balanceFils]).toEqual([422_100, 200_000, 222_100, [{ label: 'Recovery', amountFils: 20_000 }], 242_100]);
    expect(all.payments.map((p) => p.amountFils)).toEqual([200_000]);
    // One of them: its figures, its payments only.
    const one = statementOf(account.lines, account.payments, '2000-01-01', today, today, { keys: [b.o.id] });
    expect([one.lines.map((l) => l.key), one.invoicedFils, one.paidFils, one.payments, one.balanceFils]).toEqual([[b.o.id], 152_250, 0, [], 152_250]);
  });

  it('settled with the owner («Оплата у главного»): on the statement, paid — not left off, not owed', async () => {
    const a = await invoiced(1000);
    await closeUnpaid(a.o.id, 'owner');
    expect((await customerAccount(a.o.customerId))!.lines).toEqual([]);
    const choice = (await statementChoice(a.o.customerId))!;
    expect(choice.lines.map((l) => [l.number, l.status, l.balanceFils])).toEqual([[a.inv.number, 'paid', 0]]);
    // Nothing owed: the statement opens on the month of the job's invoice.
    expect(choice.period.owed).toBe(false);
  });

  it('one file: the statement, then every invoice picked on its own page; without them — the statement alone', async () => {
    const a = await invoiced(2570);
    const b = await invoiced(1450, a.o.customerId, a.o.vehicleId);
    const today = dubaiDate();
    const period = { from: `${today.slice(0, 7)}-01`, to: today };
    const both = await statementPdf(a.o.customerId, period, { extras: [{ label: 'Recovery', amountFils: 20_000 }] });
    expect(new TextDecoder().decode((await both.blob.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(await pagesOf(both.blob)).toBe(3);
    // (on the first of a month the period is one day, said once)
    expect(both.filename).toBe(`Statement - MR. Juan - ${[...new Set([period.from, period.to])].join(' - ')}.pdf`);
    expect(await pagesOf((await statementPdf(a.o.customerId, period, { keys: [b.o.id] })).blob)).toBe(2);
    expect(await pagesOf((await statementPdf(a.o.customerId, period, { invoices: false })).blob)).toBe(1);
  }, 180_000);

  it('feedback #35 («в пдф один стейтмент и один инвойс, а у этого клиента 2»): a job gone on credit whose invoice a credit note cancelled — said, and issued from the statement', async () => {
    const sig = () => new Blob(['sig'], { type: 'image/png' });
    const a = await invoiced(1450);
    const b = await invoiced(2570, a.o.customerId, a.o.vehicleId);
    await leaveOnDebt(a.o.id, { amountFils: 152_250, dueDate: dubaiDate(), signature: sig() });
    await leaveOnDebt(b.o.id, { amountFils: 269_850, dueDate: dubaiDate(), signature: sig() });
    await addPayment(b.o.id, { kind: 'payment', method: 'cash', amountFils: 200_000 });
    // The first job's invoice changed (a credit note) and its new one never issued: owed by its lines, no invoice.
    await amendInvoice(a.o.id);
    const today = dubaiDate();
    const period = { from: `${today.slice(0, 7)}-01`, to: today };
    let choice = (await statementChoice(a.o.customerId))!;
    const bare = choice.lines.find((l) => l.key === a.o.id)!;
    expect([bare.number, bare.invoiceId, bare.totalFils]).toEqual([`Job #${a.o.number}`, undefined, 152_250]);
    expect(choice.issuable).toEqual([{ orderId: a.o.id, number: a.o.number }]);
    // So the file has the statement and the other invoice only.
    expect(await pagesOf((await statementPdf(a.o.customerId, period)).blob)).toBe(2);
    // «Выписать инвойс №…» — as its «Готово»: both invoices, both pages.
    const again = await quickInvoice(a.o.id);
    choice = (await statementChoice(a.o.customerId))!;
    expect(choice.issuable).toEqual([]);
    expect(choice.lines.map((l) => [l.number, l.invoiceId]).sort()).toEqual([[again.number, again.id], [b.inv.number, b.inv.id]].sort());
    expect(await pagesOf((await statementPdf(a.o.customerId, period)).blob)).toBe(3);
  }, 180_000);
});

describe('the debtors on one PDF (v1.88, note #76: «кто, какая машина и сумма, коротко… не для клиентов компаний»)', () => {
  it('a private customer gone on credit — its car and what it owes on one page; none private — said, no file', async () => {
    const { debtorsPdf } = await import('../services/debtDocs');
    await expect(debtorsPdf()).rejects.toThrow('debt.listNone');
    const sig = () => new Blob(['sig'], { type: 'image/png' });
    const a = await invoiced(1450);
    await leaveOnDebt(a.o.id, { amountFils: 152_250, dueDate: dubaiDate(), signature: sig() });
    const file = await debtorsPdf();
    expect(new TextDecoder().decode((await file.blob.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(await pagesOf(file.blob)).toBe(1);
    expect(file.filename).toBe(`Debtors - ${dubaiDate()}.pdf`);
    // a company owing is not on it
    await db.customers.update(a.o.customerId, { type: 'company', companyName: 'ACME LLC' });
    await expect(debtorsPdf()).rejects.toThrow('debt.listNone');
  }, 180_000);
});
