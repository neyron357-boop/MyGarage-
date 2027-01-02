import { describe, expect, it } from 'vitest';
import { broughtBy, carriedTo, marketerAsks, marketerAt, marketerNow, stepsMoved, withMarketer } from './marketers';
import { profitBook, reportOf, type ReportInput } from './reports';
import type { Customer, Invoice, Marketer, Order, OrderItem, Payment } from './types';

/* v1.172 — whose a customer is and what a marketer's customers brought. Everything here is invented. */
const order = (id: string, customerId: string, day: string, more: Partial<Order> = {}) =>
  ({ id, number: 1, customerId, vehicleId: `v-${customerId}`, stage: 'delivered', complaint: '', createdAt: `${day}T06:00:00.000Z`, arrivedAt: `${day}T06:00:00.000Z`, ...more }) as unknown as Order;
const invoice = (orderId: string, day: string, aed: number) =>
  ({ id: `inv-${orderId}`, number: `T-${orderId}`, type: 'simplified_tax_invoice', orderId, issuedAt: `${day}T08:00:00.000Z`, status: 'issued', lines: [], subtotalFils: aed * 100, vatFils: 0, totalFils: aed * 100 }) as unknown as Invoice;
const part = (orderId: string, cost: number) =>
  ({ id: `i-${orderId}`, orderId, kind: 'part', titleRu: '', titleEn: 'PART', qty: 1, unit: 'pcs', unitPriceFils: 100_000, costPriceFils: cost * 100, discountFils: 0, vatRateBp: 0, approvalState: 'approved', block: 'A' }) as unknown as OrderItem;
let n = 0;
const paid = (orderId: string, day: string, aed: number, more: Partial<Payment> = {}) => ({ id: `p${++n}`, orderId, customerId: '', kind: 'payment', method: 'cash', amountFils: aed * 100, receivedAt: `${day}T09:00:00.000Z`, ...more }) as unknown as Payment;
const garage = (more: Partial<ReportInput>) => profitBook({ orders: [], invoices: [], items: [], expenses: [], payments: [], closings: [], incomes: [], ...more });
const M: Marketer[] = [
  { id: 'a', name: 'Test A', createdAt: '' },
  { id: 'b', name: 'Test B', createdAt: '' },
];
const who = (id: string, marketer?: Customer['marketer']) => ({ id, marketer });
const short = (rows: ReturnType<typeof broughtBy>) => rows.map((r) => [r.id ?? 'garage', r.profit / 100, r.due / 100, r.customers.length, r.fresh]);

describe('whose a customer is', () => {
  it('written down for the first time — with every job there was; changed — from then on, or all over', () => {
    const first = withMarketer(undefined, 'a', 'always');
    expect(first).toEqual([{ id: 'a', from: '' }]);
    const moved = withMarketer(first, 'b', '2027-03-10T00:00:00.000Z');
    expect([marketerAt(moved, '2027-03-09T23:59:59.000Z'), marketerAt(moved, '2027-03-10T00:00:00.000Z'), marketerNow({ marketer: moved })]).toEqual(['a', 'b', 'b']);
    expect(withMarketer(moved, 'b', 'always')).toEqual([{ id: 'b', from: '' }]);
    const off = withMarketer(moved, undefined, '2027-04-01T00:00:00.000Z');
    expect([marketerNow({ marketer: off }), marketerAt(off, '2027-03-15')]).toEqual([undefined, 'b']);
    expect(withMarketer(moved, undefined, 'always')).toBeUndefined();
  });
  it('the same one again changes nothing; the order of the steps does not matter', () => {
    const s = [{ id: 'a', from: '' }];
    expect(withMarketer(s, 'a', '2027-03-10')).toEqual(s);
    expect(withMarketer(undefined, undefined, '2027-03-10')).toBeUndefined();
    expect(marketerNow({ marketer: [{ id: 'b', from: '2027-03-10' }, { id: 'a', from: '' }] })).toBe('b');
  });
  it('asks only when somebody was written down and there are jobs — also after «Гараж»', () => {
    expect([marketerAsks({}, 5), marketerAsks({ marketer: [{ id: 'a', from: '' }] }, 0), marketerAsks({ marketer: [{ id: 'a', from: '' }] }, 1), marketerAsks({ marketer: [{ id: 'a', from: '' }, { from: '2027-03-10' }] }, 1)]).toEqual([false, false, true, true]);
  });
});

describe('what their customers brought', () => {
  const book = garage({
    orders: [order('1', 'c1', '2027-02-10'), order('2', 'c1', '2027-03-05'), order('3', 'c2', '2027-03-06'), order('4', 'c3', '2027-03-07'), order('5', 'c2', '2027-03-08', { stage: 'in_progress' } as Partial<Order>)],
    invoices: [invoice('1', '2027-02-10', 500), invoice('2', '2027-03-05', 1000), invoice('3', '2027-03-06', 800), invoice('4', '2027-03-07', 300)],
    items: [part('2', 400), part('3', 100)],
    payments: [paid('1', '2027-02-11', 500), paid('2', '2027-03-06', 1000), paid('3', '2027-03-07', 200), paid('4', '2027-03-08', 300), paid('5', '2027-03-08', 50)],
  });
  const customers = [who('c1', [{ id: 'a', from: '' }]), who('c2', [{ id: 'b', from: '' }]), who('c3')];

  it('a month: paid less the cars’ cost, by customer; what is still owed apart; who came first', () => {
    const rows = broughtBy(book, customers, M, '2027-03-01', '2027-03-31', '2027-03-20');
    expect(short(rows)).toEqual([
      ['a', 600, 0, 1, 0],
      ['b', 100, 600, 1, 1],
      ['garage', 300, 0, 1, 1],
    ]);
    expect(rows[0].customers[0].jobs.map((j) => j.orderId)).toEqual(['2']);
    // The rows are «Инвойсы» to the fils.
    expect(rows.reduce((s, r) => s + r.profit, 0)).toBe(reportOf(book, '2027-03-01', '2027-03-31').invoicesProfit);
  });
  it('a month gone: no debts of today in it; the whole time — every job', () => {
    expect(short(broughtBy(book, customers, M, '2027-02-01', '2027-02-28', '2027-03-20'))).toEqual([
      ['a', 500, 0, 1, 1],
      ['b', 0, 0, 0, 0],
      ['garage', 0, 0, 0, 0],
    ]);
    expect(broughtBy(book, customers, M, '2000-01-01', '2027-03-20', '2027-03-20')[0].profit).toBe(110_000);
  });
  it('changed in March: the job before stays with the one of then', () => {
    const moved = [who('c1', [{ id: 'a', from: '' }, { id: 'b', from: '2027-03-01T00:00:00.000Z' }])];
    const rows = broughtBy(book, moved, M, '2000-01-01', '2027-03-20', '2027-03-20');
    expect(rows.find((r) => r.id === 'a')!.profit).toBe(50_000);
    expect(rows.find((r) => r.id === 'b')!.profit).toBe(60_000);
  });
  it('a copy is its original’s visit: with the one of then', () => {
    const b = garage({
      orders: [order('1', 'c1', '2027-02-10'), order('1b', 'c1', '2027-03-05', { copyOf: { id: '1', number: 1 } } as unknown as Partial<Order>)],
      invoices: [invoice('1b', '2027-03-05', 200)],
      payments: [paid('1b', '2027-03-05', 200)],
    });
    const rows = broughtBy(b, [who('c1', [{ id: 'a', from: '' }, { id: 'b', from: '2027-03-01' }])], M, '2027-03-01', '2027-03-31', '2027-03-31');
    expect(rows.find((r) => r.id === 'a')!.profit).toBe(20_000);
  });
  it('hidden: gone from the list with nothing in it, there with money; one not known here — the garage’s', () => {
    const hidden = [{ ...M[0], hiddenAt: 'x' }, { ...M[1], hiddenAt: 'x' }];
    expect(broughtBy(book, customers, hidden, '2027-02-01', '2027-02-28', '2027-03-20').map((r) => r.id)).toEqual(['a', undefined]);
    expect(broughtBy(book, customers, [], '2027-03-01', '2027-03-31', '2027-03-20').map((r) => [r.id, r.profit])).toEqual([[undefined, 100_000]]);
  });
  it('closed without payment: not waited for', () => {
    const b = garage({ orders: [order('1', 'c1', '2027-03-05', { waived: { at: '2027-03-06T08:00:00.000Z', fils: 90_000 } } as Partial<Order>)], invoices: [invoice('1', '2027-03-05', 900)] });
    expect(broughtBy(b, customers, M, '2027-03-01', '2027-03-31', '2027-03-20')[0].due).toBe(0);
  });
});

describe('carried from a customer nobody had written down', () => {
  it('one who is somebody’s, or the garage’s by a later word, stays', () => {
    expect(carriedTo(undefined, 'a', '2')).toEqual([{ id: 'a', from: '2' }]);
    expect(carriedTo([{ id: 'a', from: '5' }, { id: 'b', from: '7' }], 'a', '2')).toEqual([{ id: 'a', from: '2' }, { id: 'b', from: '7' }]);
    expect(carriedTo([{ id: 'b', from: '5' }], 'a', '2')).toEqual([{ id: 'b', from: '5' }]);
    expect(carriedTo([{ id: 'b', from: '' }, { from: '5' }], 'a', '2')).toEqual([{ id: 'b', from: '' }, { from: '5' }]);
    expect(carriedTo([{ id: 'b', from: '' }, { from: '5' }], 'a', '6')).toEqual([{ id: 'b', from: '' }, { from: '5' }, { id: 'a', from: '6' }]);
  });
  it('a job moved back takes its step along, not past the one before and not forward', () => {
    expect(stepsMoved([{ id: 'a', from: '5' }], '5', '3')).toEqual([{ id: 'a', from: '3' }]);
    expect(stepsMoved([{ id: 'a', from: '5' }], '5', '6')).toBeUndefined();
    expect(stepsMoved([{ id: 'b', from: '4' }, { id: 'a', from: '5' }], '5', '3')).toBeUndefined();
    expect(stepsMoved([{ id: 'a', from: '' }], '5', '3')).toBeUndefined();
  });
});
