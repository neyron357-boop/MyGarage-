import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { removeEntry } from './entries';
import { dayToSummarize } from './dailySummary';
import { dayChecks, dayReportFile, dayText, dayView, loadDay, loadDayPictures } from './dayReport';
import { addItem } from './estimate';
import { approveAll, closeUnpaid, leaveOnDebt, refuseAll } from './flow';
import { addIncome, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, closeCashDay, paySalary, quickInvoice, setClosingReason } from './money';
import { addDebtPayment, payCredit } from './debts';
import { changeStage, checkIn, loadOrderBundle } from './orders';
import { bundleAmountDue } from './orders';
import { ensureSeed } from './seed';

/*
 * The day's money for the owner (v1.90; v1.90.1 — the money as it went, in English, with the receipts), made of a whole invented day
 * typed the way the manager types it — cars taken in, invoiced, paid in cash, part by card and left on a signed debt, let go; a
 * receipt photographed, a card expense without one, an advance in cash without the employee's signature, cash handed to the owner,
 * the count 20.00 short — and read back from its PDF. Nothing here is the garage's (the receipt's photo — the e2e's car picture).
 */

// In the app the fonts are bundled files (Vite "?url"); here they are read from disk.
const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

/** The text of a PDF, as one string (pdf.js, its Node build). */
async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ').replace(/\s+/g, ' ');
}

const DAY = '2027-03-10';
const at = (hhmm: string, day = DAY) => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
const signature = () => new Blob(['sig'], { type: 'image/png' });
/** A real JPEG (the e2e's invented car picture) — the receipt's photo the PDF puts in. */
const photo = async () => {
  const fs = await import('node:fs');
  const at = decodeURIComponent(new URL('../../e2e/fixtures/car.jpg', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
  return new Blob([fs.readFileSync(at)], { type: 'image/jpeg' });
};
/** DAYREPORT_OUT=<folder>: the PDFs written there, to look at (e2e/pdfpages.cjs makes pictures of them). */
async function keep(blob: Blob, name: string) {
  const dir = process.env.DAYREPORT_OUT;
  if (!dir) return;
  const fs = await import('node:fs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/day-${name}.pdf`, Buffer.from(await blob.arrayBuffer()));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  // Each test types the same invented day again: the app's clock only goes forward (nowIso), told to forget.
  forgetLastNow();
  at('07:00', '2027-03-09');
  db.close();
  setDb(new GarageDB(`dayreport-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

async function car(plate: string, make: string, model: string, name: string, phone: string) {
  return checkIn({ plate: { emirate: 'DXB', code: 'A', number: plate }, make, model, name, phone, docLanguage: 'en', complaint: '', arrivedNow: true });
}

/** The day, typed hour by hour. */
async function aDay() {
  at('09:00');
  const a = await car('11111', 'Toyota', 'Camry', 'Ahmed Saleh', '050 111 2233');
  await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE SERVICE', unitPriceFils: 30_000 });
  await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 20_000, costPriceFils: 12_000 });
  await approveAll(a.id);
  at('10:00');
  await quickInvoice(a.id);
  const dueA = bundleAmountDue((await loadOrderBundle(a.id))!);
  await addPayment(a.id, { kind: 'payment', method: 'cash', amountFils: dueA });
  at('10:30');
  await changeStage(a.id, 'closed');

  at('11:00');
  const b = await car('22222', 'Nissan', 'Patrol', 'Omar Haddad', '050 222 3344');
  await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'GEARBOX OVERHAUL', unitPriceFils: 120_000 });
  await approveAll(b.id);
  at('12:00');
  await quickInvoice(b.id);
  await addPayment(b.id, { kind: 'payment', method: 'card', amountFils: 20_000 });
  at('12:30');
  await leaveOnDebt(b.id, { amountFils: bundleAmountDue((await loadOrderBundle(b.id))!), dueDate: '2027-03-15', signature: signature() });

  at('13:00');
  const c = await car('33333', 'Kia', 'Sportage', 'Yusuf Karimov', '050 333 4455');
  await addItem(c.id, { kind: 'labor', block: 'A', titleEn: 'DIAGNOSTICS', unitPriceFils: 10_000 });
  await approveAll(c.id);
  await quickInvoice(c.id);
  at('13:30');
  await closeUnpaid(c.id);

  at('14:00');
  await addExpense({
    date: DAY,
    categoryId: await cat('parts'),
    amountFils: 12_600,
    vatFils: 600,
    method: 'cash',
    vendor: 'Star Spares',
    orderId: a.id,
    receipt: await photo(),
    lines: [{ name: 'FRONT BRAKE PADS', qty: 1 }],
  });
  at('15:00');
  await addExpense({ date: DAY, categoryId: await cat('rent'), amountFils: 15_000, vatFils: 0, method: 'card', vendor: 'Office' });
  at('16:00');
  await db.employees.add({ id: 'emp1', name: 'Rustam', role: 'mechanic', monthlySalaryFils: 300_000, active: true });
  await paySalary({ employeeId: 'emp1', month: '2027-03', kind: 'advance', amountFils: 30_000, method: 'cash' });
  at('17:00');
  await addIncome({ category: 'sales', amountFils: 5_000, method: 'transfer', note: 'wiper blades' });
  at('19:00');
  await addCashMovement({ direction: 'out', amountFils: 40_000, reason: 'collection', note: 'to the owner' });
  at('21:00');
  // 1,000.00 in the morning + the cash payment − the parts − the advance − the owner's 400.00, counted 20.00 short.
  const expected = 100_000 + dueA - 12_600 - 30_000 - 40_000;
  await closeCashDay(expected - 2_000, 'not found');
  at('21:10');
  return { a, b, c, dueA, expected };
}

describe('the day’s money for the owner, from the records (v1.90.1)', () => {
  it('the cash box, the ways, the day’s money in its order and the jobs — as the books have them', async () => {
    const { dueA, expected } = await aDay();
    const { r } = await loadDay(DAY);
    expect(r.cash).toMatchObject({ start: 100_000, inFils: dueA, handedFils: 40_000, diffFils: -2_000, end: expected - 2_000 });
    expect(r.money.in).toMatchObject({ cash: dueA, card: 20_000, transfer: 5_000 });
    expect(r.money.out).toMatchObject({ cash: 12_600 + 30_000 + 40_000, card: 15_000 });
    // As it went: paid at 10:00, the card at 12:00, …, the owner's 400.00 at 19:00, the count at 21:00.
    expect(r.moves.map((x) => [x.time, x.e.source])).toEqual([
      ['10:00', 'payment'],
      ['12:00', 'payment'],
      ['14:00', 'expense'],
      ['15:00', 'expense'],
      ['16:00', 'expense'],
      ['17:00', 'income'],
      ['19:00', 'movement'],
      ['21:00', 'closing'],
    ]);
    expect(r.moves.at(-1)!.e.cashAfter).toBe(r.cash.end);
    expect(r.jobs.map((j) => j.how)).toEqual(['paid', 'debt', 'waived']);
    expect(r.jobs[1].debtDue).toBe('2027-03-15');
    expect(r.debts.customersFils).toBe(r.jobs[1].dueFils);
  });

  it('the PDF — English, the money as it went, the details below, the receipt’s photo in it', async () => {
    await aDay();
    const { pdf, text } = await dayReportFile(DAY);
    await keep(pdf.blob, 'en');
    expect(pdf.filename).toBe('Day report 10-03-2027.pdf');
    const words = await pdfText(pdf.blob);
    for (const w of [
      'Daily cash report',
      '10/03/2027',
      'Wednesday',
      'Cash in hand',
      'Card',
      'Transfer',
      'Money movement',
      'Cash at the start of the day',
      'Job payment',
      '№350 · Toyota Camry',
      'paid in full',
      'Parts · Star Spares',
      'FRONT BRAKE PADS',
      'Advance · Rustam',
      'Cash handed to the owner',
      'Cash count',
      'short 20.00',
      'reason: “not found”',
      'Cash at the end of the day',
      'Details',
      'Invoices and cars handed over today',
      'On credit till 15/03',
      'No charge (closed without payment)',
      'Customers owe us',
      'Receipts and photos',
      'All amounts in AED, VAT included',
    ])
      expect(words, w).toContain(w);
    // No block of notes, no profit, no Russian.
    // v1.97: nothing the owner would ask about by itself — no «without his signature», no «let go unpaid», no «to owner/bank».
    for (const w of ['Please note', 'profit', 'Отчёт', 'without his signature', 'Let go unpaid', 'owner/bank']) expect(words, w).not.toContain(w);
    // The receipt's photo: put in once (its preview and its page are one picture), at the size it is kept.
    const bytes = new Uint8Array(await pdf.blob.arrayBuffer());
    const raw = new TextDecoder('latin1').decode(bytes);
    expect(raw.match(/\/Width 800\s+\/Height 600\b/g)?.length).toBe(1);
    // The message: the cash in hand, what came by each way, in and out — English.
    const lines = text.split('\n');
    expect(lines[0]).toBe('📊 *Day report · 10/03/2027*');
    expect(lines[1]).toMatch(/^💵 Cash in hand: [\d,.]+ — counted, short 20\.00 \(reason: not found\)$/);
    expect(text).toContain('💳 Card: + 200.00 · − 150.00');
    expect(text).toContain('🏦 Transfer: + 50.00');
    expect(lines.at(-1)).toBe('Receipts and every detail — in the PDF; all the money — in the Excel table.');
    // v1.97: the count's reason at once; what came in and what went out, line by line.
    expect(text).toContain('reason: not found');
    expect(text).toContain('*Received*');
    expect(text).toContain('*Paid out*');
  }, 60_000);

  it('v1.97: what the owner would ask about is found before sending — the manager’s checks', async () => {
    await aDay();
    const d = await loadDay(DAY);
    const checks = await dayChecks(d, 'en');
    const keys = checks.map((c) => c.key.split(' ')[0]);
    // The card rent has no receipt photo, Rustam's cash advance is not signed, №352 was closed without payment; the parts
    // receipt is photographed and the short count has its reason — no check for them.
    expect(keys.filter((k) => k === 'receipt')).toHaveLength(1);
    expect(checks.find((c) => c.key.startsWith('receipt'))!).toMatchObject({ kind: 'receipt', what: expect.stringContaining('Rent'), sum: '150.00', say: 'no receipt photo' });
    expect(keys).toContain('sign');
    expect(keys).toContain('free');
    expect(keys).not.toContain('reason');
    expect(keys).not.toContain('count');
    expect(checks.every((c) => c.key.startsWith('free') || !!c.entry)).toBe(true);
    // v1.146: the job let go — its line of the message begun, in the owner's English whatever the manager reads.
    expect((await dayChecks(d, 'ru')).find((c) => c.kind === 'free')!.lead).toMatch(/^№\d+ .+ — no charge:$/);
  });

  it('v1.146: the cash not counted leads to the count; counted the next morning — nothing left to count; a day moved after it — its reason', async () => {
    at('10:00');
    await addCashMovement({ direction: 'in', amountFils: 50_000, reason: 'other', note: 'Demo' });
    const only = async (day = DAY) => (await dayChecks(await loadDay(day), 'ru')).filter((c) => c.kind === 'count' || c.kind === 'reason');
    expect(await only()).toMatchObject([{ kind: 'count', what: 'Касса', sum: '1,500.00', say: 'ещё не пересчитана' }]);
    // The next morning, no cash of that day yet: the count is yesterday's (v1.153) — neither day has it to count.
    const NEXT = '2027-03-11';
    at('09:00', NEXT);
    const y = await closeCashDay(150_000);
    expect(y.date).toBe(DAY);
    expect(await only()).toEqual([]);
    expect(await only(NEXT)).toEqual([]);
    await removeEntry({ source: 'closing', id: y.id });
    expect(await only()).toHaveLength(1);
    // Cash came that morning before the count: the count is today's, yesterday's money is in it.
    await addCashMovement({ direction: 'in', amountFils: 1_000, reason: 'other', note: 'Demo' });
    const c = await closeCashDay(151_000);
    expect(c.date).toBe(NEXT);
    expect(await only()).toEqual([]);
    expect(await only(NEXT)).toEqual([]);
    // It matched — and an expense of that day typed after it moved it: a difference with no words.
    await db.cashClosings.update(c.id, { expectedFils: 152_000, cashInFils: 52_000, diffFils: -1_000 });
    const [r] = await only(NEXT);
    expect(r).toMatchObject({ kind: 'reason', what: 'Недостача', sum: '10.00', closingId: c.id });
    expect(await setClosingReason(c.id, ' Demo change ')).toBeUndefined();
    expect(await only(NEXT)).toEqual([]);
    expect(dayText(await loadDay(NEXT))).toContain('(reason: Demo change)');
    // «Отменить» — as it was.
    expect(await setClosingReason(c.id, undefined)).toBe('Demo change');
    expect(await only(NEXT)).toHaveLength(1);
  });

  it('the lines and the tiles add up; the receipt is the parts expense’s photo, numbered', async () => {
    const { dueA, expected } = await aDay();
    const d = await loadDay(DAY);
    const pics = await loadDayPictures(d);
    expect([...pics.values()].map((l) => l.length)).toEqual([1]);
    const v = dayView(d, 'en', undefined, pics);
    const fmt = (f: number) => (f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(v.tiles.map((t) => [t.way, t.value])).toEqual([
      ['cash', fmt(expected - 2_000)],
      ['card', `+ ${fmt(20_000)}`],
      ['transfer', `+ ${fmt(5_000)}`],
    ]);
    expect(v.totals.map((t) => t.value)).toEqual([`+ ${fmt(dueA + 25_000)}`, `− ${fmt(12_600 + 15_000 + 30_000 + 40_000)}`]);
    // The day's start, its eight lines, its end; the cash after each cash line.
    const rows = v.moves.rows;
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ edge: true, cash: fmt(100_000) });
    expect(rows[1]).toMatchObject({ way: 'cash', amount: `+ ${fmt(dueA)}`, cash: fmt(100_000 + dueA) });
    expect(rows[2]).toMatchObject({ way: 'card', amount: `+ ${fmt(20_000)}` });
    expect(rows[2].cash).toBeUndefined();
    expect(rows[3]).toMatchObject({ way: 'cash', title: 'Parts · Star Spares', cash: fmt(100_000 + dueA - 12_600) });
    expect(rows[3].pics.map((p) => p.n)).toEqual([1]);
    expect(rows.at(-1)).toMatchObject({ edge: true, cash: fmt(expected - 2_000) });
    expect(v.photos?.list.map((p) => [p.n, p.title])).toEqual([[1, 'Parts · Star Spares']]);
    // The message — the same day, made before the PDF (the sheet shows it at once).
    expect(dayText(d)).toContain('short 20.00');
    // The sheet says the same in the manager's language.
    expect(dayView(d, 'ru').tiles.map((t) => t.label)).toEqual(['В кассе', 'Карта', 'Перевод']);
  });

  it('a quiet day: the cash as it was, nothing came or went', async () => {
    at('10:00', '2027-03-11');
    const { r } = await loadDay('2027-03-11');
    expect(r.moves).toEqual([]);
    const words = await pdfText((await dayReportFile('2027-03-11')).pdf.blob);
    expect(words).toContain('No money came in or went out');
    expect(words).toContain('not counted');
    expect(words).not.toContain('Invoices and cars handed over today');
    expect(words).not.toContain('Receipts and photos');
  }, 60_000);

  it('v1.100.1 (note #97): a car refused by the customer and gone, no money taken — not in the owner’s report, not «Paid»', async () => {
    at('10:00', '2027-03-11');
    const d = await car('44444', 'Mitsubishi', 'Pajero', 'Sami Nader', '050 444 5566');
    await addItem(d.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 90_000 });
    at('11:00', '2027-03-11');
    expect(await refuseAll(d.id)).toBe('closed');
    const { r } = await loadDay('2027-03-11');
    expect(r.jobs).toEqual([]);
    const words = await pdfText((await dayReportFile('2027-03-11')).pdf.blob);
    expect(words).not.toContain('Invoices and cars handed over today');
    expect(words).not.toContain('Pajero');
  }, 60_000);
});

describe('the evening’s summary: when it is prepared (v1.90)', () => {
  it('after 20:00 once the cash is counted, from 22:00 anyway; in the morning — yesterday, if not prepared', async () => {
    at('20:30');
    expect(await dayToSummarize(new Date(`${DAY}T20:30:00+04:00`).toISOString(), '')).toBeUndefined();
    expect(await dayToSummarize(new Date(`${DAY}T22:05:00+04:00`).toISOString(), '')).toBe(DAY);
    await closeCashDay(100_000);
    expect(await dayToSummarize(new Date(`${DAY}T20:30:00+04:00`).toISOString(), '')).toBe(DAY);
    expect(await dayToSummarize(new Date(`${DAY}T20:30:00+04:00`).toISOString(), DAY)).toBeUndefined();
    // The next morning: yesterday, when nobody prepared it; at noon — no more.
    expect(await dayToSummarize(new Date('2027-03-11T08:00:00+04:00').toISOString(), '2027-03-09')).toBe(DAY);
    expect(await dayToSummarize(new Date('2027-03-11T08:00:00+04:00').toISOString(), DAY)).toBeUndefined();
    expect(await dayToSummarize(new Date('2027-03-11T13:00:00+04:00').toISOString(), '2027-03-09')).toBeUndefined();
  });
});

describe('v1.111 (the owner’s note №127): the shop and the one the garage owes', () => {
  it('bought at one shop, paid for by another — the shop in the title, the payer said owed; the shop itself owed — said once', async () => {
    at('09:00');
    for (const [id, name] of [['shop', 'Star Spares'], ['payer', 'AHMAD']]) await db.suppliers.add({ id, name, createdAt: '2027-01-01T00:00:00.000Z' });
    const buy = (x: Partial<Parameters<typeof addExpense>[0]>) => cat('parts').then((categoryId) => addExpense({ date: DAY, categoryId, amountFils: 50_000, vatFils: 0, method: 'credit', vendor: 'Star Spares', supplierId: 'shop', ...x }));
    await buy({ note: 'RADIATOR', owedTo: { kind: 'supplier', id: 'payer', name: 'AHMAD' } });
    at('10:00');
    await buy({ amountFils: 7_000 });
    const v = dayView(await loadDay(DAY), 'en', '2027-03-10T17:10:00.000Z', new Map());
    expect(v.credits!.rows.map((r) => [r.title, r.sub.join(' | ')])).toEqual([
      ['Parts · Star Spares', 'owed to AHMAD · RADIATOR'],
      ['Parts · Star Spares', ''],
    ]);
  });
});

describe('v1.93: a debt taken and paid off the same day', () => {
  it('v1.171: left owing — as it was when the day was over, whatever came later; no promise signed', async () => {
    at('10:00');
    const b = await car('44444', 'Nissan', 'Sunny', 'Musa Khan', '050 444 5566');
    await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20_000 });
    await approveAll(b.id);
    await quickInvoice(b.id);
    await db.orders.update(b.id, { stage: 'delivered', deliveredAt: new Date().toISOString() });
    const due = bundleAmountDue((await loadOrderBundle(b.id))!);
    expect((await loadDay(DAY)).r.debts.newLeftFils).toBe(due);
    vi.setSystemTime(new Date(Date.now() + 3 * 86_400_000));
    await addDebtPayment({ amountFils: due, method: 'cash', customerId: (await db.orders.get(b.id))!.customerId, orderId: b.id });
    expect((await loadDay(DAY)).r.debts.newLeftFils).toBe(due);
  });
  it('bought on credit and paid off today: both said, the money once, the cash as it is; a car left on credit and paid back today too', async () => {
    at('09:00');
    const e = await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 50_000, vatFils: 0, method: 'credit', vendor: 'Star Spares' });
    at('15:00');
    await payCredit(e.id, { amountFils: 50_000, method: 'cash' });
    at('16:00');
    const b = await car('44444', 'Nissan', 'Sunny', 'Musa Khan', '050 444 5566');
    await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 20_000 });
    await approveAll(b.id);
    await quickInvoice(b.id);
    const due = bundleAmountDue((await loadOrderBundle(b.id))!);
    await leaveOnDebt(b.id, { amountFils: due, dueDate: '2027-03-15', signature: signature() });
    at('18:00');
    await addDebtPayment({ amountFils: due, method: 'cash', customerId: (await db.orders.get(b.id))!.customerId, orderId: b.id });
    at('21:00');
    const d = await loadDay(DAY);
    const r = d.r;
    // The purchase on credit: one line of its own, no money moved; its payment — the money out, once.
    expect(r.credits).toHaveLength(1);
    expect(r.credits[0].credit).toEqual({ paidTodayFils: 50_000, leftFils: 0 });
    const pay = r.moves.find((x) => x.e.source === 'credit')!;
    expect(pay.paysToday).toBe(true);
    expect(r.money.outFils).toBe(50_000);
    expect(r.money.creditFils).toBe(50_000);
    expect(r.cash.end).toBe(100_000 - 50_000 + due);
    expect([r.debts.takenFils, r.debts.paidOffFils, r.debts.takenPaidFils, r.debts.takenLeftFils]).toEqual([50_000, 50_000, 50_000, 0]);
    // The car left on credit and paid back: the debt and its payment, the job paid.
    const job = r.jobs.find((j) => j.order.id === b.id)!;
    expect(job.how).toBe('paid');
    expect(job.debtToday).toEqual({ fils: due, leftFils: 0 });
    expect([job.dayLeftFils, r.debts.newLeftFils]).toEqual([0, 0]);
    expect([r.debts.newFils, r.debts.newCount, r.debts.newPaidFils, r.debts.paidFils]).toEqual([due, 1, due, due]);

    const v = dayView(d, 'en', '2027-03-10T17:10:00.000Z', new Map());
    const credit = v.credits!.rows[0];
    expect(credit.amount).toBe('500.00');
    expect(credit.flag?.text).toBe('Paid off today');
    expect(credit.sub.join(' ')).toContain('Taken 500.00 · paid off today 500.00 · left 0.00');
    expect(v.moves.rows.find((x) => x.sub.includes('Pays off the purchase on credit made today'))).toBeTruthy();
    const weOwe = v.debts.boxes[1].lines.map((l) => `${l.text} ${l.value}`);
    expect(weOwe).toEqual(['Bought on credit today + 500.00', 'Paid off today − 500.00', 'Left of today’s credit — paid off 0.00']);
    expect(v.debts.boxes[0].lines[0].text).toMatch(/^Left on credit today and paid back today: №\d+ · Nissan Sunny/);
    expect(v.jobs!.rows.find((j) => j.car.includes('Sunny'))!.status).toBe('On credit · paid back today');
    expect(dayText(d)).toContain('🧾 On credit today 500.00 · paid off the same day ✅');

    const pdf = await pdfText((await dayReportFile(DAY, d)).pdf.blob);
    await keep((await dayReportFile(DAY, d)).pdf.blob, 'same-day-debt');
    expect(pdf).toContain('Taken 500.00 · paid off today 500.00 · left 0.00');
    expect(pdf).toContain('Paid off today');
  });
});
