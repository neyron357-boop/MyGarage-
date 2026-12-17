import { describe, expect, it } from 'vitest';
import { dayReport, dayNet, invoiceDiscount, type DayInput } from './dayReport';
import { buildLedger } from './ledger';
import type { CashClosing, CashMovement, CreditPayment, Debt, Expense, Income, Invoice, Order, Payment, SalaryPayment } from './types';

/*
 * The day's money for the owner (v1.90) on one invented day, 16/12/2026 in Dubai: the cash box from the morning to the count,
 * every way money moved, the jobs invoiced, paid, left on debt, let go and settled with the owner, a debt paid at once for two
 * jobs and an old invoice, a salary without a signature, an expense typed today for yesterday. Nothing here is the garage's.
 */

const DAY = '2026-12-16';
// 08:00 in Dubai is 04:00 UTC.
const at = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00+04:00`).toISOString();

const order = (n: number, p: Partial<Order> = {}): Order => ({
  id: `o${n}`,
  number: 400 + n,
  customerId: `c${n}`,
  vehicleId: `v${n}`,
  stage: 'in_progress',
  outcome: 'in_progress',
  complaint: '',
  docLanguage: 'en',
  stageChangedAt: at('08:00'),
  createdAt: at('08:00'),
  updatedAt: at('08:00'),
  arrivedAt: at('08:00', '2026-12-14'),
  ...p,
});

const invoice = (id: string, orderId: string, totalFils: number, issuedAt: string, p: Partial<Invoice> = {}): Invoice => ({
  id,
  number: `INV-2026-${id}`,
  type: 'tax_invoice',
  orderId,
  issuedAt,
  seller: { name: 'Garage' },
  buyer: { name: 'Buyer' },
  lines: [{ description: 'WORK', kind: 'labor', qty: 1, unit: 'pcs', unitPriceFils: totalFils, net: totalFils, vatRateBp: 0, vat: 0, gross: totalFils }],
  subtotalFils: totalFils,
  vatFils: 0,
  totalFils,
  currency: 'AED',
  status: 'issued',
  ...p,
});

const payment = (id: string, orderId: string, amountFils: number, method: Payment['method'], receivedAt: string, p: Partial<Payment> = {}): Payment => ({
  id,
  orderId,
  customerId: `c-${orderId}`,
  kind: 'payment',
  method,
  amountFils,
  receiptNumber: id,
  receivedAt,
  ...p,
});

const expense = (id: string, amountFils: number, method: Expense['method'], p: Partial<Expense> = {}): Expense => ({
  id,
  date: DAY,
  categoryId: 'cat-other',
  amountFils,
  vatFils: 0,
  method,
  createdAt: at('12:00'),
  ...p,
});

function day(extra: Partial<DayInput> = {}, opts: { uncounted?: boolean } = {}) {
  const orders = [
    // Invoiced, paid in cash and gone.
    order(1, { stage: 'closed', deliveredAt: at('10:30') }),
    // Invoiced, part paid by card, gone with a signed promise.
    order(2, { stage: 'delivered', deliveredAt: at('13:00') }),
    // Let go — closed without payment.
    order(3, { stage: 'closed', deliveredAt: at('13:30'), waived: { at: at('13:30'), fils: 30000 } }),
    // Settled with the owner.
    order(4, { stage: 'closed', deliveredAt: at('14:30'), waived: { at: at('14:30'), fils: 80000, via: 'owner' } }),
    // Invoiced, the car still here, nothing paid.
    order(5, { stage: 'ready' }),
    // Its invoice cancelled by a credit note today, none issued again.
    order(6, { stage: 'in_progress' }),
    // Two old debts a debt payment pays off.
    order(7, { stage: 'delivered', deliveredAt: at('10:00', '2026-12-01') }),
    order(8, { stage: 'delivered', deliveredAt: at('10:00', '2026-12-02') }),
  ];
  const invoices = [
    invoice('1', 'o1', 50000, at('10:00'), { lines: [{ description: 'WORK', kind: 'labor', qty: 1, unit: 'pcs', unitPriceFils: 55000, net: 52381, vatRateBp: 500, vat: 2619, gross: 55000 }, { description: 'Discount', kind: 'discount', qty: 1, unit: 'pcs', unitPriceFils: -5000, net: -4762, vatRateBp: 500, vat: -238, gross: -5000 }] }),
    invoice('2', 'o2', 120000, at('12:00')),
    invoice('3', 'o3', 30000, at('13:00')),
    invoice('4', 'o4', 80000, at('14:00')),
    invoice('5', 'o5', 40000, at('15:00')),
    invoice('6', 'o6', 25000, at('09:00', '2026-12-10'), { status: 'credited' }),
    invoice('6c', 'o6', 25000, at('15:30'), { type: 'credit_note', number: 'CN-2026-406' }),
    invoice('7', 'o7', 40000, at('09:00', '2026-12-01')),
    invoice('8', 'o8', 20000, at('09:00', '2026-12-02')),
  ];
  const payments = [
    payment('p1', 'o1', 50000, 'cash', at('10:15')),
    payment('p2', 'o2', 20000, 'card', at('12:10')),
    // The debt payment's parts: no money of their own, the income is the line.
    payment('p7', 'o7', 40000, 'transfer', at('16:00'), { incomeId: 'i1' }),
    payment('p8', 'o8', 20000, 'transfer', at('16:00'), { incomeId: 'i1' }),
  ];
  const incomes: Income[] = [
    { id: 'i0', date: '2026-12-15', category: 'sales', amountFils: 100000, method: 'cash', createdAt: at('11:00', '2026-12-15') },
    { id: 'i1', date: DAY, category: 'debt', amountFils: 70000, method: 'transfer', customerId: 'c7', createdAt: at('16:00'), historyParts: [{ invoiceId: 'h1', amountFils: 10000 }] },
  ];
  const expenses = [
    expense('e1', 20000, 'cash', { categoryId: 'cat-parts', orderId: 'o1', vendor: 'Al Noor', createdAt: at('09:30') }),
    expense('e2', 15000, 'card', { vendor: 'Office' }),
    expense('e3', 30000, 'cash', { categoryId: 'cat-salary', vendor: 'Rustam', createdAt: at('17:00') }),
    expense('e4', 70000, 'credit', { categoryId: 'cat-parts', vendor: 'Rana Parts', orderId: 'o2' }),
    expense('e5', 15000, 'outside', { vendor: 'Tow' }),
    // Typed today for yesterday.
    expense('e6', 5000, 'cash', { date: '2026-12-15', createdAt: at('18:00') }),
    expense('e0', 30000, 'credit', { date: '2026-12-01', vendor: 'Old Supplier', createdAt: at('09:00', '2026-12-01') }),
  ];
  const salaries: SalaryPayment[] = [{ id: 's1', employeeId: 'emp1', month: '2026-12', kind: 'advance', amountFils: 30000, method: 'cash', paidAt: at('17:00'), expenseId: 'e3' }];
  const movements: CashMovement[] = [{ id: 'm1', at: at('19:00'), direction: 'out', amountFils: 40000, reason: 'collection' }];
  const creditPayments: CreditPayment[] = [{ id: 'cp1', expenseId: 'e0', method: 'transfer', amountFils: 10000, date: DAY, paidAt: at('16:30') }];
  // Counted at 21:00: 580.00 where the book has 600.00 (from what the day itself had).
  const closings: CashClosing[] = opts.uncounted ? [] : [{ id: 'cl1', date: DAY, openingFils: 100000, cashInFils: 50000, cashOutFils: 90000, expectedFils: 60000, actualFils: 58000, diffFils: -2000, comment: 'двадцать не нашли', cardTotalFils: 20000, transferTotalFils: 0, closedAt: at('21:00') }];
  const debts: Debt[] = [{ id: 'd2', orderId: 'o2', customerId: 'c2', amountFils: 100000, dueDate: '2026-12-20', signatureMediaId: 'sig', signedAt: at('13:00'), status: 'open' }];
  const book = buildLedger({ cashStartFils: 0, cardStartFils: 0, payments, incomes, expenses, movements, closings, creditPayments, orders, salaries });
  const typedAt = new Map<string, string>([
    ...payments.map((p) => [`payment ${p.id}`, p.typedAt ?? p.receivedAt] as const),
    ...incomes.map((i) => [`income ${i.id}`, i.createdAt] as const),
    ...expenses.map((e) => [`expense ${e.id}`, e.createdAt] as const),
    ...creditPayments.map((c) => [`credit ${c.id}`, c.paidAt] as const),
    ...movements.map((m) => [`movement ${m.id}`, m.at] as const),
    ...closings.map((c) => [`closing ${c.id}`, c.closedAt] as const),
  ]);
  return dayReport({
    day: DAY,
    entries: book.entries,
    cashStartFils: 0,
    closings,
    orders,
    invoices,
    items: [],
    payments,
    incomes,
    expenses,
    debts,
    typedAt,
    photos: new Set(['e1', 'e5']),
    signed: new Set(),
    partsCategoryId: 'cat-parts',
    owed: { customersFils: 210000, customers: 3, weFils: 90000, we: 2 },
    hereNow: 7,
    ...extra,
  });
}

describe('the day’s money for the owner (v1.90)', () => {
  it('the cash box from the morning to the count: start + in − out ± the count = the book’s end', () => {
    const r = day();
    // Yesterday ended with 1,000.00 and yesterday’s expense typed today (50.00): the day starts at 950.00.
    expect(r.cash.start).toBe(95000);
    expect(r.cash.inFils).toBe(50000);
    expect(r.cash.outFils).toBe(90000);
    expect(r.cash.handedFils).toBe(40000);
    expect(r.cash.diffFils).toBe(-2000);
    expect(r.cash.end).toBe(r.cash.start + r.cash.inFils - r.cash.outFils + r.cash.diffFils);
    expect(r.cash.end).toBe(53000);
    expect(r.cash.closing?.id).toBe('cl1');
  });

  it('every way in and out; taken on credit apart (no money moved)', () => {
    const r = day();
    expect(r.ins.map((x) => x.e.id)).toEqual(['p1', 'p2', 'i1']);
    expect(r.money.in).toEqual({ cash: 50000, card: 20000, transfer: 70000, cheque: 0, outside: 0 });
    expect(r.outs.map((x) => x.e.id).sort()).toEqual(['cp1', 'e1', 'e2', 'e3', 'e5', 'm1']);
    expect(r.money.out).toEqual({ cash: 90000, card: 15000, transfer: 10000, cheque: 0, outside: 15000 });
    expect(r.money.inFils).toBe(140000);
    expect(r.money.outFils).toBe(130000);
    expect(dayNet(r)).toBe(10000);
    expect(r.credits.map((x) => x.e.id)).toEqual(['e4']);
    expect(r.money.creditFils).toBe(70000);
  });

  it('a job’s payment says its invoice, all paid and what is left; a debt payment — the jobs it paid and the old invoices', () => {
    const r = day();
    const p2 = r.ins.find((x) => x.e.id === 'p2')!;
    expect(p2.job).toEqual({ invoiceFils: 120000, invoiceNo: 'INV-2026-2', paidFils: 20000, dueFils: 100000 });
    expect(p2.time).toBe('12:10');
    const i1 = r.ins.find((x) => x.e.id === 'i1')!;
    expect(i1.spread).toEqual([
      { orderId: 'o7', fils: 40000 },
      { orderId: 'o8', fils: 20000 },
    ]);
    expect(i1.historyFils).toBe(10000);
  });

  it('the jobs of the day, each with how it stands — in the order the day went', () => {
    const r = day();
    expect(r.jobs.map((j) => [j.order.number, j.how])).toEqual([
      [401, 'paid'],
      [402, 'debt'],
      [403, 'waived'],
      [404, 'owner'],
      [405, 'waiting'],
      [406, 'credited'],
    ]);
    const j2 = r.jobs.find((j) => j.order.id === 'o2')!;
    expect(j2).toMatchObject({ left: true, totalFils: 120000, paidFils: 20000, paidTodayFils: 20000, dueFils: 100000, debtDue: '2026-12-20' });
    expect(r.jobs.find((j) => j.order.id === 'o3')!.writtenOffFils).toBe(30000);
    expect(r.jobs.find((j) => j.order.id === 'o5')!.left).toBe(false);
    // The job’s discount line, as the invoice prints it.
    expect(r.jobs[0].discountFils).toBe(5000);
    // Its profit: the invoice less the parts bought for it in «Запчасти».
    expect(r.jobs[0].profit).toMatchObject({ revenue: 50000, parts: 20000, profit: 30000, known: true });
  });

  it('what the owner should not miss — the most serious first', () => {
    const r = day();
    expect(r.attention).toEqual([
      { kind: 'short', fils: 2000, comment: 'двадцать не нашли' },
      { kind: 'unsigned', n: 1, fils: 30000 },
      // The card expense and the credit paid by transfer have no photo (the receipt, the outside one have).
      { kind: 'noPhoto', n: 2, fils: 25000 },
      { kind: 'waived', n: 1, fils: 30000 },
      { kind: 'owner', n: 1, fils: 80000 },
      { kind: 'debtOut', n: 1, fils: 100000 },
      { kind: 'credit', n: 1, fils: 70000 },
      { kind: 'late', n: 1, fils: -5000 },
    ]);
    expect(r.late.map((x) => x.e.id)).toEqual(['e6']);
    // Typed on another day than its own: no time of the day.
    expect(r.late[0].time).toBe('');
  });

  it('the debts: as they stand, and what the day did to them', () => {
    const r = day();
    expect(r.debts).toEqual({ customersFils: 210000, customers: 3, newFils: 100000, newCount: 1, paidFils: 70000, weFils: 90000, we: 2, takenFils: 70000, paidOffFils: 10000 });
    // Four cars left today (the fifth invoiced one is still here).
    expect(r.cars).toEqual({ in: 0, out: 4, here: 7 });
  });

  it('the day not counted: said, with the cash the book expects; a day without cash — nothing to say about the box', () => {
    const r = day({}, { uncounted: true });
    // 950.00 + 500.00 − 900.00: what the box should have.
    expect(r.attention[0]).toEqual({ kind: 'notClosed', fils: 55000 });
    expect(r.cash).toMatchObject({ diffFils: 0, end: 55000, closings: 0 });
    const quiet = dayReport({ ...emptyInput(), day: '2026-12-17' });
    expect(quiet.attention).toEqual([]);
    expect(quiet.cash).toMatchObject({ start: 0, end: 0, closings: 0 });
  });

  it('a refund to a customer and the cash below zero are said', () => {
    const payments = [payment('r1', 'o1', 30000, 'cash', at('11:00'), { kind: 'refund' })];
    const orders = [order(1)];
    const book = buildLedger({ cashStartFils: 0, cardStartFils: 0, payments, incomes: [], expenses: [], movements: [], closings: [], orders });
    const r = dayReport({ ...emptyInput(), entries: book.entries, payments, orders });
    expect(r.attention.map((a) => a.kind)).toEqual(['cashMinus', 'notClosed', 'refund']);
    expect(r.outs[0].job).toMatchObject({ paidFils: -30000 });
  });

  it('an invoice’s discount: its discount lines and the lines’ own', () => {
    expect(invoiceDiscount({ lines: [{ kind: 'labor', gross: 1000, discountFils: 200 } as Invoice['lines'][number], { kind: 'discount', gross: -500 } as Invoice['lines'][number]] })).toBe(700);
  });
});

function emptyInput(): DayInput {
  return {
    day: DAY,
    entries: [],
    cashStartFils: 0,
    closings: [],
    orders: [],
    invoices: [],
    items: [],
    payments: [],
    incomes: [],
    expenses: [],
    debts: [],
    typedAt: new Map(),
    photos: new Set(),
    signed: new Set(),
    owed: { customersFils: 0, customers: 0, weFils: 0, we: 0 },
    hereNow: 0,
  };
}
