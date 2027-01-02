import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate, forgetLastNow } from '../domain/dates';
import { accountDue, debtTerms, debtorLateDays, loudDebts } from '../domain/debts';
import { liveLines } from '../domain/flow';
import { itemAmounts } from '../domain/items';
import { jobStatus } from '../domain/jobStatus';
import { receiptExpense, sameReceipt } from '../domain/receipt';
import { groupGross, groupQuote, groupsOf } from '../domain/lineGroups';
import { statementTasks } from '../domain/today';
import type { OrderItem, PartAsk } from '../domain/types';
import { accountantSheets } from './accountantCsv';
import { loadDay } from './day';
import { partsOfWay } from '../domain/docMessage';
import { remindDebtors, reminderNow } from './debtRemind';
import { remakeParts } from './waRemake';
import { loadDebtors } from './debts';
import { setDiscount } from './discount';
import { addItem } from './estimate';
import { approveAll, leaveOnDebt } from './flow';
import { addLineGroup } from './lineGroups';
import { setOpeningBalances } from './ledger';
import { addPayment, issueCreditNote, quickInvoice } from './money';
import { makePlan, setJobQuiet } from './notify';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';
import { loadStatementsDue, tasksFor } from './today';
import type { OutItem } from './waOutbox';

/*
 * v1.136 — the audit of 30/12/2026, package 1 «Верные деньги»: the same money said the same everywhere. Invented customers and sums.
 */
const sent: OutItem[][] = [];
const made: string[] = [];
vi.mock('./waConfirm', async (real) => ({ ...(await real<object>()), askToSend: (items: OutItem[]) => void sent.push(items) }));
vi.mock('./debtDocs', async (real) => ({ ...(await real<object>()), statementPdf: async () => (made.push('statement'), { blob: new Blob(['pdf']), filename: 'Statement.pdf' }) }));

const at = (day: string, hhmm = '10:00') => vi.setSystemTime(new Date(`${day}T${hhmm}:00+04:00`));
const signature = () => new Blob(['sig'], { type: 'image/png' });
let plate = 10_000;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  sent.length = 0;
  forgetLastNow();
  at('2027-01-04', '07:00');
  db.close();
  setDb(new GarageDB(`audit3012-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(0, 0);
});

async function job(aed: number, who: { customerId?: string; company?: boolean } = {}) {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(plate++) }, make: 'Toyota', model: 'Camry', customerId: who.customerId, name: who.customerId ? '' : 'Test Person', phone: who.customerId ? '' : '050 000 0001', docLanguage: 'en', complaint: '', arrivedNow: true });
  if (who.company) await db.customers.update(o.customerId, { type: 'company', companyName: 'TEST FLEET LLC', payDay: 15 });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', unitPriceFils: aed * 100, vatRateBp: 0 });
  await approveAll(o.id);
  return o;
}
async function onDebt(aed: number, day: string, who: Parameters<typeof job>[1] = {}, signedTill = day) {
  at(day);
  const o = await job(aed, who);
  await quickInvoice(o.id);
  await leaveOnDebt(o.id, { amountFils: aed * 100, dueDate: signedTill, signature: signature() });
  return o;
}
const dayTasks = async () => {
  const day = await loadDay(new Date().toISOString());
  return { day, debts: tasksFor(day.bundles, day.past, new Date().toISOString(), [], undefined, [], []).filter((t) => t.kind === 'debt') };
};
const historyOf = (customerId: string, vehicleId: string, id: string, date: string, totalFils: number) =>
  ({ id, customerId, vehicleId, template: 'B', numberKind: 'job', number: id, date, plateRaw: 'W 1', plate: 'W-1', vehicleText: 'Toyota Camry', lines: [], netFils: totalFils, vatFils: 0, totalFils, source: { file: 'x.pdf', sha256: 'x', page: 1 }, importedAt: '' }) as never;

describe('№9: the debts of the day are those of «Долги»', () => {
  it('the job in the archive, the invoice from before the app, what is left of the sum signed — all counted, on its month’s term', async () => {
    const a = await onDebt(1000, '2027-01-05', { company: true });
    const b = await onDebt(500, '2027-01-08', { customerId: a.customerId });
    await onDebt(300, '2027-02-03', { customerId: a.customerId });
    await db.historyInvoices.put(historyOf(a.customerId, a.vehicleId, 'old-1', '2026-06-10', 40_000));
    await addPayment(b.id, { kind: 'payment', amountFils: 20_000, method: 'cash' });
    await db.orders.update(a.id, { archivedAt: new Date().toISOString() });
    at('2027-02-20');
    const { day, debts } = await dayTasks();
    expect(debts.map((t) => [t.month, t.amountFils, t.count, t.late, t.at.slice(0, 10)])).toEqual([
      ['2026-06', 40_000, 1, true, '2026-07-15'],
      ['2027-01', 130_000, 2, true, '2027-02-15'],
    ]);
    const [d] = await loadDebtors();
    expect([d.totalFils, debtorLateDays(d, dubaiDate())]).toEqual([200_000, 220]);
    // the month of old invoices has no job: still named
    expect(debts[0].orderId).toBeUndefined();
    expect(day.past.customers.get(a.customerId)?.companyName).toBe('TEST FLEET LLC');
    const plan = await makePlan(new Date().toISOString(), 'en');
    expect(plan.groups.find((g) => g.key === 'debt')?.members.map((m) => m.label)).toEqual(['TEST FLEET · June 2026 · 400.00 AED', 'TEST FLEET · January 2027 · 1,300.00 AED']);
  });

  it('a person: by the day signed, at what is left; with no day agreed — never overdue; paid — gone', async () => {
    const o = await onDebt(700, '2027-01-05', {}, '2027-01-12');
    await addPayment(o.id, { kind: 'payment', amountFils: 20_000, method: 'cash' });
    at('2027-01-12');
    expect((await dayTasks()).debts.map((t) => [t.key.startsWith('debt:'), t.orderId, t.amountFils, t.late])).toEqual([[true, o.id, 50_000, false]]);
    at('2027-01-13');
    expect((await dayTasks()).debts[0].late).toBe(true);
    await addPayment(o.id, { kind: 'payment', amountFils: 50_000, method: 'cash' });
    expect((await dayTasks()).debts).toEqual([]);
    // left owing with no paper signed
    const bare = await job(100);
    await quickInvoice(bare.id);
    await db.orders.update(bare.id, { stage: 'delivered', archivedAt: new Date().toISOString() });
    const [d] = await loadDebtors();
    expect([d.totalFils, debtTerms(d), debtorLateDays(d, '2028-01-01')]).toEqual([10_000, [], 0]);
  });

  it('«Не напоминать» — its debt out of the notifications, not out of the day', async () => {
    const a = await onDebt(1000, '2027-01-05', { company: true });
    await onDebt(500, '2027-01-06', { customerId: a.customerId });
    await setJobQuiet(a.id, true);
    at('2027-02-20');
    expect((await dayTasks()).debts.map((t) => t.amountFils)).toEqual([150_000]);
    expect(loudDebts(await loadDebtors()).map((d) => d.totalFils)).toEqual([50_000]);
    const plan = await makePlan(new Date().toISOString(), 'en');
    expect(plan.groups.find((g) => g.key === 'debt')?.members.map((m) => m.label)).toEqual(['TEST FLEET · January 2027 · 500.00 AED']);
  });
});

describe('v1.170 (notes №17–№18): the reminder asks for all that is owed', () => {
  it('every month of it, the one still running too; the card is there before the statement is made, the words without the file do not speak of it', async () => {
    const a = await onDebt(1000, '2027-01-05', { company: true });
    await onDebt(300, '2027-02-03', { customerId: a.customerId });
    at('2027-02-20');
    expect(await remindDebtors([a.customerId])).toBe(1);
    const { parts } = sent[0][0];
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ caption: 'Test Person, a reminder: your total balance due is 1,300.00 AED. The statement is attached. Thank you!', remake: { kind: 'statement', id: a.customerId } });
    expect(parts[0].data).toBeUndefined();
    expect(parts[0].name).toMatch(/^Statement - .+\.pdf$/);
    expect(partsOfWay(parts, 'text')).toEqual([{ text: 'Test Person, a reminder: your total balance due is 1,300.00 AED. Thank you!' }]);
    // made once: ahead, and the same one when it goes
    made.length = 0;
    expect((await remakeParts(partsOfWay(parts, 'both')))[0]).toMatchObject({ data: 'cGRm', name: parts[0].name });
    expect(made.length).toBeLessThanOrEqual(1);
    // it waited and more is owed: the words and the statement as they are now; words put right by hand are left
    expect(await reminderNow(parts[0])).toBeUndefined();
    await onDebt(200, '2027-02-19', { customerId: a.customerId });
    at('2027-02-20');
    const now = await reminderNow(parts[0]);
    expect(now?.caption).toContain('1,500.00 AED');
    expect(now?.remake).not.toBe(parts[0].remake);
    expect(await reminderNow({ ...parts[0], caption: 'Mine' })).toBeUndefined();
  });
});

describe('after the review: what the same change must not break', () => {
  it('another paper of the same shop and sum weeks later is another paper — whatever separates its number', () => {
    const r = (invoiceNo: string, date: string) => ({ date, amountFils: 5_250, vendor: 'TEST AUTO PARTS', note: `#${invoiceNo}` });
    for (const [a, b] of [['INV/1041', 'INV/1377'], ['2026/0145', '2026/0212'], ['INV 1041', 'INV 1377'], ['A.17', 'A.17'], ['1041', '1377']]) expect(sameReceipt(r(a, '2026-10-05'), r(b, '2026-12-20'))).toBe(false);
    expect(sameReceipt(r('INV/1041', '2026-10-05'), r('INV-1041', '2026-12-20'))).toBe(true);
    // words written after the number by hand; a long number, whole
    for (const w of ['A-1042 paid by Ali', 'A-1042, bumper', 'A-1042 · bumper']) expect(sameReceipt(r('A-1042', '2026-10-05'), r(w, '2026-12-20'))).toBe(true);
    expect(sameReceipt(r('2026', '2026-10-05'), r('2026 0145', '2026-12-20'))).toBe(false);
    const read = (invoiceNo: string) => receiptExpense({ invoiceNo, total: 52.5, date: '2026-12-20', vendor: 'TEST AUTO PARTS' } as never).note;
    expect(read('TAX/INV/2026/12/00011')).not.toBe(read('TAX/INV/2026/12/00012'));
  });
});

describe('№11: Monday’s statement — with the months still owed', () => {
  it('this month’s invoices and what the months before still owe; a company owing for the past only is listed too', async () => {
    const a = await onDebt(1000, '2027-01-05', { company: true });
    const paid = await onDebt(200, '2027-01-06', { customerId: a.customerId });
    await addPayment(paid.id, { kind: 'payment', amountFils: 20_000, method: 'cash' });
    at('2027-02-01');
    const past = await loadStatementsDue();
    expect(past).toEqual([{ customerId: a.customerId, month: '2027-02', from: '2027-01', to: '2027-01', count: 1, totalFils: 100_000 }]);
    expect(statementTasks(past, '2027-02-01')).toMatchObject([{ month: '2027-01', from: '2027-01', count: 1 }]);
    await onDebt(300, '2027-02-02', { customerId: a.customerId });
    expect(await loadStatementsDue()).toEqual([{ customerId: a.customerId, month: '2027-02', from: '2027-01', count: 2, totalFils: 130_000 }]);
  });
});

describe('№12: a company pays by its month', () => {
  it('its term is the pay day of the next month whatever was signed', async () => {
    const o = await onDebt(1000, '2027-01-05', { company: true }, '2027-01-12');
    at('2027-01-13');
    expect((await dayTasks()).debts).toEqual([]);
    const [d] = await loadDebtors();
    expect(debtTerms(d)[0]).toMatchObject({ due: accountDue('2027-01', 15), month: '2027-01', orderId: o.id });
  });
});

describe('№13: the job’s discount shared among its parts', () => {
  it.each([[{ grossFils: 10_001 }], [{ pctBp: 1000 }]])('the groups’ sums are the job’s — to the fils (%o)', async (spec) => {
    const o = await job(700);
    const g2 = await addLineGroup(o.id);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', unitPriceFils: 33_333, vatRateBp: 500, group: g2.id });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AIR FILTER', unitPriceFils: 7_777, vatRateBp: 500 });
    await setDiscount(o.id, spec);
    const b = (await loadOrderBundle(o.id))!;
    const total = liveLines(b.items).reduce((s, i) => s + itemAmounts(i).gross, 0);
    const sums = groupsOf(b.order).map((g) => groupGross(b.order, b.items, g.id));
    expect(sums.reduce((x, y) => x + y, 0)).toBe(total);
    // each with a part of it — none with the whole
    for (const g of groupsOf(b.order)) expect(groupQuote(b.order, b.items, g.id).some((i) => i.kind === 'discount')).toBe(true);
  });
});

describe('№14: «Ждём цену» counts suppliers, not requests', () => {
  it('the same supplier asked twice and answering twice is one', () => {
    const item = { id: 'a', orderId: 'o', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', done: false, createdAt: '2027-01-04T06:00:00.000Z' } as OrderItem;
    const ask = (id: string, supplierId: string, answered: boolean) => ({ id, supplierId, phone: '', at: '2027-01-04T07:00:00.000Z', items: ['a'], text: '', via: 'server', ...(answered ? { replies: [{ id: `m${id}`, at: '2027-01-04T08:00:00.000Z', text: 'checking', lines: 0 }] } : {}) }) as PartAsk;
    const order = { id: 'o', stage: 'diagnosis', arrivedAt: '2027-01-04T06:00:00.000Z', createdAt: '2027-01-04T06:00:00.000Z', stageChangedAt: '2027-01-04T06:00:00.000Z', asks: [ask('1', 's1', true), ask('2', 's1', true), ask('3', 's1', true), ask('4', 's2', false)] };
    const s = jobStatus({ order, items: [item], versions: [], decisions: [], invoices: [], payments: [], debts: [], dueFils: 0, consent: 'ask', now: '2027-01-04T09:00:00.000Z' } as never);
    expect([s.kind, s.count, s.of]).toEqual(['waitPrice', 1, 2]);
  });
});

describe('№18: the accountant’s file', () => {
  it('a credit note takes off: the columns add up to what is in force', async () => {
    const o = await job(1000);
    const first = await quickInvoice(o.id);
    await issueCreditNote(first.id, 'test');
    const second = await quickInvoice(o.id);
    const [invoices] = await accountantSheets('2027-01-01', '2027-01-31', 'en');
    const rows = invoices.rows.slice(1);
    expect(rows.map((r) => [r[1] === 'credit_note', r[7], r[8]]).sort((x, y) => String(x[1]).localeCompare(String(y[1])))).toEqual([
      [true, '-1000.00', 'issued'],
      [false, '1000.00', 'credited'],
      [false, '1000.00', 'issued'],
    ]);
    expect(rows.reduce((s, r) => s + Number(r[7]), 0)).toBe(second.totalFils / 100);
    // no «-0.00»
    expect(rows.flat().includes('-0.00')).toBe(false);
  });
});
