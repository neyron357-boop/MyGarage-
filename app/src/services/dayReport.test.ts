import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { dayToSummarize } from './dailySummary';
import { dayReportFile, dayText, dayView, loadDay } from './dayReport';
import { addItem } from './estimate';
import { approveAll, closeUnpaid, leaveOnDebt } from './flow';
import { addIncome, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, closeCashDay, paySalary, quickInvoice } from './money';
import { changeStage, checkIn, loadOrderBundle } from './orders';
import { bundleAmountDue } from './orders';
import { ensureSeed } from './seed';

/*
 * The day's money for the owner (v1.90), made of a whole invented day typed the way the manager types it — cars taken in, invoiced,
 * paid in cash, part by card and left on a signed debt, let go; a receipt photographed, a card expense without one, an advance in
 * cash without the employee's signature, cash handed to the owner, the count 20.00 short — and read back from its PDF, in Russian
 * and in English. Nothing here is the garage's.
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
  await addExpense({ date: DAY, categoryId: await cat('parts'), amountFils: 12_600, vatFils: 600, method: 'cash', vendor: 'Star Spares', orderId: a.id, receipt: new Blob(['jpg'], { type: 'image/jpeg' }), lines: [{ name: 'FRONT BRAKE PADS', qty: 1 }] });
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

describe('the day’s money for the owner, from the records (v1.90)', () => {
  it('the cash box, the ways, the jobs and what not to miss — as the books have them', async () => {
    const { dueA, expected } = await aDay();
    const { r } = await loadDay(DAY);
    expect(r.cash).toMatchObject({ start: 100_000, inFils: dueA, handedFils: 40_000, diffFils: -2_000, end: expected - 2_000 });
    expect(r.money.in).toMatchObject({ cash: dueA, card: 20_000, transfer: 5_000 });
    expect(r.money.out).toMatchObject({ cash: 12_600 + 30_000 + 40_000, card: 15_000 });
    expect(r.jobs.map((j) => j.how)).toEqual(['paid', 'debt', 'waived']);
    expect(r.jobs[1].debtDue).toBe('2027-03-15');
    // The parts expense of job A: its profit is the invoice less them.
    expect(r.jobs[0].profit.parts).toBe(12_600);
    expect(r.attention.map((a) => a.kind)).toEqual(['short', 'unsigned', 'noPhoto', 'waived', 'debtOut']);
    expect(r.cars).toMatchObject({ in: 3, out: 3 });
    expect(r.debts.customersFils).toBe(r.jobs[1].dueFils);
  });

  it('the PDF says it all in the owner’s words — Russian', async () => {
    await aDay();
    const { pdf, text } = await dayReportFile(DAY, 'ru');
    expect(pdf.filename).toBe('Отчёт дня 10-03-2027.pdf');
    const words = await pdfText(pdf.blob);
    for (const w of [
      'Денежный отчёт за день',
      '10/03/2027',
      'Среда',
      'Обратите внимание',
      'Недостача при пересчёте кассы: 20.00',
      'причина: «not found»',
      '1 выплата сотруднику наличными без его подписи — 300.00',
      '1 расход без фото чека — 150.00',
      '1 машина выдана без оплаты',
      '1 машина выдана в долг',
      'Касса — наличные',
      'Было в начале дня',
      'Сдано владельцу / в банк',
      'Пересчитано в 21:00',
      'Пришло — подробно',
      '10:00 Оплата заказа',
      '№350 · Toyota Camry',
      'оплачен полностью',
      'Ушло — подробно',
      'Star Spares',
      'FRONT BRAKE PADS',
      'без подписи',
      'нет фото',
      '16:00 Аванс',
      'Rustam',
      'Работы дня',
      'В долг до 15/03',
      'Без оплаты',
      'Итог дня',
      'Прибыль дня',
      'Нам должны сейчас',
      'Все суммы в AED с VAT',
    ])
      expect(words, w).toContain(w);
    // The message: the figures first, what not to miss, the PDF for the rest.
    expect(text.split('\n')[0]).toBe('📊 *Отчёт дня · 10/03/2027*');
    expect(text).toContain('🏦 В кассе:');
    expect(text).toContain('недостача 20.00');
    expect(text).toContain('⚠️ Недостача при пересчёте кассы: 20.00');
    expect(text.split('\n').at(-1)).toBe('Подробно — в PDF.');
    await keep(pdf.blob, 'ru');
  }, 60_000);

  it('— and English', async () => {
    await aDay();
    const { pdf, text } = await dayReportFile(DAY, 'en');
    const words = await pdfText(pdf.blob);
    for (const w of ['Daily money report', 'Wednesday', 'Please note', 'Cash short at the count: 20.00', 'Cash box', 'Money in — in detail', 'On credit till 15/03', 'Day’s profit', 'Owed to us now']) expect(words, w).toContain(w);
    expect(text).toContain('🚗 Cars: 3 in · 3 out');
    await keep(pdf.blob, 'en');
  }, 60_000);

  it('the KPI tiles and the cash box add up', async () => {
    const { dueA, expected } = await aDay();
    const d = await loadDay(DAY);
    const v = dayView(d, 'en');
    expect(v.kpis.map((k) => k.value)).toEqual([
      (dueA + 20_000 + 5_000) / 100,
      (12_600 + 15_000 + 30_000 + 40_000) / 100,
      (expected - 2_000) / 100,
      d.r.report.grossProfit / 100,
    ].map((n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
    expect(v.cash.rows.at(-1)).toMatchObject({ value: ((expected - 2_000) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }), strong: true });
    expect(dayText(d, 'en')).toContain('short 20.00');
  });

  it('a quiet day: nothing to say but that nothing came and went', async () => {
    at('10:00', '2027-03-11');
    const { r } = await loadDay('2027-03-11');
    expect(r.attention).toEqual([]);
    expect(r.ins).toEqual([]);
    const words = await pdfText((await dayReportFile('2027-03-11', 'ru')).pdf.blob);
    expect(words).toContain('Денег не поступало');
    expect(words).toContain('Расходов не было');
    expect(words).toContain('Инвойсов не выписано, машины не выдавались');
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
