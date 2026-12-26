import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { fitsCaption } from '../domain/docMessage';
import { loadDebtPayments } from './account';
import { loadCreditors, payCredit, paySupplier } from './debts';
import { addExpense } from './money';
import { checkIn } from './orders';
import { loadOwe, oweFile, oweMark, oweNoInvoice, oweText, oweView, type OweData } from './owePaper';
import { addProofs } from './proofs';
import { ensureSeed } from './seed';

/*
 * What the garage owes, for the owner who pays it (v1.119, №141–№142): invented purchases on credit — one with its invoice's photo and a
 * job, one paid in part, one without a photo — read back from the PDF. Nothing here is the garage's.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfPages(blob: Blob): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push((await (await doc.getPage(p)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' '));
  await task.destroy();
  return pages;
}

const money2 = (fils: number) => (fils / 100).toFixed(2);
const at = (iso: string) => vi.setSystemTime(new Date(`${iso}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
/** A real JPEG (the e2e's invented car picture), a byte of its own each time: another photo, another file. */
let n = 0;
const photo = async () => {
  const fs = await import('node:fs');
  const from = decodeURIComponent(new URL('../../e2e/fixtures/car.jpg', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
  return new Blob([fs.readFileSync(from), new Uint8Array([++n])], { type: 'image/jpeg' });
};
/** OWE_OUT=<folder>: the PDFs written there, to look at (e2e/pdfpages.cjs makes pictures of them). */
async function keep(blob: Blob, name: string) {
  const dir = process.env.OWE_OUT;
  if (!dir) return;
  const fs = await import('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/owe-${name}.pdf`, Buffer.from(await blob.arrayBuffer()));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  forgetLastNow();
  at('2027-03-01T08:00');
  db.close();
  setDb(new GarageDB(`owepaper-${uid()}`));
  await ensureSeed();
});

/** A person who paid two shops for the garage: brake pads for a job (its invoice photographed), an oil pump (no photo), partly paid back. */
async function purchases() {
  await db.lenders.add({ id: 'len1', name: 'Test Payer', phone: '+971500000001', createdAt: '2027-03-01T04:00:00.000Z' });
  at('2027-03-02T10:00');
  const job = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Ahmed Saleh', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true });
  const parts = await cat('parts');
  at('2027-03-03T10:00');
  await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 19_430, vatFils: 860, method: 'credit', vendor: 'Star Spares', owedTo: { kind: 'lender', id: 'len1', name: 'Test Payer' }, orderId: job.id, note: '#5550101', receipt: await photo(), lines: [{ name: 'FRONT BRAKE PADS', qty: 2 }, { name: 'BRAKE FLUID', qty: 1 }] });
  at('2027-03-04T10:00');
  const pump = await addExpense({ date: '2027-03-04', categoryId: parts, amountFils: 16_810, vatFils: 825, method: 'credit', vendor: 'Moon Motors', owedTo: { kind: 'lender', id: 'len1', name: 'Test Payer' }, note: '#90317 · by taxi', lines: [{ name: 'OIL PUMP', qty: 1 }] });
  return { job, pump };
}

describe('the garage’s debt for the owner', () => {
  it('one creditor: whom, what for, the invoices — in one PDF; a purchase without its photo is told to the manager only', async () => {
    const { job, pump } = await purchases();
    at('2027-03-05T12:00');
    await payCredit(pump.id, { amountFils: 15_000, method: 'cash', date: '2027-03-05' });
    const [c] = (await loadCreditors()).creditors;
    const d = (await loadOwe({ key: c.key }))!;
    expect([d.paper.totalFils, d.paper.paidFils, d.paper.leftFils]).toEqual([36_240, 15_000, c.leftFils]);
    expect(oweNoInvoice(d).map((r) => r.id)).toEqual([pump.id]);
    expect(oweText(d).split('\n')).toEqual([
      '🧾 *To pay: Test Payer — 212.40 AED*',
      '• 03/03/2027 · #5550101 · FRONT BRAKE PADS ×2 +1 · Star Spares · Toyota Camry Dubai A 11111 — 194.30',
      '• 04/03/2027 · #90317 · OIL PUMP · Moon Motors — 18.10 (left of 168.10, paid 150.00)',
      '',
      '1 invoice is in the PDF.',
    ]);
    // no photo could be had: nothing said of an invoice in the file
    expect(oweText(d, new Set())).not.toContain('in the PDF');
    const f = await oweFile(d);
    expect(oweText(d, f.got)).toBe(oweText(d));
    await keep(f.pdf.blob, 'creditor');
    expect([f.missing, f.pdf.filename]).toEqual([0, 'Payment due - Test Payer - 05-03-2027.pdf']);
    const pages = await pdfPages(f.pdf.blob);
    // (v1.126, №148: how it came to this — a page of its own here)
    expect(pages.length).toBe(3);
    expect(pages[1]).toContain('Payment history');
    for (const s of ['Payment due', 'We owe', 'Test Payer', '362.40', '150.00', '212.40 AED', 'FRONT BRAKE PADS ×2', 'BRAKE FLUID', 'Invoice #5550101', 'Bought at Star Spares, paid by Test Payer', 'Open purchases', 'Paid towards them', `For job №${job.number} · Toyota Camry · Dubai A 11111 · Ahmed Saleh`, 'OIL PUMP', 'by taxi', 'Invoice total 168.10', 'Paid 05/03/2027 · Cash', '− 150.00', 'Left to pay 18.10'])
      expect(pages[0]).toContain(s);
    // the invoice itself on its page, under its number and sum; no word of the one that is missing
    expect(pages[2]).toContain('Invoice #5550101 · 194.30');
    expect(pages.join(' ')).not.toMatch(/no invoice|missing|[а-яё]/i);
  }, 60_000);

  it('one purchase alone (№142): its total, each payment — the part of a sum paid at once — and what is left', async () => {
    const { pump } = await purchases();
    const [c] = (await loadCreditors()).creditors;
    at('2027-03-05T12:00');
    // 294.30 at once: the pads' 194.30, and 100.00 of the pump.
    await paySupplier(c.credits.map((x) => x.expense.id), { amountFils: 29_430, method: 'transfer', date: '2027-03-05' });
    at('2027-03-06T12:00');
    await payCredit(pump.id, { amountFils: 1_810, method: 'cash', date: '2027-03-06', signature: new Blob(['sig'], { type: 'image/png' }) });
    const d = (await loadOwe({ expenseId: pump.id }))!;
    expect([d.paper.rows.length, d.paper.totalFils, d.paper.paidFils, d.paper.leftFils]).toEqual([1, 16_810, 11_810, 5_000]);
    const v = oweView(d);
    expect(v.groups[0].rows[0].part!.paid.map((x) => [x.text, x.value, x.sub])).toEqual([
      ['Paid 05/03/2027 · Transfer', '− 100.00', 'part of 294.30 paid at once for several purchases'],
      ['Paid 06/03/2027 · Cash', '− 18.10', undefined],
    ]);
    expect(oweText(d)).not.toContain('in the PDF');
    const f = await oweFile(d);
    await keep(f.pdf.blob, 'one');
    const text = (await pdfPages(f.pdf.blob)).join(' ');
    for (const s of ['168.10', '118.10', 'part of 294.30 paid at once', 'Total to pay 50.00 AED']) expect(text).toContain(s);
    expect(text).not.toContain('FRONT BRAKE PADS');
  }, 60_000);

  it('half paid at the shop, the rest on credit: the invoice’s whole sum, as its photo says', async () => {
    const parts = await cat('parts');
    at('2027-03-03T10:00');
    await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 30_000, vatFils: 0, method: 'cash', vendor: 'Star Spares', note: '#77', parts: [{ method: 'cash', amountFils: 20_000 }, { method: 'credit', amountFils: 10_000 }] });
    const [c] = (await loadCreditors()).creditors;
    const d = (await loadOwe({ key: c.key }))!;
    expect([d.paper.totalFils, d.paper.paidFils, d.paper.leftFils]).toEqual([30_000, 20_000, 10_000]);
    expect(oweView(d).groups[0].rows[0].part!.paid.map((x) => [x.text, x.value])).toEqual([['Paid at purchase · Cash', '− 200.00']]);

    // The invoice photographed later, with the cash part: it is this purchase's.
    expect(oweNoInvoice(d)).toHaveLength(1);
    const cash = (await db.expenses.toArray()).find((e) => e.method === 'cash')!;
    await addProofs({ id: cash.id, source: 'expense' }, [await photo()]);
    const again = (await loadOwe({ key: c.key }))!;
    expect(oweNoInvoice(again)).toHaveLength(0);
    expect([again.mark === d.mark, again.photos.get(c.credits[0].expense.id)!.map((m) => m.ownerId)]).toEqual([false, [cash.id]]);
    // Its edges set by hand («Края») — another file; found by the app — the same one.
    const [pic] = again.photos.get(c.credits[0].expense.id)!;
    const scan = { ownerType: 'media', ownerId: pic.id, slot: 'scan', kind: 'pdf', mime: 'application/pdf', createdAt: '2027-03-03T10:05:00.000Z' };
    await db.media.add({ ...scan, id: 'auto', scan: { of: pic.id, quad: [], ratio: 1, v: 9 } } as never);
    expect(await oweMark(again.owners)).toBe(again.mark);
    await db.media.add({ ...scan, id: 'hand', scan: { of: pic.id, quad: [], ratio: 1, v: 9, hand: true } } as never);
    expect(await oweMark(again.owners)).not.toBe(again.mark);
    expect((await loadOwe({ key: c.key }))!.mark).toBe(await oweMark(again.owners));
    const v = oweView(again, new Map([...again.photos.values()].flat().map((m) => [m.id, 'data:' + m.id])));
    expect([v.photos!.list.length, v.groups[0].rows[0].pics.length, v.groups[0].rows[0].part!.paid[0].pics.length]).toEqual([1, 1, 0]);
  });

  it('two parts of one paper on credit: one purchase, its invoice’s sum and photo; the other part owed to somebody else — said', async () => {
    const parts = await cat('parts');
    at('2027-03-03T10:00');
    await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 35_000, vatFils: 0, method: 'cash', vendor: 'Star Spares', parts: [{ method: 'cash', amountFils: 10_000 }, { method: 'card', amountFils: 5_000 }, { method: 'credit', amountFils: 20_000 }] });
    const all = await db.expenses.toArray();
    const cash = all.find((e) => e.method === 'cash')!;
    const credit = all.find((e) => e.method === 'credit')!;
    await db.expenses.update(cash.id, { method: 'credit' });
    const receipt = await photo();
    await addProofs({ id: cash.id, source: 'expense' }, [receipt]);
    const sums = (d: OweData) => [d.paper.rows.length, d.paper.totalFils, d.paper.paidFils, d.paper.leftFils, oweNoInvoice(d).length];
    const [c] = (await loadCreditors()).creditors;
    expect(sums((await loadOwe({ key: c.key }))!)).toEqual([1, 35_000, 5_000, 30_000, 0]);
    // From either part's own sheet — the same purchase.
    for (const e of [cash, credit]) expect(sums((await loadOwe({ expenseId: e.id }))!)).toEqual([1, 35_000, 5_000, 30_000, 0]);
    // The receipt kept with each part is one page — the copy whose edges were set by hand.
    await addProofs({ id: credit.id, source: 'expense' }, [receipt]);
    const pages = async () => (await loadOwe({ key: c.key }))!.photos.get((await loadOwe({ key: c.key }))!.paper.rows[0].id)!;
    expect(await pages()).toHaveLength(1);
    const copy = (await db.media.where('ownerId').anyOf([cash.id, credit.id]).toArray()).find((m) => m.kind === 'photo' && m.ownerId === credit.id)!;
    await db.media.add({ ownerType: 'media', ownerId: copy.id, slot: 'scan', kind: 'pdf', mime: 'application/pdf', createdAt: '2027-03-03T10:05:00.000Z', id: 'hand2', scan: { of: copy.id, quad: [], ratio: 1, v: 9, hand: true } } as never);
    expect((await pages()).map((m) => m.id)).toEqual([copy.id]);
    // One of them paid off: paid, not «another purchase paid in full».
    at('2027-03-04T10:00');
    await payCredit(cash.id, { amountFils: 10_000, method: 'cash', date: '2027-03-04' });
    const half = (await loadOwe({ key: c.key }))!;
    expect([...sums(half), half.settled]).toEqual([1, 35_000, 15_000, 20_000, 0, 0]);
    // The other part owed to somebody else: this part's sum, and what the invoice's is.
    await db.lenders.add({ id: 'len3', name: 'Third Payer', phone: '', createdAt: '2027-03-01T04:00:00.000Z' });
    await db.expenses.update(credit.id, { lenderId: 'len3' });
    const third = (await loadCreditors()).creditors.find((x) => x.name === 'Third Payer')!;
    const v = oweView((await loadOwe({ key: third.key }))!);
    expect(v.groups[0].rows[0].sub.at(-1)).toBe('Part of an invoice for 350.00');
    expect([v.groups[0].rows[0].part!.label, v.groups[0].rows[0].part!.total, v.tiles[0].label]).toEqual(['This part', '250.00', 'This part']);
  });

  it('one purchase with a whole receipt in its note: the message is a line; a slip names the one who got the money', async () => {
    const parts = await cat('parts');
    await db.lenders.add({ id: 'len4', name: 'Fourth Payer', phone: '', createdAt: '2027-03-01T04:00:00.000Z' });
    at('2027-03-03T10:00');
    const e = await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 30_000, vatFils: 0, method: 'credit', vendor: 'Star Spares', owedTo: { kind: 'lender' as const, id: 'len4', name: 'Fourth Payer' }, note: 'front brake pads and a hose, '.repeat(45) });
    at('2027-03-04T10:00');
    const pay = await payCredit(e.id, { amountFils: 10_000, method: 'transfer', date: '2027-03-04' });
    await addProofs({ id: pay.id, source: 'credit' }, [await photo()]);
    const d = (await loadOwe({ expenseId: e.id }))!;
    expect(fitsCaption(oweText(d))).toBe(true);
    const v = oweView(d, new Map([...d.photos.values()].flat().map((m) => [m.id, 'data:' + m.id])));
    expect(v.groups[0].rows[0].items[0].length).toBeGreaterThan(1000);
    expect(v.photos!.list.map((x) => x.sub.endsWith('Fourth Payer'))).toEqual([true]);
  });

  it('a category named in Russian only; a car with no job — «For Kia Sportage…», not a job; others paid in full are said', async () => {
    await db.expenseCategories.add({ id: 'c-ru', code: 'c_ru', nameRu: 'Краска', nameEn: '', sort: 99, active: true } as never);
    await db.vehicles.add({ id: 'v1', make: 'Kia', model: 'Sportage', plate: { emirate: 'DXB', code: 'C', number: '33333' } } as never);
    at('2027-03-03T10:00');
    const to = { vendor: 'Star Spares', method: 'credit' as const, vatFils: 0 };
    const done = await addExpense({ ...to, date: '2027-03-03', categoryId: 'c-ru', amountFils: 4_000 });
    await addExpense({ ...to, date: '2027-03-03', categoryId: 'c-ru', amountFils: 10_000, vehicleId: 'v1' });
    await payCredit(done.id, { amountFils: 4_000, method: 'cash', date: '2027-03-03' });
    const [c] = (await loadCreditors()).creditors;
    const v = oweView((await loadOwe({ key: c.key }))!);
    expect(v.groups[0].rows[0].items).toEqual(['Краска']);
    expect(v.groups[0].rows[0].sub).toEqual(['03/03/2027', 'For Kia Sportage · Dubai C 33333']);
    expect(v.settled).toBe('1 other purchase is already paid in full.');
    expect(v.tiles.map((x) => x.label)).toEqual(['Invoice total', 'Paid', 'Left to pay']);
  });

  it('the history (№148): what was bought, what was paid, what was left after each — a purchase paid off too', async () => {
    const { pump } = await purchases();
    at('2027-03-05T12:00');
    await payCredit(pump.id, { amountFils: 10_000, method: 'cash', date: '2027-03-05' });
    at('2027-03-06T12:00');
    await payCredit(pump.id, { amountFils: 6_810, method: 'transfer', date: '2027-03-06' });
    const [c] = (await loadCreditors()).creditors;
    const d = (await loadOwe({ key: c.key }))!;
    expect(d.paper.rows).toHaveLength(1);
    expect(oweView(d).history!.rows.map((r) => [r.date, r.value, r.left])).toEqual([
      ['03/03/2027', '+ 194.30', '194.30'],
      ['04/03/2027', '+ 168.10', '362.40'],
      ['05/03/2027', '− 100.00', '262.40'],
      ['06/03/2027', '− 68.10', '194.30'],
    ]);
    const { pdf } = await oweFile(d);
    await keep(pdf.blob, 'history');
    const text = (await pdfPages(pdf.blob)).join(' ');
    expect(text).toContain('Payment history');
    expect(text).toContain('Bought on credit 362.40 · paid 168.10 · left 194.30');
    // one purchase alone — its own box says its payments
    expect((await loadOwe({ expenseId: d.paper.rows[0].id }))!.ledger).toBeUndefined();
  });

  it('a long account: the message is as long as a file’s words may be, the rest are in the file', async () => {
    const parts = await cat('parts');
    for (let i = 0; i < 16; i++) {
      at(`2027-03-${String(i + 3).padStart(2, '0')}T10:00`);
      await addExpense({ date: `2027-03-${String(i + 3).padStart(2, '0')}`, categoryId: parts, amountFils: 110_500, vatFils: 0, method: 'credit', vendor: 'Al Noor Al Jadeed Auto Spare Parts Trading', note: `#5551${i}`, lines: [{ name: 'FRONT BUMPER ASSY WITH BRACKET', qty: 1 }, { name: 'CLIP', qty: 9 }] });
    }
    const [c] = (await loadCreditors()).creditors;
    const text = oweText((await loadOwe({ key: c.key }))!);
    expect(fitsCaption(text)).toBe(true);
    const n = Number(/…and (\d+) more — in the PDF/.exec(text)![1]);
    expect(text.split('\n').filter((l) => l.startsWith('• '))).toHaveLength(16 - n);
    expect(text.length).toBeGreaterThan(900);
  });

  it('two months — by month; an owed-to-nobody purchase says its shop; paid off — nothing to make', async () => {
    const parts = await cat('parts');
    const buy = async (date: string, amountFils: number, more: object) => {
      at(`${date}T10:00`);
      return addExpense({ date, categoryId: parts, amountFils, vatFils: 0, method: 'credit', ...more });
    };
    await db.lenders.add({ id: 'len2', name: 'Second Payer', phone: '', createdAt: '2027-03-01T04:00:00.000Z' });
    await buy('2027-03-10', 10_000, { owedTo: { kind: 'lender' as const, id: 'len2', name: 'Second Payer' }, note: 'hoses' });
    const april = await buy('2027-04-02', 5_000, { owedTo: { kind: 'lender' as const, id: 'len2', name: 'Second Payer' }, lines: [{ name: 'BELT', qty: 1 }] });
    const alone = await buy('2027-04-03', 7_000, {});
    const c = (await loadCreditors()).creditors.find((x) => x.name === 'Second Payer')!;
    const v = oweView((await loadOwe({ key: c.key }))!);
    expect(v.groups.map((g) => [g.title, g.left, g.rows.map((r) => r.items)])).toEqual([
      ['March 2027', '100.00', [['hoses']]],
      ['April 2027', '50.00', [['BELT']]],
    ]);
    const one = oweView((await loadOwe({ expenseId: alone.id }))!);
    expect([one.to, one.groups[0].rows[0].items]).toEqual([undefined, ['Parts']]);
    at('2027-04-04T10:00');
    await payCredit(april.id, { amountFils: 5_000, method: 'cash', date: '2027-04-04' });
    expect(await loadOwe({ expenseId: april.id })).toBeUndefined();
    expect((await loadOwe({ key: c.key }))!.paper.rows).toHaveLength(1);
  });

  it('the purchases of a period (№149): paid off or not — when, what for, how much, how it was paid; as «Платежи» say it', async () => {
    const { pump } = await purchases();
    const parts = await cat('parts');
    const to = { kind: 'lender' as const, id: 'len1', name: 'Test Payer' };
    // The prices of its positions and the VAT come to its sum: 100.00 + 2 × 20.00 + 7.00.
    at('2027-03-10T10:00');
    const priced = await addExpense({ date: '2027-03-10', categoryId: parts, amountFils: 14_700, vatFils: 700, method: 'credit', vendor: 'Star Spares', owedTo: to, note: '#4401', lines: [{ name: 'AC HOSE', qty: 1, unitFils: 10_000 }, { name: 'O-RING', qty: 2, unitFils: 2_000 }] });
    at('2027-04-02T10:00');
    await addExpense({ date: '2027-04-02', categoryId: parts, amountFils: 5_000, vatFils: 0, method: 'credit', owedTo: to, note: 'taxi' });
    const all = (await loadCreditors()).creditors[0];
    // Everything of March paid: two at once in April, the rest in March.
    at('2027-03-11T10:00');
    await payCredit(priced.id, { amountFils: 14_700, method: 'card', date: '2027-03-11' });
    at('2027-04-03T10:00');
    await paySupplier(all.credits.filter((x) => x.expense.date < '2027-04-01').map((x) => x.expense.id), { amountFils: 36_240, method: 'cash', date: '2027-04-03' });
    const march = { from: '2027-03-01', to: '2027-03-31', by: 'invoice' as const };
    const d = (await loadOwe({ key: all.key, period: march }))!;
    const v = oweView(d);
    expect([v.title, v.period, v.to!.label]).toEqual(['Purchases on credit', { label: 'Purchases of', days: '01/03/2027 – 31/03/2027' }, 'Bought on credit from']);
    expect(v.tiles.map((x) => [x.label, x.value, x.sub])).toEqual([['Bought on credit', '509.40', '3 purchases'], ['Paid', '509.40', '2 payments'], ['Left to pay', '0.00', undefined]]);
    expect(v.sum).toEqual({ label: 'Paid in full', value: '509.40 AED', good: true });
    expect(v.settled).toBeUndefined();
    const rows = v.groups[0].rows;
    expect(rows.map((r) => [r.items[0], r.left, r.state!.text, r.part!.paid.map((x) => [x.text, x.value, x.sub])])).toEqual([
      ['FRONT BRAKE PADS ×2', '194.30', 'Paid', [['Paid 03/04/2027 · Cash', '− 194.30', 'part of 362.40 paid at once for several purchases']]],
      ['OIL PUMP', '168.10', 'Paid', [['Paid 03/04/2027 · Cash', '− 168.10', 'part of 362.40 paid at once for several purchases']]],
      ['AC HOSE', '147.00', 'Paid', [['Paid 11/03/2027 · Card', '− 147.00', undefined]]],
    ]);
    expect(rows.map((r) => [r.prices, r.vat?.value])).toEqual([[undefined, undefined], [undefined, undefined], [['100.00', '40.00'], '7.00']]);
    expect(v.history!.rows.map((r) => [r.value, r.left])).toEqual([['+ 194.30', '194.30'], ['+ 168.10', '362.40'], ['+ 147.00', '509.40'], ['− 147.00', '362.40'], ['− 362.40', '0.00']]);
    expect(oweText(d).split('\n').slice(0, 4)).toEqual(['🧾 *Bought on credit: Test Payer · 01/03/2027 – 31/03/2027*', 'Bought 509.40 · paid 509.40 · left 0.00', '', expect.stringMatching(/^• 03\/03\/2027 · #5550101 .* — 194\.30 · paid$/)]);
    const f = await oweFile(d);
    await keep(f.pdf.blob, 'period');
    expect(f.pdf.filename).toBe('Purchases on credit - Test Payer - 01-03-2027 to 31-03-2027.pdf');
    const text = (await pdfPages(f.pdf.blob)).join(' ');
    for (const s of ['Purchases on credit', 'AC HOSE', 'VAT', '7.00', 'Paid in full 509.40 AED', 'Invoice #5550101 · 194.30']) expect(text).toContain(s);
    expect(text).not.toMatch(/taxi 5|Total to pay|[а-яё]/i);

    // The screen says the same, by either switch.
    for (const by of ['invoice', 'payment'] as const)
      for (const [from, to] of [['2027-03-01', '2027-03-31'], ['2027-04-01', '2027-04-30'], ['2000-01-01', '2027-04-30']]) {
        const page = await loadDebtPayments('owe', from, to, by);
        const paper = (await loadOwe({ key: all.key, period: { from, to, by } }))!;
        expect(page.bought!.map((b) => b.expense.id).sort()).toEqual(paper.paper.rows.map((r) => r.id).sort());
        expect(page.rows.every((r) => r.bought!.expense.id === r.parts[0].key && !!r.entry)).toBe(true);
        expect(page.bought!.every((b) => !!b.entry)).toBe(true);
        const o = page.owners.find((x) => x.key === all.key)!;
        if (by === 'payment') {
          expect(oweView(paper).tiles[1].sub).toBe(`${money2(o.paidFils)} in these days`);
          expect(oweText(paper).split('\n')[0]).toContain(`Paid to Test Payer: ${money2(o.paidFils)} AED`);
        } else {
          expect([money2(o.paidFils), money2(o.leftFils)]).toEqual([oweView(paper).tiles[1].value, oweView(paper).tiles[2].value]);
        }
      }
    const april = (await loadDebtPayments('owe', '2027-04-01', '2027-04-30', 'payment')).bought!;
    expect(april.map((b) => [b.what, b.number, b.shop, b.car, b.leftFils])).toEqual([
      ['OIL PUMP', '#90317', 'Moon Motors', undefined, 0],
      ['FRONT BRAKE PADS ×2 +1', '#5550101', 'Star Spares', 'Toyota Camry · Dubai A 11111', 0],
    ]);
    // By payments: a purchase paid in the period, whenever it was bought; all time — from the first of them.
    expect(oweView((await loadOwe({ key: all.key, period: { from: '2000-01-01', to: '2027-04-30', by: 'payment' } }))!).period).toEqual({ label: 'Paid towards in', days: '11/03/2027 – 30/04/2027' });
    // Still owed: said so; nothing bought in the days — no paper.
    const april2 = oweView((await loadOwe({ key: all.key, period: { from: '2027-04-01', to: '2027-04-30', by: 'invoice' } }))!);
    expect([april2.groups[0].rows[0].state, april2.sum]).toEqual([{ text: 'Not paid', good: false }, { label: 'Total to pay', value: '50.00 AED' }]);
    expect(await loadOwe({ key: all.key, period: { from: '2027-02-01', to: '2027-02-28', by: 'invoice' } })).toBeUndefined();
    expect(pump.id).toBeTruthy();
  }, 60_000);

  it('a period: one purchase paid twice over does not pay for another — what is owed is owed', async () => {
    const parts = await cat('parts');
    at('2027-03-03T10:00');
    const buy = (note: string) => addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 10_000, vatFils: 0, method: 'credit', vendor: 'Star Spares', note });
    const twice = await buy('hoses');
    await buy('belt');
    const p = await payCredit(twice.id, { amountFils: 10_000, method: 'cash', date: '2027-03-03' });
    await db.creditPayments.add({ ...p, id: 'twice' });
    const [c] = (await loadCreditors()).creditors;
    const d = (await loadOwe({ key: c.key, period: { from: '2027-03-01', to: '2027-03-31', by: 'invoice' } }))!;
    const v = oweView(d);
    expect([v.tiles.map((x) => x.value), v.sum]).toEqual([['200.00', '100.00', '100.00'], { label: 'Total to pay', value: '100.00 AED' }]);
    expect(oweText(d)).toContain('left 100.00');
  });

  it('a period: half paid at the shop — on credit is the rest, the invoice’s sum said beside it', async () => {
    const parts = await cat('parts');
    at('2027-03-03T10:00');
    await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 30_000, vatFils: 0, method: 'cash', vendor: 'Star Spares', note: '#77', parts: [{ method: 'cash', amountFils: 20_000 }, { method: 'credit', amountFils: 10_000 }] });
    const [c] = (await loadCreditors()).creditors;
    await payCredit(c.credits[0].expense.id, { amountFils: 4_000, method: 'cash', date: '2027-03-03' });
    const v = oweView((await loadOwe({ key: c.key, period: { from: '2027-03-01', to: '2027-03-31', by: 'invoice' } }))!);
    expect(v.tiles.map((x) => x.value)).toEqual(['100.00', '40.00', '60.00']);
    const [r] = v.groups[0].rows;
    expect([r.left, r.state, r.sub.at(-1), r.part!.paid.map((x) => x.value)]).toEqual(['100.00', { text: 'left 60.00', good: false }, 'Part of an invoice for 300.00 · 200.00 more paid at purchase', ['− 40.00']]);
  });
});
