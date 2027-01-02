import { describe, expect, it } from 'vitest';
import { carryWords, cashSince, dayReport, reportWaits, saidAfter, tallyChecks, type DayInput } from './dayReport';
import { buildLedger } from './ledger';
import type { CashClosing, CashMovement, CreditPayment, Debt, Expense, Income, Invoice, Order, Payment, SalaryPayment } from './types';

/*
 * The day's money for the owner (v1.90; v1.90.1 — the money as it went) on one invented day, 16/12/2026 in Dubai: the cash box from
 * the morning to the count, every money of the day in its order with the cash after it, every way money moved, the jobs invoiced,
 * paid, left on debt, let go and settled with the owner, a debt paid at once for two jobs and an old invoice, a salary without a
 * signature, an expense typed today for yesterday. Nothing here is the garage's.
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
    // v1.100.1 (note #97): refused by the customer today, nothing paid — no money of the day, not in the report.
    order(9, { stage: 'closed', outcome: 'repair_declined', deliveredAt: at('16:40') }),
    // Refused today after a prepayment by card two days before — in the report, «refused», not «paid».
    order(10, { stage: 'closed', outcome: 'repair_declined', deliveredAt: at('17:30') }),
    // A look for nothing: closed with no lines and no money — not in the report.
    order(11, { stage: 'closed', outcome: 'completed', deliveredAt: at('18:00') }),
  ];
  const invoices = [
    invoice('1', 'o1', 50000, at('10:00'), {
      lines: [
        { description: 'WORK', kind: 'labor', qty: 1, unit: 'pcs', unitPriceFils: 55000, net: 52381, vatRateBp: 500, vat: 2619, gross: 55000 },
        { description: 'Discount', kind: 'discount', qty: 1, unit: 'pcs', unitPriceFils: -5000, net: -4762, vatRateBp: 500, vat: -238, gross: -5000 },
      ],
    }),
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
    payment('p10', 'o10', 10000, 'card', at('11:00', '2026-12-14')),
  ];
  const incomes: Income[] = [
    { id: 'i0', date: '2026-12-15', category: 'sales', amountFils: 100000, method: 'cash', createdAt: at('11:00', '2026-12-15') },
    {
      id: 'i1',
      date: DAY,
      category: 'debt',
      amountFils: 70000,
      method: 'transfer',
      customerId: 'c7',
      createdAt: at('16:00'),
      historyParts: [{ invoiceId: 'h1', amountFils: 10000 }],
    },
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
  const movements: CashMovement[] = [{ id: 'm1', at: at('19:00'), direction: 'out', amountFils: 40000, reason: 'collection', ...(opts.uncounted ? {} : { closingId: 'cl1' }) }];
  const creditPayments: CreditPayment[] = [{ id: 'cp1', expenseId: 'e0', method: 'transfer', amountFils: 10000, date: DAY, paidAt: at('16:30') }];
  // Counted at 21:00: 580.00 where the book has 600.00 (from what the day itself had).
  const closings: CashClosing[] = opts.uncounted
    ? []
    : [
        {
          id: 'cl1',
          date: DAY,
          openingFils: 100000,
          cashInFils: 50000,
          cashOutFils: 90000,
          expectedFils: 60000,
          actualFils: 58000,
          diffFils: -2000,
          comment: 'двадцать не нашли',
          cardTotalFils: 20000,
          transferTotalFils: 0,
          closedAt: at('21:00'),
        },
      ];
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
    debts,
    typedAt,
    signed: new Set(),
    owed: { customersFils: 210000, customers: 3, weFils: 90000, we: 2 },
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

  it('every money of the day as it went — in and out together, the count last; the cash in hand after each cash line', () => {
    const r = day();
    // As typed: the parts at 09:30, the job paid at 10:15, …, the owner's 400.00 at 19:00, the count at 21:00.
    expect(r.moves.map((x) => [x.time, x.e.id])).toEqual([
      ['09:30', 'e1'],
      ['10:15', 'p1'],
      ['12:00', 'e2'],
      ['12:00', 'e5'],
      ['12:10', 'p2'],
      ['16:00', 'i1'],
      ['16:30', 'cp1'],
      ['17:00', 'e3'],
      ['19:00', 'm1'],
      ['21:00', 'cl1'],
    ]);
    // The cash box line by line: 950.00 − 200.00 + 500.00 − 300.00 − 400.00 − 20.00 at the count.
    expect(r.moves.filter((x) => x.e.purse === 'cash').map((x) => x.e.cashAfter)).toEqual([75000, 125000, 95000, 55000, 53000]);
    expect(r.moves.at(-1)!.e.cashAfter).toBe(r.cash.end);
    // Bought on credit: not a money of the day (none moved) — apart.
    expect(r.moves.some((x) => x.e.id === 'e4')).toBe(false);
    expect(r.credits.map((x) => x.e.id)).toEqual(['e4']);
  });

  it('every way in and out; taken on credit apart (no money moved)', () => {
    const r = day();
    expect(r.money.in).toEqual({ cash: 50000, card: 20000, transfer: 70000, cheque: 0, outside: 0 });
    expect(r.money.out).toEqual({ cash: 90000, card: 15000, transfer: 10000, cheque: 0, outside: 15000 });
    expect(r.money.inFils).toBe(140000);
    expect(r.money.outFils).toBe(130000);
    expect(r.money.creditFils).toBe(70000);
  });

  it('a job’s payment says its invoice, all paid and what is left; a debt payment — the jobs it paid and the old invoices', () => {
    const r = day();
    const p2 = r.moves.find((x) => x.e.id === 'p2')!;
    expect(p2.job).toEqual({ invoiceFils: 120000, invoiceNo: 'INV-2026-2', paidFils: 20000, dueFils: 100000 });
    expect(p2.time).toBe('12:10');
    const i1 = r.moves.find((x) => x.e.id === 'i1')!;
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
      // v1.100.1 (note #97): the refusal with a prepayment says it; the refusal and the look without money are not here (409, 411)
      [410, 'refused'],
    ]);
    const j2 = r.jobs.find((j) => j.order.id === 'o2')!;
    expect(j2).toMatchObject({ left: true, totalFils: 120000, paidFils: 20000, paidTodayFils: 20000, dueFils: 100000, debtDue: '2026-12-20' });
    expect(r.jobs.find((j) => j.order.id === 'o3')!.writtenOffFils).toBe(30000);
    expect(r.jobs.find((j) => j.order.id === 'o5')!.left).toBe(false);
  });

  it('typed today for an earlier day: apart, not among the day’s money', () => {
    const r = day();
    expect(r.late.map((x) => x.e.id)).toEqual(['e6']);
    expect(r.moves.some((x) => x.e.id === 'e6')).toBe(false);
    // Typed on another day than its own: no time of the day.
    expect(r.late[0].time).toBe('');
  });

  it('the debts: as they stand, and what the day did to them', () => {
    const r = day();
    expect(r.debts).toEqual({ customersFils: 210000, customers: 3, newFils: 100000, newCount: 1, paidFils: 70000, weFils: 90000, we: 2, takenFils: 70000, paidOffFils: 10000, newPaidFils: 0, newLeftFils: 100000, takenPaidFils: 0, takenLeftFils: 70000 });
  });

  it('the day not counted: the cash the book expects at its end, no count among the day’s money; a quiet day — nothing', () => {
    const r = day({}, { uncounted: true });
    // 950.00 + 500.00 − 900.00: what the box should have.
    expect(r.cash).toMatchObject({ diffFils: 0, end: 55000, closings: 0 });
    expect(r.moves.some((x) => x.e.source === 'closing')).toBe(false);
    const quiet = dayReport({ ...emptyInput(), day: '2026-12-17' });
    expect(quiet.moves).toEqual([]);
    expect(quiet.cash).toMatchObject({ start: 0, end: 0, closings: 0 });
  });

  it('a refund to a customer: money out of the cash, below zero as the book has it', () => {
    const payments = [payment('r1', 'o1', 30000, 'cash', at('11:00'), { kind: 'refund' })];
    const orders = [order(1)];
    const book = buildLedger({ cashStartFils: 0, cardStartFils: 0, payments, incomes: [], expenses: [], movements: [], closings: [], orders });
    const r = dayReport({ ...emptyInput(), entries: book.entries, payments, orders });
    expect(r.moves.map((x) => [x.e.kind, x.e.cashAfter])).toEqual([['out', -30000]]);
    expect(r.cash.end).toBe(-30000);
    expect(r.moves[0].job).toMatchObject({ paidFils: -30000 });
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
    debts: [],
    typedAt: new Map(),
    signed: new Set(),
    owed: { customersFils: 0, customers: 0, weFils: 0, we: 0 },
  };
}

describe('v1.146: the sheet — the cash since the morning, the remarks, the manager’s own words', () => {
  it('grew, went down, the same as in the morning', () => {
    expect(cashSince({ start: 110_000, end: 185_000 })).toBe(75_000);
    expect(cashSince({ start: 50_000, end: -2_000 })).toBe(-52_000);
    expect(cashSince({ start: 50_000, end: 50_000 })).toBe(0);
  });

  it('the remarks by kind, in the order they come; none — none', () => {
    expect(tallyChecks(['receipt', 'sign', 'sign', 'count'])).toEqual([
      { kind: 'receipt', n: 1 },
      { kind: 'sign', n: 2 },
      { kind: 'count', n: 1 },
    ]);
    expect(tallyChecks([])).toEqual([]);
  });

  it('the message read again keeps what he wrote', () => {
    const was = 'Cash 10 — not counted\nOut 5\n\nmore';
    const now = 'Cash 10 — counted\nOut 5\n\nmore';
    // Untouched — the new words; nothing new — his.
    expect(carryWords(was, was, now)).toBe(now);
    expect(carryWords(was, 'mine', was)).toBe('mine');
    // Added at the end — at the end.
    expect(carryWords(was, `${was}\n\n№1 — no charge: warranty`, now)).toBe(`${now}\n\n№1 — no charge: warranty`);
    // A line taken out stays out, a line of his own comes after.
    expect(carryWords(was, 'Cash 10 — not counted\nHello\n\nmore', now)).toBe('Cash 10 — counted\n\nmore\nHello');
  });

  it('the reason is said only when there are words after the lead', () => {
    const lead = '№1 Test Car — no charge:';
    expect(saidAfter(`Day\n\n${lead} warranty`, lead)).toBe(true);
    expect(saidAfter(`Day\n\n${lead} `, lead)).toBe(false);
    expect(saidAfter('Day\n№1 Test Car — 10.00 cash', lead)).toBe(false);
  });

  it('the dot (v1.164): today has something and its report did not go — and only then', () => {
    const e = (date: string, source: 'income' | 'expense' | 'closing' = 'income', amountFils = 100) => ({ date, source, amountFils });
    expect(reportWaits([e(DAY)], DAY, [undefined, undefined])).toBe(true);
    expect(reportWaits([e(DAY, 'expense')], DAY, ['2026-12-15'])).toBe(true);
    expect(reportWaits([e(DAY, 'closing', 50)], DAY, [])).toBe(true);
    // a morning with nothing yet, yesterday's money, a count that came out right
    expect(reportWaits([], DAY, [])).toBe(false);
    expect(reportWaits([e('2026-12-15')], DAY, [])).toBe(false);
    expect(reportWaits([e(DAY, 'closing', 0)], DAY, [])).toBe(false);
    // gone: from this device, or from another
    expect(reportWaits([e(DAY)], DAY, [DAY, undefined])).toBe(false);
    expect(reportWaits([e(DAY)], DAY, ['2026-12-15', DAY])).toBe(false);
  });
});
