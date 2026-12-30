import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { fitsCaption } from '../domain/docMessage';
import { payCredit } from './debts';
import { addExpense, addPayment } from './money';
import { loadTrailData, trailFile, trailMark, trailNoReceipt, trailText, trailView } from './moneyTrail';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* Where a money that came in went, for the owner (v1.141): an invented garage, read back from the PDF. Nothing here is the garage's. */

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
const at = (iso: string) => vi.setSystemTime(new Date(`${iso}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
let n = 0;
const photo = async () => {
  const fs = await import('node:fs');
  const from = decodeURIComponent(new URL('../../e2e/fixtures/car.jpg', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
  return new Blob([fs.readFileSync(from), new Uint8Array([++n])], { type: 'image/jpeg' });
};
/** TRAIL_OUT=<folder>: the PDFs written there, to look at (e2e/pdfpages.cjs makes pictures of them). */
async function keep(blob: Blob, name: string) {
  const dir = process.env.TRAIL_OUT;
  if (!dir) return;
  const fs = await import('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/trail-${name}.pdf`, Buffer.from(await blob.arrayBuffer()));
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
  setDb(new GarageDB(`trail-${uid()}`));
  await ensureSeed();
});

const job = (number: string, make: string, model: string, name: string) => checkIn({ plate: { emirate: 'DXB', code: 'A', number }, make, model, name, phone: `050 111 ${number.slice(0, 4)}`, docLanguage: 'en', complaint: '', arrivedNow: true });

/** A prepayment of 3,100 in cash; parts of that car, of another, fuel, an old debt paid; 640 of that car's parts still owed. */
async function garage() {
  at('2027-03-01T09:00');
  const parts = await cat('parts');
  const old = await addExpense({ date: '2027-03-01', categoryId: parts, amountFils: 26_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors', lines: [{ name: 'OIL PUMP', qty: 1 }], receipt: await photo() });
  at('2027-03-02T10:00');
  const a = await job('11111', 'Toyota', 'Camry', 'Ahmed Saleh');
  const b = await job('22222', 'Nissan', 'Patrol', 'Yusuf Karimov');
  at('2027-03-02T11:00');
  const p = await addPayment(a.id, { amountFils: 310_000, method: 'cash', kind: 'prepayment' });
  at('2027-03-02T12:00');
  await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 145_000, vatFils: 0, method: 'cash', vendor: 'Star Spares', orderId: a.id, lines: [{ name: 'FRONT BRAKE PADS', qty: 2 }, { name: 'BRAKE DISC', qty: 2 }], receipt: await photo() });
  at('2027-03-03T10:00');
  const bare = await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 38_000, vatFils: 0, method: 'cash', vendor: 'Star Spares', orderId: b.id, lines: [{ name: 'AIR FILTER', qty: 1 }] });
  await addExpense({ date: '2027-03-03', categoryId: parts, amountFils: 64_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors', orderId: a.id, lines: [{ name: 'RADIATOR', qty: 1 }], receipt: await photo() });
  at('2027-03-04T10:00');
  await payCredit(old.id, { amountFils: 26_000, method: 'cash', date: '2027-03-04' });
  at('2027-03-05T10:00');
  return { a, b, p, bare };
}

describe('where a money went — the owner’s PDF', () => {
  it('the plus, each minus with what is left, this car’s debt, every receipt — in English', async () => {
    const { a, b, p, bare } = await garage();
    const d = (await loadTrailData({ source: 'payment', id: p.id }))!;
    expect([d.trail.outFils, d.trail.leftFils, d.trail.unpaidFils]).toEqual([209_000, 101_000, 64_000]);
    expect(trailNoReceipt(d).map((e) => e.id)).toEqual([bare.id]);
    expect(trailText(d).split('\n')).toEqual([
      '💵 *Received 3,100.00 AED · 02/03/2027*',
      `№${a.number} · Toyota Camry · Dubai A 11111 · Ahmed Saleh`,
      '',
      'Paid out by 05/03/2027: 2,090.00',
      '• This car — 1,450.00',
      '• Other cars — 380.00',
      '• Debts paid — 260.00',
      '*Left in cash: 1,010.00*',
      '',
      '⚠️ Still not paid for this car (bought on credit): 640.00',
      '',
      'Every step with its receipt — in the PDF.',
    ]);
    const f = await trailFile(d);
    await keep(f.pdf.blob, 'cash');
    expect(f.missing).toBe(0);
    expect(f.pdf.filename).toMatch(/^Where the money went - 3,?100\.00 - 02-03-2027.*\.pdf$/);
    const pages = await pdfPages(f.pdf.blob);
    const text = pages.join(' ');
    for (const s of ['+ 3,100.00 AED', '− 2,090.00', 'Left in cash now', '1,010.00', 'Still not paid for this car', '640.00', 'RADIATOR', 'FRONT BRAKE PADS', '1,650.00', '1,270.00', 'Debt paid · Moon Motors', 'Debts paid', `№${b.number} · Nissan Patrol`, 'This car', 'Receipts and invoices']) expect(text).toContain(s);
    expect(text).not.toMatch(/[а-яё]|no receipt|moneyTrail\./i);
    // three photos, a page each: the purchase, the old debt's invoice, what is still owed
    expect(pages.filter((x) => x.includes('Receipts and invoices')).length).toBeGreaterThanOrEqual(1);
    const v = trailView(d, new Map([...d.photos.values()].flat().map((m) => [m.id, 'data:' + m.id])));
    expect(v.photos!.list).toHaveLength(3);
    expect(v.math).toBeUndefined();
  }, 60_000);

  it('up to a day before now: what was there then', async () => {
    const { p } = await garage();
    const d = (await loadTrailData({ source: 'payment', id: p.id }, '2027-03-02'))!;
    const v = trailView(d);
    expect([d.trail.leftFils, v.till, v.end.title]).toEqual([165_000, '02/03/2027', 'Left in cash on 02/03/2027']);
  });

  it('by card: said that it is not the bank’s balance; the money right after — nothing went', async () => {
    const a = await job('33333', 'Kia', 'Sportage', 'Test Client');
    at('2027-03-02T11:00');
    const p = await addPayment(a.id, { amountFils: 50_000, method: 'card', kind: 'prepayment' });
    const d = (await loadTrailData({ source: 'payment', id: p.id }))!;
    const v = trailView(d);
    expect([v.nothing, v.tiles[2].value, v.where, v.unpaid]).toEqual(['Nothing was paid out after it.', '500.00', undefined, undefined]);
    expect(v.footer).toContain('not the bank balance');
    const f = await trailFile(d);
    await keep(f.pdf.blob, 'card');
    expect(await pdfPages(f.pdf.blob)).toHaveLength(1);
  }, 60_000);

  it('a purchase paid in two ways: its receipt kept with the other part is this line’s; the whole sum is said', async () => {
    const a = await job('44444', 'Kia', 'Rio', 'Test Client');
    const p = await addPayment(a.id, { amountFils: 90_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T12:00');
    await addExpense({ date: '2027-03-02', categoryId: await cat('parts'), amountFils: 30_000, vatFils: 0, method: 'card', vendor: 'Star Spares', orderId: a.id, receipt: await photo(), parts: [{ method: 'card', amountFils: 20_000 }, { method: 'cash', amountFils: 10_000 }] });
    const d = (await loadTrailData({ source: 'payment', id: p.id }))!;
    expect([d.trail.outFils, trailNoReceipt(d).length]).toEqual([10_000, 0]);
    expect(trailView(d).days[0].rows[0].sub).toContain('Part of a purchase for 300.00');
  });

  it('the message adds up by itself: what was before, what came besides; by card — not the bank’s balance', async () => {
    await db.settings.update('main', { cashStartFils: 70_000 });
    const a = await job('55555', 'Kia', 'Rio', 'Test Client');
    const p = await addPayment(a.id, { amountFils: 90_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T12:00');
    await addPayment(a.id, { amountFils: 5_000, method: 'cash', kind: 'prepayment' });
    const text = trailText((await loadTrailData({ source: 'payment', id: p.id }))!);
    for (const s of ['In cash before: 700.00', 'Other money in since: + 50.00', '*Left in cash: 1,650.00*']) expect(text).toContain(s);
    const c = await addPayment(a.id, { amountFils: 10_000, method: 'card', kind: 'prepayment' });
    expect(trailText((await loadTrailData({ source: 'payment', id: c.id }))!)).toContain('not the bank balance');
  });

  it('the invoice: paid, closed without payment, settled with the owner — each as it is; not on a day before it', async () => {
    const a = await job('66666', 'Kia', 'Rio', 'Test Client');
    const p = await addPayment(a.id, { amountFils: 90_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-04T10:00');
    await db.invoices.add({ id: 'inv', number: 'T-1', type: 'tax', status: 'issued', orderId: a.id, issuedAt: '2027-03-04T06:00:00.000Z', totalFils: 250_000, subtotalFils: 250_000, vatFils: 0, lines: [] } as never);
    const said = async (till?: string) => trailView((await loadTrailData({ source: 'payment', id: p.id }, till))!).received.sub.find((s) => s.startsWith('Invoice'));
    expect(await said()).toBe('Invoice T-1 · 2,500.00 · the customer still has to pay 1,600.00');
    expect(await said('2027-03-03')).toBeUndefined();
    await db.orders.update(a.id, { waived: { at: '2027-03-04T07:00:00.000Z', fils: 160_000 } });
    expect(await said()).toBe('Invoice T-1 · 2,500.00 · closed without payment of 1,600.00');
    await db.orders.update(a.id, { waived: { at: '2027-03-04T07:00:00.000Z', fils: 160_000, via: 'owner' } });
    expect(await said()).toBe('Invoice T-1 · 2,500.00 · 1,600.00 of it settled with the owner');
    await db.payments.update(p.id, { amountFils: 250_000 });
    expect(await said()).toBe('Invoice T-1 · 2,500.00 · paid in full');
  });

  it('a debt paid at once: what went to each job and to the invoices from before the app — no one job’s invoice', async () => {
    const a = await job('77777', 'Kia', 'Rio', 'Test Client');
    const o = (await db.orders.get(a.id))!;
    await db.incomes.add({ id: 'inc', category: 'debt', method: 'cash', amountFils: 500_000, date: '2027-03-01', at: '2027-03-01T06:00:00.000Z', createdAt: '2027-03-01T06:00:00.000Z', customerId: o.customerId, historyParts: [{ invoiceId: 'h1', amountFils: 470_000 }] } as never);
    await db.payments.add({ id: 'pp', orderId: a.id, customerId: o.customerId, kind: 'payment', method: 'cash', amountFils: 30_000, receivedAt: '2027-03-01T06:00:00.000Z', receiptNumber: '', incomeId: 'inc' } as never);
    const d = (await loadTrailData({ source: 'income', id: 'inc' }))!;
    expect(d.invoice).toBeUndefined();
    expect(trailView(d).received.sub).toContain(`For: №${a.number} 300.00; older invoices 4,700.00`);
    expect(trailText(d)).toContain('older invoices 4,700.00');
    // Paid over the debt: the rest is said, not taken for the job's.
    await db.incomes.update('inc', { historyParts: undefined });
    const over = (await loadTrailData({ source: 'income', id: 'inc' }))!;
    expect([over.invoice, trailView(over).received.sub.includes(`For: №${a.number} 300.00; more than was owed 4,700.00`)]).toEqual([undefined, true]);
  });

  it('a debt paid for a long paper: its first positions, not a wall of text; the mark changes only with what is said', async () => {
    const a = await job('88888', 'Kia', 'Rio', 'Test Client');
    const buy = await addExpense({ date: '2027-03-01', categoryId: await cat('parts'), amountFils: 60_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors', orderId: a.id, lines: Array.from({ length: 60 }, (_, i) => ({ name: `SUSPENSION BUSHING FRONT LOWER CONTROL ARM ${i + 1}`, qty: 1 })) });
    const p = await addPayment(a.id, { amountFils: 90_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T12:00');
    await payCredit(buy.id, { amountFils: 60_000, method: 'cash', date: '2027-03-02' });
    const read = async () => (await loadTrailData({ source: 'payment', id: p.id }))!;
    const d = await read();
    const sub = trailView(d).days[0].rows[0].sub.join(' ');
    expect(sub).toContain('(+56)');
    expect(sub.length).toBeLessThan(400);
    expect(trailMark(await read())).toBe(trailMark(d));
    // A note of the payment's own stays, whatever it names.
    const c = (await db.creditPayments.toArray())[0];
    await db.creditPayments.update(c.id, { note: 'first part, SUSPENSION BUSHING FRONT LOWER CONTROL ARM 1' });
    expect(trailView(await read()).days[0].rows[0].sub.join(' ')).toContain('first part, SUSPENSION');
    await db.creditPayments.update(c.id, { note: undefined });
    await addPayment(a.id, { amountFils: 1_000, method: 'cash', kind: 'prepayment' });
    expect(trailMark(await read())).not.toBe(trailMark(d));
  });

  it('a year of lines: the file is made in seconds, every line in it, the pages counted through', async () => {
    const { p } = await garage();
    const v = trailView((await loadTrailData({ source: 'payment', id: p.id }))!);
    const row = v.days[0].rows[0];
    const long = { ...v, days: Array.from({ length: 50 }, (_, k) => ({ day: `Day ${k}`, rows: Array.from({ length: 9 }, (_, i) => ({ ...row, title: `Line ${k * 9 + i}.` })) })) };
    const started = performance.now();
    const { renderMoneyTrail } = await import('../pdf/moneyTrail');
    const pages = await pdfPages(await renderMoneyTrail(long));
    expect(performance.now() - started).toBeLessThan(20_000);
    const text = pages.join(' ');
    expect(Array.from({ length: 450 }, (_, i) => i).filter((i) => !text.includes(`Line ${i}.`))).toEqual([]);
    expect(pages.at(-1)).toContain(`page ${pages.length} of ${pages.length}`);
    expect(pages.filter((x) => x.length < 200)).toEqual([]);
  }, 60_000);

  it('a long list: the message still fits the file’s words', async () => {
    const { p } = await garage();
    const d = (await loadTrailData({ source: 'payment', id: p.id }))!;
    expect(fitsCaption(trailText(d))).toBe(true);
    expect(await loadTrailData({ source: 'payment', id: 'none' })).toBeUndefined();
  });
});
