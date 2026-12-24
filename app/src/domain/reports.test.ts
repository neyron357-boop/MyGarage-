import { describe, expect, it } from 'vitest';
import { computeReport, profitBook, profitSteps, reportOf, type ReportInput } from './reports';
import type { Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * v1.116 — the net profit as the owner put it on 24/12: an invoice less what its own car cost; other money in; the garage's own expenses
 * under them; what was bought for another car touches none of it. Everything here is invented.
 */
const order = (id: string, more: Partial<Order> = {}): Order => ({ id, number: id, customerId: 'c', vehicleId: 'v', stage: 'delivered', complaint: '', createdAt: '2027-03-01T06:00:00.000Z', arrivedAt: '2027-03-01T06:00:00.000Z', updatedAt: '', docLanguage: 'en', ...more }) as Order;
const invoice = (orderId: string, date: string, aed: number, more: Partial<Invoice> = {}): Invoice =>
  ({ id: `inv-${orderId}`, number: `INV-2027-${orderId}`, type: 'simplified_tax_invoice', orderId, issuedAt: `${date}T08:00:00.000Z`, seller: { name: 's' }, buyer: { name: 'b' }, lines: [{ description: 'x', kind: 'labor', qty: 1, unit: 'pcs', unitPriceFils: aed * 100, net: aed * 100, vatRateBp: 0, vat: 0, gross: aed * 100 }], subtotalFils: aed * 100, vatFils: 0, totalFils: aed * 100, currency: 'AED', status: 'issued', ...more }) as Invoice;
const part = (orderId: string, cost: number | undefined, more: Partial<OrderItem> = {}): OrderItem =>
  ({ id: `i-${orderId}-${cost}`, orderId, kind: 'part', titleRu: '', titleEn: 'PART', qty: 1, unit: 'pcs', unitPriceFils: 100_000, discountFils: 0, vatRateBp: 500, approvalState: 'approved', block: 'A', position: 1, ...(cost === undefined ? {} : { costPriceFils: cost * 100, purchaseVatFils: 0 }), ...more }) as OrderItem;
let n = 0;
const spent = (date: string, categoryId: string, aed: number, orderId?: string): Expense => ({ id: `e${++n}`, date, categoryId, amountFils: aed * 100, vatFils: 0, method: 'cash', createdAt: '', ...(orderId ? { orderId } : {}) }) as Expense;
const paid = (orderId: string, date: string, aed: number, more: Partial<Payment> = {}): Payment => ({ id: `p${++n}`, orderId, customerId: 'c', kind: 'payment', method: 'cash', amountFils: aed * 100, receiptNumber: '', receivedAt: `${date}T08:00:00.000Z`, ...more }) as Payment;
const income = (date: string, category: string, aed: number, more: Partial<Income> = {}): Income => ({ id: `n${++n}`, date, category, amountFils: aed * 100, method: 'cash', createdAt: '', ...more }) as Income;

/** Every invoice in force paid whole on its own day — unless the test says who paid what. */
const allPaid = (invoices: Invoice[] = []) => invoices.filter((i) => i.type !== 'credit_note' && i.status === 'issued').map((i) => paid(i.orderId, i.issuedAt.slice(0, 10), i.totalFils / 100));
const garage = (more: Partial<ReportInput> = {}): Omit<ReportInput, 'from' | 'to'> => ({ orders: [], invoices: [], items: [], expenses: [], payments: allPaid(more.invoices), closings: [], incomes: [], partsCategoryId: 'parts', ...more });
const aed = (fils: number) => fils / 100;

describe('the net profit (v1.116)', () => {
  it('a day: the invoices less what their own cars cost, whenever it was bought; another car’s parts take nothing off', () => {
    const data = garage({
      orders: [order('1'), order('2'), order('3', { stage: 'in_progress' }), order('4')],
      invoices: [invoice('1', '2027-03-23', 1470), invoice('2', '2027-03-23', 630), invoice('4', '2027-03-20', 900)],
      items: [part('1', 200), part('3', 2800)],
      expenses: [
        spent('2027-03-22', 'parts', 210, '1'), // bought the day before, for today's invoice
        spent('2027-03-23', 'parts', 2940, '3'), // a car still being worked on
        spent('2027-03-23', 'towing', 60, '4'), // a car invoiced on the 20th
        spent('2027-03-23', 'rent', 400),
      ],
      incomes: [income('2027-03-23', 'sales', 120)],
    });
    const r = computeReport({ ...data, from: '2027-03-23', to: '2027-03-23' });
    expect(r.jobs.map((j) => [j.orderId, aed(j.received), aed(j.spent), aed(j.profit)])).toEqual([
      ['2', 630, 0, 630],
      ['1', 1470, 210, 1260],
    ]);
    expect([r.received, r.jobCosts.total, r.invoicesProfit, r.otherIncome, r.net].map(aed)).toEqual([2100, 210, 1890, 120, 2010]);
    expect([r.general, r.result].map(aed)).toEqual([400, 1610]);
    expect(r.otherCars.jobs.map((c) => [c.orderId, aed(c.gross), c.paidOn])).toEqual([
      ['3', 2940, undefined],
      ['4', 60, '2027-03-20'],
    ]);
    expect(aed(r.expensesGross)).toBe(2940 + 60 + 400);
    // The day it was bought: the pump is on its way to an invoice — the day is not at a loss for it.
    const before = computeReport({ ...data, from: '2027-03-22', to: '2027-03-22' });
    expect([before.net, before.result, before.otherCars.gross].map(aed)).toEqual([0, 0, 210]);
    // And the 20th carries the towing paid later.
    expect(aed(computeReport({ ...data, from: '2027-03-20', to: '2027-03-20' }).net)).toBe(840);
  });

  it('only money that came in: an invoice not paid is nowhere in the profit, its car’s cost is said apart; paid — it counts that day, with its cost', () => {
    const data = garage({
      orders: [order('1'), order('2')],
      invoices: [invoice('1', '2027-03-10', 1000), invoice('2', '2027-03-10', 777)],
      items: [part('1', 400)],
      expenses: [spent('2027-03-10', 'parts', 400, '1')],
      payments: [paid('1', '2027-04-05', 1000)],
    });
    const march = computeReport({ ...data, from: '2027-03-01', to: '2027-03-31' });
    expect([march.received, march.net, march.result, march.jobs.length].map((x, i) => (i < 3 ? aed(x) : x))).toEqual([0, 0, 0, 0]);
    expect(march.otherCars).toEqual({ gross: 40_000, jobs: [{ orderId: '1', gross: 40_000, expenseIds: [data.expenses[0].id], invoiced: true, paidOn: '2027-04-05' }] });
    const april = computeReport({ ...data, from: '2027-04-01', to: '2027-04-30' });
    expect(april.jobs.map((j) => [j.orderId, j.day, aed(j.received), aed(j.spent), aed(j.profit), j.part])).toEqual([['1', '2027-04-05', 1000, 400, 600, undefined]]);
    expect([april.net, april.otherCars.gross].map(aed)).toEqual([600, 0]);
    // Paid in part, given back, let go — in another month: never called paid.
    const later = (payments: Payment[], w?: Order['waived']) => computeReport({ ...garage({ orders: [order('1', w ? { waived: w } : {})], invoices: [invoice('1', '2027-02-10', 1000)], expenses: [spent('2027-03-10', 'parts', 400, '1')], payments }), from: '2027-03-01', to: '2027-03-31' }).otherCars.jobs.map(({ paidOn, part, free }) => ({ paidOn, part, free }))[0];
    expect([later([paid('1', '2027-02-11', 100)]), later([paid('1', '2027-02-11', 200), paid('1', '2027-02-12', 200, { kind: 'refund' })]), later([], { at: '2027-02-20T08:00:00.000Z', fils: 100_000 })]).toEqual([{ part: { paid: 10_000, invoiced: 100_000 } }, {}, { free: true }]);
    // Nobody paid the second: in neither month, and never a word of its sum.
    expect(JSON.stringify([march, april])).not.toContain('77700');
  });

  it('paid in parts: the money covers what the car cost first, the rest is profit; a prepayment waits for the invoice’s day', () => {
    const data = garage({
      orders: [order('1')],
      invoices: [invoice('1', '2027-03-10', 1000)],
      items: [part('1', 400)],
      payments: [paid('1', '2027-03-05', 100), paid('1', '2027-03-12', 200), paid('1', '2027-03-20', 300), paid('1', '2027-04-02', 400)],
    });
    const on = (from: string, to = from) => {
      const r = computeReport({ ...data, from, to });
      return [r.received, r.jobCosts.total, r.net, r.prepaid.gross].map(aed);
    };
    expect([on('2027-03-05'), on('2027-03-10'), on('2027-03-12'), on('2027-03-20'), on('2027-04-02')]).toEqual([
      [0, 0, 0, 100],
      [100, 100, 0, 0],
      [200, 200, 0, 0],
      [300, 100, 200, 0],
      [400, 0, 400, 0],
    ]);
    expect(on('2027-03-01', '2027-04-30')).toEqual([1000, 400, 600, 0]);
    expect(computeReport({ ...data, from: '2027-03-01', to: '2027-03-31' }).jobs[0].part).toEqual({ paid: 60_000, invoiced: 100_000, spent: 40_000 });
  });

  it('an invoice changed later, its day too: the money stays where it came; a cost written after the money covered it is said, not lost', () => {
    const changed = garage({ orders: [order('1')], invoices: [invoice('1', '2027-03-03', 1050, { edits: [{ at: 'x', was: { issuedAt: '2027-02-26T08:00:00.000Z' } }] as never })], payments: [paid('1', '2027-02-26', 1000)] });
    expect(['2027-02', '2027-03'].map((m) => computeReport({ ...changed, from: `${m}-01`, to: `${m}-28` })).map((r) => [r.received, r.prepaid.gross].map(aed))).toEqual([[1000, 0], [0, 0]]);
    const late = garage({ orders: [order('1')], invoices: [invoice('1', '2027-03-30', 1000)], items: [part('1', 300)], expenses: [spent('2027-03-29', 'parts', 300, '1'), spent('2027-04-05', 'towing', 200, '1')], payments: [paid('1', '2027-03-30', 900), paid('1', '2027-04-05', 100)] });
    const [march, april] = [computeReport({ ...late, from: '2027-03-01', to: '2027-03-31' }), computeReport({ ...late, from: '2027-04-01', to: '2027-04-30' })];
    expect([march.net, april.net, april.otherCars.gross, april.expensesGross].map(aed)).toEqual([400, 100, 200, 200]);
    expect(march.otherCars.gross).toBe(0);
    // The day its cost counted, not the day of the last hundred.
    expect(april.otherCars.jobs[0].paidOn).toBe('2027-03-30');
  });

  it('a loss is a loss once it is paid whole; money given back; paid to the owner; a job closed with no invoice, the money with the owner', () => {
    const one = (more: Partial<ReportInput>, w?: Order['waived']) => computeReport({ ...garage({ orders: [order('1', w ? { waived: w } : {})], invoices: [invoice('1', '2027-03-10', 300)], items: [part('1', 400)], ...more }), from: '2027-03-01', to: '2027-03-31' });
    // Half paid: nothing to say of a loss yet. Whole: 100 lost.
    expect([one({ payments: [paid('1', '2027-03-11', 150)] }), one({ payments: [paid('1', '2027-03-11', 300)] })].map((r) => aed(r.net))).toEqual([0, -100]);
    // Given back later: the parts are on the car all the same.
    const back = one({ payments: [paid('1', '2027-03-11', 300), paid('1', '2027-03-15', 50, { kind: 'refund' })] });
    expect([back.received, back.net].map(aed)).toEqual([250, -150]);
    const owner = one({ payments: [], items: [part('1', 100)] }, { at: '2027-03-12T08:00:00.000Z', fils: 30_000, via: 'owner' });
    expect([owner.received, owner.net].map(aed)).toEqual([300, 200]);
    expect([owner.jobs[0].toOwner, owner.jobs[0].part, owner.jobs[0].day]).toEqual([true, undefined, '2027-03-12']);
    const bare = one({ invoices: [], payments: [], items: [], orders: [order('1', { stage: 'closed', waived: { at: '2027-03-12T08:00:00.000Z', fils: 30_000, via: 'owner' } })] });
    expect([bare.net, bare.otherIncome].map(aed)).toEqual([300, 300]);
    // A free job (nothing to pay): its cost counts on the invoice's day.
    expect(aed(one({ invoices: [invoice('1', '2027-03-10', 0)], payments: [] }).net)).toBe(-400);
  });

  it('a car gone with no invoice: what it cost is the garage’s own expense, what it left — other money in', () => {
    const r = computeReport({
      ...garage({ orders: [order('1', { stage: 'cancelled' })], expenses: [spent('2027-03-05', 'parts', 90, '1')], payments: [paid('1', '2027-03-04', 200), paid('1', '2027-03-06', 50, { kind: 'refund' })] }),
      from: '2027-03-01',
      to: '2027-03-31',
    });
    expect([r.net, r.general, r.result, r.otherCars.gross].map(aed)).toEqual([150, 90, 60, 0]);
    expect(r.otherIncomeBy).toEqual([{ category: 'kept', gross: 15_000 }]);
    // (It is on a job: no receipt to look for.)
    expect(r.loose.ids).toEqual([]);
  });

  it('an invoice cancelled and given again counts once, on the day it was paid; one open for changes — as it was', () => {
    const data = garage({
      orders: [order('1')],
      invoices: [
        invoice('1', '2027-02-27', 1000, { id: 'a', status: 'credited' as never }),
        invoice('1', '2027-03-02', 1000, { id: 'cn', type: 'credit_note', originalInvoiceId: 'a' }),
        invoice('1', '2027-03-02', 950, { id: 'b', amending: { at: 'x' } as never }),
      ],
    });
    expect(aed(computeReport({ ...data, from: '2027-02-01', to: '2027-02-28' }).net)).toBe(0);
    const r = computeReport({ ...data, from: '2027-03-01', to: '2027-03-31' });
    expect([r.jobs.length, aed(r.received), aed(r.net)]).toEqual([1, 950, 950]);
    // Paid for the first one, in February: put right later, the money stays where it came.
    const early = { ...data, payments: [paid('1', '2027-02-27', 950)] };
    expect(['2027-02', '2027-03'].map((m) => aed(computeReport({ ...early, from: `${m}-01`, to: `${m}-28` }).net))).toEqual([950, 0]);
  });

  it('let go, paid in part, no purchase price, an own stock part, money back from a seller', () => {
    const r = computeReport({
      ...garage({
        orders: [order('1', { waived: { at: '2027-04-02T08:00:00.000Z', fils: 40_000 } }), order('2'), order('3'), order('4')],
        invoices: [invoice('1', '2027-03-10', 400), invoice('2', '2027-03-11', 800), invoice('3', '2027-03-12', 500), invoice('4', '2027-03-13', 700)],
        items: [part('1', 100), part('2', undefined), part('3', 250, { fromStock: { id: 's1', qty: 1, at: '' } }), part('4', 0, { approvalState: 'declined' })],
        expenses: [spent('2027-03-12', 'parts', 300, '4')],
        payments: [paid('2', '2027-03-11', 300), paid('3', '2027-03-12', 500), paid('4', '2027-03-13', 700)],
        refunds: [{ orderId: '4', at: '2027-03-15T08:00:00.000Z', amountFils: 28_000 }],
      }),
      from: '2027-03-01',
      to: '2027-04-30',
    });
    const by = Object.fromEntries(r.jobs.map((j) => [j.orderId, [aed(j.received), aed(j.spent), aed(j.profit), j.noCost, j.day]]));
    // The one let go: its parts are a loss on the day it was closed.
    expect(by).toEqual({ 1: [0, 100, -100, 0, '2027-04-02'], 2: [300, 0, 300, 1, '2027-03-11'], 3: [500, 0, 500, 0, '2027-03-12'], 4: [700, 20, 680, 0, '2027-03-13'] });
    expect([r.received, r.net].map(aed)).toEqual([1500, -100 + 300 + 500 + 680]);
    expect(r.jobs.map((j) => [j.orderId, j.free, j.part && [aed(j.part.paid), aed(j.part.invoiced)]]).filter((x) => x[1] || x[2])).toEqual([['1', true, undefined], ['2', undefined, [300, 800]]]);
  });

  it('work done outside: the expense that paid for it is its car’s, whatever is written on it — and counts once', () => {
    const r = computeReport({
      ...garage({
        orders: [order('1')],
        invoices: [invoice('1', '2027-03-10', 1000)],
        items: [part('1', undefined, { id: 'w', kind: 'labor', outsource: { state: 'back', expenseId: 'pay' } as never, costPriceFils: 30_000, purchaseVatFils: 0 })],
        expenses: [{ ...spent('2027-03-14', 'subcontract', 300), id: 'pay' }],
      }),
      from: '2027-03-01',
      to: '2027-03-31',
    });
    expect([r.jobCosts.outside, r.jobCosts.total, r.net, r.general, r.otherCars.gross].map(aed)).toEqual([300, 300, 700, 0, 0]);
  });

  it('a contractor’s bill and the line’s own price are one purchase: on the job — the larger; on no job — said, as a part’s receipt is', () => {
    const line = part('1', undefined, { id: 'w', kind: 'labor', outsource: { state: 'back' } as never, costPriceFils: 10_000, vatRateBp: 500 });
    const with_ = (expenses: Expense[]) => computeReport({ ...garage({ orders: [order('1')], invoices: [invoice('1', '2027-03-10', 1000)], items: [line], expenses, outsideCategoryIds: ['sub'] }), from: '2027-03-01', to: '2027-03-31' });
    // 100 and their 5 %; the receipt says the same 105.
    expect([with_([]), with_([spent('2027-03-11', 'sub', 105, '1')])].map((r) => [r.jobCosts.outside, r.jobCosts.other, r.net].map(aed))).toEqual([[105, 0, 895], [105, 0, 895]]);
    // In a category of the garage's own — known by its sum, with the VAT or without it.
    expect([with_([spent('2027-03-11', 'c_service', 105, '1')]), with_([spent('2027-03-11', 'c_service', 100, '1')])].map((r) => [r.jobCosts.outside, r.jobCosts.other].map(aed))).toEqual([[105, 0], [100, 0]]);
    // The bill was larger than the line; a tow truck is another matter.
    const more = with_([spent('2027-03-11', 'sub', 130, '1'), spent('2027-03-11', 'towing', 50, '1')]);
    expect([more.jobCosts.outside, more.jobCosts.other, more.net].map(aed)).toEqual([130, 50, 820]);
    const loose = with_([spent('2027-03-11', 'sub', 105)]);
    expect([loose.loose.ids.length, aed(loose.general)]).toEqual([1, 105]);
  });

  it('a car wash with its own price is bought too; a line added after the invoice is not its cost', () => {
    const wash = part('1', 35, { id: 'wash', kind: 'labor', purchaseVatFils: undefined as never });
    const later = [part('1', 300, { id: 'later', approvalState: 'draft' }), part('1', undefined, { id: 'later2', approvalState: 'pending' })];
    const data = (items: OrderItem[], inv = invoice('1', '2027-03-10', 1000)) => computeReport({ ...garage({ orders: [order('1')], invoices: [inv], items }), from: '2027-03-01', to: '2027-03-31' });
    expect([aed(data([wash]).net), aed(data([wash]).jobCosts.outside)]).toEqual([965, 35]);
    const r = data([part('1', 200), ...later]);
    expect([aed(r.net), r.jobs[0].noCost]).toEqual([800, 0]);
    // Open for changes: its lines are drafts again — their cost stands meanwhile.
    expect(aed(data([part('1', 200, { approvalState: 'draft' })], invoice('1', '2027-03-10', 1000, { amending: { at: 'x' } as never })).net)).toBe(800);
  });

  it('four pieces, one off the own shelf: three are bought; the shelf’s one is said', () => {
    const r = computeReport({
      ...garage({ orders: [order('1')], invoices: [invoice('1', '2027-03-10', 1000)], items: [part('1', 100, { qty: 4, fromStock: { id: 's', qty: 1, at: '' }, purchaseVatFils: 2_000 })] }),
      from: '2027-03-01',
      to: '2027-03-31',
    });
    expect([r.jobs[0].spent, r.jobs[0].stock, r.jobs[0].profit].map(aed)).toEqual([315, 105, 685]);
  });

  it('an expense on the car alone is its visit’s; long after it — the garage’s own', () => {
    const at = (date: string, orderId: string, more: Partial<Order> = {}) => order(orderId, { arrivedAt: `${date}T06:00:00.000Z`, createdAt: `${date}T06:00:00.000Z`, vehicleId: 'car', ...more });
    const onCar = (date: string, category: string, sum: number) => ({ ...spent(date, category, sum), vehicleId: 'car' });
    const r = computeReport({
      ...garage({
        orders: [at('2026-10-01', '1'), at('2027-03-08', '2'), at('2027-03-08', '3', { copyOf: { id: '2', number: 2 } as never })],
        invoices: [invoice('1', '2026-10-02', 500), invoice('2', '2027-03-10', 1000)],
        items: [part('2', 210)],
        expenses: [onCar('2027-03-09', 'parts', 210), onCar('2027-03-12', 'towing', 60), onCar('2027-03-01', 'towing', 40), onCar('2027-01-15', 'towing', 90)],
      }),
      from: '2027-01-01',
      to: '2027-03-31',
    });
    // Bought a week before it came — for this visit; in January — three months after the last one: nobody's.
    expect([r.jobs[0].spent, r.net, r.general, r.loose.ids.length].map((x, i) => (i < 3 ? aed(x) : x))).toEqual([210 + 60 + 40, 690, 90, 0]);
  });

  it('a job split into two invoices: the receipt on one pays for the line on the other — once', () => {
    const split = (expenses: Expense[], second = true) =>
      computeReport({
        ...garage({
          orders: [order('1'), order('2', { copyOf: { id: '1', number: 1 } as never })],
          invoices: [invoice('1', '2027-03-10', 500), ...(second ? [invoice('2', '2027-03-11', 500)] : [])],
          items: [part('1', 100), part('2', 210)],
          expenses,
        }),
        from: '2027-03-01',
        to: '2027-03-31',
      });
    const r = split([spent('2027-03-09', 'parts', 310, '1')]);
    expect(Object.fromEntries(r.jobs.map((j) => [j.orderId, [aed(j.parts), aed(j.profit)]]))).toEqual({ 1: [100, 400], 2: [210, 290] });
    // The receipt says less than both: nothing to move.
    expect(aed(split([spent('2027-03-09', 'parts', 100, '1')]).net)).toBe(1000 - 310);
    // Not said twice: the receipt's part of it is in the copy's cost.
    expect(r.otherCars.gross).toBe(0);
    // One half paid: the shared receipt is not said twice, the unpaid half's own expense is not lost.
    const half = (paidOne: string) =>
      computeReport({
        ...garage({
          orders: [order('1'), order('2', { copyOf: { id: '1', number: 1 } as never })],
          invoices: [invoice('1', '2027-03-10', 500), invoice('2', '2027-03-11', 500)],
          items: [part('1', 100), part('2', 210)],
          expenses: [spent('2027-03-09', 'parts', 310, '1'), spent('2027-03-12', 'towing', 50, paidOne === '1' ? '2' : '1')],
          payments: [paid(paidOne, '2027-03-12', 500)],
        }),
        from: '2027-03-01',
        to: '2027-03-31',
      });
    expect(['1', '2'].map(half).map((x) => [x.net, x.otherCars.gross].map(aed))).toEqual([[400, 50], [290, 50]]);
    // The copy not invoiced yet: its part waits for its own invoice.
    expect(aed(split([spent('2027-03-09', 'parts', 310, '1')], false).net)).toBe(400);
  });

  it('taken off the board with no invoice: gone — what it cost is the garage’s own, what it left is income', () => {
    const r = computeReport({ ...garage({ orders: [order('1', { stage: 'in_progress', archivedAt: 'x' })], expenses: [spent('2027-03-05', 'parts', 210, '1')], payments: [paid('1', '2027-03-04', 100)] }), from: '2027-03-01', to: '2027-03-31' });
    expect([r.net, r.general, r.otherCars.gross].map(aed)).toEqual([100, 210, 0]);
  });

  it('money back from a shop for a car gone with no invoice: off the general, and said apart from its expenses', () => {
    const data = garage({ orders: [order('1', { stage: 'cancelled' })], expenses: [spent('2027-03-10', 'parts', 300, '1'), spent('2027-03-10', 'rent', 1000)], refunds: [{ orderId: '1', at: '2027-03-20T08:00:00.000Z', amountFils: 25_000 }] });
    const r = computeReport({ ...data, from: '2027-03-01', to: '2027-03-31' });
    expect([r.general, r.generalBack].map(aed)).toEqual([1050, 250]);
    expect(r.generalByCategory.reduce((s, c) => s + c.gross, 0) - r.generalBack).toBe(r.general);
  });

  it('a paid line dropped and typed again, a refused visit, a split whose original is gone: one purchase, in its own place', () => {
    const job = (more: Partial<ReportInput>) => computeReport({ ...garage({ outsideCategoryIds: ['sub'], ...more }), from: '2027-03-01', to: '2027-03-31' });
    const work = (orderId: string, id: string, more: Partial<OrderItem> = {}) => part(orderId, 300, { id, kind: 'labor', outsource: { state: 'back' } as never, ...more });
    const bill = { ...spent('2027-03-11', 'sub', 300, '1'), id: 'bill' };
    const again = job({ orders: [order('1')], invoices: [invoice('1', '2027-03-10', 1000)], items: [work('1', 'was', { approvalState: 'cancelled' as never, outsource: { state: 'back', expenseId: 'bill' } as never }), work('1', 'now')], expenses: [bill] });
    expect([again.jobCosts.total, again.net].map(aed)).toEqual([300, 700]);
    // The same line gone to a copy: its bill stays on the original's book, its cost goes with the copy.
    const split = job({
      orders: [order('1'), order('2', { copyOf: { id: '1', number: 1 } as never })],
      invoices: [invoice('1', '2027-03-10', 1000), invoice('2', '2027-03-10', 600)],
      items: [work('1', 'was', { approvalState: 'cancelled' as never, outsource: { state: 'back', expenseId: 'bill' } as never }), work('2', 'copy')],
      expenses: [bill, spent('2027-03-11', 'sub', 90, '1')],
    });
    expect(Object.fromEntries(split.jobs.map((j) => [j.orderId, aed(j.profit)]))).toEqual({ 1: 910, 2: 300 });
    // The original refused after the split: what was bought for it is the copy's.
    const heir = job({ orders: [order('1', { stage: 'cancelled' }), order('2', { copyOf: { id: '1', number: 1 } as never })], invoices: [invoice('2', '2027-03-10', 600)], items: [part('1', 300), part('2', 300)], expenses: [spent('2027-03-09', 'parts', 300, '1')] });
    expect([heir.net, heir.general, heir.result].map(aed)).toEqual([300, 0, 300]);
    // Spent in a visit that was refused — the garage's own, not the invoice of the visit before it.
    const day = (orderId: string, date: string, more: Partial<Order> = {}) => order(orderId, { vehicleId: 'car', arrivedAt: `${date}T06:00:00.000Z`, createdAt: `${date}T06:00:00.000Z`, ...more });
    const refused = job({ orders: [day('1', '2027-03-01'), day('3', '2027-03-20', { stage: 'cancelled' })], invoices: [invoice('1', '2027-03-02', 1000)], expenses: [{ ...spent('2027-03-20', 'towing', 200), vehicleId: 'car' }] });
    expect([refused.net, refused.general].map(aed)).toEqual([1000, 200]);
  });

  it('a split job: a bill above its line’s price counts whole, once, on the part that has the line; a prepayment left on the refused original is the copy’s', () => {
    const job = (more: Partial<ReportInput>) => computeReport({ ...garage({ outsideCategoryIds: ['sub'], orders: [order('1'), order('2', { copyOf: { id: '1', number: 1 } as never })], ...more }), from: '2027-03-01', to: '2027-03-31' });
    const work = (orderId: string, cost: number, supplierId?: string) => part(orderId, cost, { id: `w${orderId}`, kind: 'labor', outsource: { state: 'back', ...(supplierId ? { supplierId } : {}) } as never });
    const two = [invoice('1', '2027-03-10', 1000), invoice('2', '2027-03-10', 2000)];
    const by = (r: ReturnType<typeof job>) => [r.jobs.find((j) => j.orderId === '1')!.outside, r.jobs.find((j) => j.orderId === '2')!.outside].map(aed);
    // Agreed 1000, asked 1500; and without a seller, near enough.
    expect(by(job({ invoices: two, items: [work('2', 1000, 's')], expenses: [{ ...spent('2027-03-11', 'sub', 1500, '1'), supplierId: 's' }] }))).toEqual([0, 1500]);
    expect(by(job({ invoices: two, items: [work('2', 1000)], expenses: [spent('2027-03-11', 'sub', 1200, '1')] }))).toEqual([0, 1200]);
    // One bill of one seller for a line on each.
    expect(by(job({ invoices: two, items: [work('1', 500, 's'), work('2', 1000, 's')], expenses: [{ ...spent('2027-03-11', 'sub', 1500, '1'), supplierId: 's' }] }))).toEqual([500, 1000]);
    // Two bills of 100, one line of 100: the other bill stands for itself.
    expect(by(job({ invoices: two, items: [work('2', 100)], expenses: [spent('2027-03-11', 'sub', 100, '1'), spent('2027-03-12', 'sub', 100, '1')] }))).toEqual([100, 100]);
    const refused = [order('1', { stage: 'cancelled' }), order('2', { copyOf: { id: '1', number: 1 } as never })];
    const pre = job({ orders: refused, invoices: [invoice('2', '2027-03-10', 1050)], payments: [paid('1', '2027-03-05', 500), paid('2', '2027-03-11', 550)] });
    expect([pre.net, pre.otherIncome].map(aed)).toEqual([1050, 0]);
    // More than the invoice asks for — money in all the same.
    const over = job({ orders: refused, invoices: [invoice('2', '2027-03-10', 1050)], payments: [paid('1', '2027-03-05', 500), paid('2', '2027-03-11', 1050)] });
    expect([over.net, over.otherIncome].map(aed)).toEqual([1550, 0]);
    // No invoice yet — it waits with its job.
    const waits = job({ orders: refused, payments: [paid('1', '2027-03-05', 500)] });
    expect([waits.net, waits.prepaid.gross].map(aed)).toEqual([0, 500]);
    expect(waits.prepaid.jobs).toEqual([{ orderId: '2', fils: 50_000 }]);
  });

  it('one seller: paid in parts — the line’s price; more than agreed — what was paid; another seller’s bill is another matter', () => {
    const by = (supplierId: string, sum: number) => ({ ...spent('2027-03-11', 'sub', sum, '1'), supplierId });
    const line = (id: string, cost: number, supplierId?: string) => part('1', cost, { id, kind: 'labor', outsource: { state: 'back', ...(supplierId ? { supplierId } : {}) } as never });
    const r = (items: OrderItem[], expenses: Expense[]) => aed(computeReport({ ...garage({ outsideCategoryIds: ['sub'], orders: [order('1')], invoices: [invoice('1', '2027-03-10', 5000)], items, expenses }), from: '2027-03-01', to: '2027-03-31' }).jobCosts.total);
    expect(r([line('a', 1000, 's')], [by('s', 400)])).toBe(1000);
    expect(r([line('a', 1000, 's'), line('b', 200, 's')], [by('s', 900), by('s', 500)])).toBe(1400);
    expect(r([line('a', 1000, 's')], [by('z', 1000)])).toBe(2000);
    // One bill paid in two ways («Частями»).
    expect(r([line('a', 1000)], [{ ...spent('2027-03-11', 'sub', 600, '1'), splitId: 'x' }, { ...spent('2027-03-11', 'sub', 400, '1'), splitId: 'x' }])).toBe(1000);
    // One bill for two lines with no seller on them.
    expect(r([line('a', 300), line('b', 200)], [spent('2027-03-11', 'sub', 500, '1')])).toBe(500);
  });

  it('invoices from before the app paid now are money in, on a line of their own; a debt payment for the app’s own job is not income again', () => {
    const debt = income('2027-03-15', 'debt', 1000, { historyParts: [{ invoiceId: 'h', amountFils: 60_000 }] as never });
    const r = computeReport({
      ...garage({ orders: [order('1')], invoices: [invoice('1', '2027-03-02', 300)], incomes: [debt], payments: [paid('1', '2027-03-15', 300, { incomeId: debt.id })] }),
      from: '2027-03-01',
      to: '2027-03-31',
    });
    expect([r.received, r.oldInvoicesPaid, r.otherIncome, r.net].map(aed)).toEqual([300, 600, 100, 1000]);
  });

  it('any days add up to their month, every expense has one place, the bars say what the report says', () => {
    // A month of thirty invented jobs and expenses thrown over it — the same ones every run.
    let seed = 7;
    const rnd = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
    const date = (from = 1, k = 28) => `2027-03-${String(from + rnd(k)).padStart(2, '0')}`;
    const orders: Order[] = [];
    const invoices: Invoice[] = [];
    const items: OrderItem[] = [];
    const expenses: Expense[] = [];
    for (let i = 1; i <= 30; i++) {
      const id = String(i);
      orders.push(order(id, { stage: i % 7 === 0 ? 'in_progress' : i % 11 === 0 ? 'cancelled' : 'delivered' }));
      if (i % 7 && i % 11) invoices.push(invoice(id, date(), 100 + rnd(3000)));
      if (i % 3 === 0) items.push(part(id, 50 + rnd(400)));
      for (let k = rnd(3); k > 0; k--) expenses.push(spent(date(), ['parts', 'towing', 'rent'][rnd(3)], 10 + rnd(500), id));
      if (i % 4 === 0) expenses.push(spent(date(), ['rent', 'parts', 'salaries'][rnd(3)], 10 + rnd(900)));
    }
    // Paid whole, in two parts on two days, in part, not at all; before the invoice; on a job with none.
    const payments = invoices.flatMap((i, k) => {
      const [a, b] = [Math.floor(i.totalFils / 100 / 3), i.totalFils / 100 - Math.floor(i.totalFils / 100 / 3)];
      return k % 4 === 0 ? [paid(i.orderId, date(), i.totalFils / 100)] : k % 4 === 1 ? [paid(i.orderId, date(), a), paid(i.orderId, date(), b)] : k % 4 === 2 ? [paid(i.orderId, date(), a)] : [];
    });
    payments.push(paid('7', '2027-03-04', 80), paid('11', '2027-03-06', 40));
    const debt = income('2027-03-18', 'debt', 90, { historyParts: [{ invoiceId: 'h', amountFils: 9_000 }] as never });
    const book = profitBook(garage({ orders, invoices, items, expenses, payments, incomes: [income('2027-03-09', 'sales', 70), income('2027-03-20', 'other', 35), debt] }));
    const month = reportOf(book, '2027-03-01', '2027-03-31');
    const days = Array.from({ length: 31 }, (_, i) => reportOf(book, `2027-03-${String(i + 1).padStart(2, '0')}`, `2027-03-${String(i + 1).padStart(2, '0')}`));
    for (const k of ['received', 'invoicesProfit', 'oldInvoicesPaid', 'otherIncome', 'net', 'general', 'result', 'expensesGross'] as const) expect(days.reduce((s, d) => s + d[k], 0)).toBe(month[k]);
    expect(month.net).toBe(month.received - month.jobCosts.total + month.oldInvoicesPaid + month.otherIncome);
    // Every payment of the month: for an invoice, waiting for one, or kept on a car that is gone.
    expect(month.received + month.prepaid.gross + month.otherIncomeBy.find((x) => x.category === 'kept')!.gross).toBe(payments.reduce((s, p) => s + p.amountFils, 0));
    expect(month.laborGross + month.partsGross + month.otherGross).toBe(month.received);
    // An invoice nobody paid is not in it.
    expect(month.jobs.every((j) => payments.some((p) => p.orderId === j.orderId))).toBe(true);
    // Every expense once: in its invoice's cost, on another car, or the garage's own.
    const own = new Set(month.jobs.map((j) => j.orderId));
    const placed = [...month.generalByCategory.flatMap((c) => c.expenseIds), ...month.otherCars.jobs.flatMap((c) => c.expenseIds), ...expenses.filter((e) => e.orderId && own.has(e.orderId)).map((e) => e.id)];
    expect(placed.sort()).toEqual(expenses.map((e) => e.id).sort());
    const steps = profitSteps(book, '2027-03-01', '2027-03-31', 'day');
    for (const s of steps) expect([s.net, s.general]).toEqual([days[Number(s.at.slice(8)) - 1].net, days[Number(s.at.slice(8)) - 1].general]);
    expect(steps.reduce((x, s) => x + s.net - s.general, 0)).toBe(month.result);
    expect(profitSteps(book, '2027-03-01', '2027-03-31', 'month')).toEqual([{ at: '2027-03', net: month.net, general: month.general }]);
  });
});
