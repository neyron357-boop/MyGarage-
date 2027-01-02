import { describe, expect, it } from 'vitest';
import { financeOps, opKey, type FinContext, type MoneyTagLike } from './finance';
import { buildLedger, type LedgerInput } from './ledger';
import { groupOf, moneyOf, moneySteps, stepBy, toReturn } from './monthMoney';
import { profitBook, unpaidCars } from './reports';
import type { CashClosing, CashMovement, CreditPayment, Expense, Income, Invoice, Order, OrderItem, Payment } from './types';

/* v1.167 — №6, variant 1 «Пришло − ушло»: the net profit of any days is the money that came less the money that went. All invented. */

const CATS = { partsCategoryId: 'parts', outsideCategoryIds: ['sub'] };
const codes = new Map([['parts', 'parts'], ['sub', 'subcontract'], ['rent', 'rent'], ['salaries', 'salaries'], ['tools', 'tools'], ['debts', 'debts']]);
let n = 0;
const pay = (date: string, aed: number, more: Partial<Payment> = {}) => ({ id: `p${++n}`, orderId: 'o1', customerId: 'c', kind: 'payment', method: 'cash', amountFils: aed * 100, receiptNumber: '', receivedAt: `${date}T08:00:00.000Z`, ...more }) as Payment;
const income = (date: string, category: string, aed: number, more: Partial<Income> = {}) => ({ id: `n${++n}`, date, category, amountFils: aed * 100, method: 'cash', createdAt: `${date}T07:00:00.000Z`, ...more }) as Income;
const spent = (date: string, categoryId: string, aed: number, more: Partial<Expense> = {}) => ({ id: `e${++n}`, date, categoryId, amountFils: aed * 100, vatFils: 0, method: 'cash', createdAt: `${date}T07:00:00.000Z`, ...more }) as Expense;
const repaid = (e: Expense, date: string, aed: number, more: Partial<CreditPayment> = {}) => ({ id: `r${++n}`, expenseId: e.id, date, amountFils: aed * 100, method: 'cash', paidAt: `${date}T09:00:00.000Z`, ...more }) as CreditPayment;
const moved = (date: string, direction: 'in' | 'out', reason: string, aed: number) => ({ id: `m${++n}`, at: `${date}T09:00:00.000Z`, direction, reason, amountFils: aed * 100 }) as CashMovement;

const book = (more: Partial<LedgerInput>, tags: Record<string, MoneyTagLike> = {}, took: Parameters<typeof financeOps>[2] = []) => {
  const ledger = buildLedger({ cashStartFils: 50_000, cardStartFils: 70_000, payments: [], incomes: [], expenses: [], movements: [], closings: [], orders: [], ...more });
  const ctx: FinContext = { owner: { names: ['Emil'], categories: ['emil'], confirmed: true }, expenseCodes: codes, tags: new Map(Object.entries(tags)), recordedAt: new Map(), receipts: new Set() };
  return { ledger, ops: financeOps(ledger.entries, ctx, took) };
};
const sums = (r: ReturnType<typeof moneyOf>) => Object.fromEntries([...r.in, ...r.out].filter((g) => g.fils).map((g) => [g.key, g.fils / 100]));

describe('came less went (v1.167)', () => {
  it('the owner paid a debt or a voucher himself — said with what he paid; a voucher of a later day leaves the days as they were', () => {
    const a = spent('2027-03-02', 'parts', 500, { method: 'credit' });
    const b = spent('2027-03-03', 'parts', 300, { method: 'credit' });
    const none = { id: '' } as Expense;
    const v = repaid(none, '2027-04-02', 300, { voucher: { vendor: 'Test Spares' } });
    const { ops } = book({ expenses: [a, b], creditPayments: [repaid(a, '2027-03-10', 500, { method: 'outside' }), repaid(none, '2027-03-11', 80, { method: 'outside', voucher: { vendor: 'Test Spares' } }), v, repaid(b, '2027-04-02', 300, { voucherId: v.id })] });
    const r = moneyOf(ops.filter((o) => o.date <= '2027-03-31'), CATS, '2027-03-31');
    expect(r.past).toEqual({ tookFils: 0, paidFils: 58_000 });
    expect(r.out.map((g) => [g.key, g.fils, g.creditFils])).toEqual([['parts', 0, 30_000]]);
  });

  it('everything received — a prepayment too — less everything paid, each in its line', () => {
    const credit = spent('2027-03-05', 'parts', 900, { method: 'credit' });
    const older = spent('2027-02-05', 'parts', 400, { method: 'credit' });
    const { ops } = book({
      payments: [pay('2027-03-02', 1000), pay('2027-03-03', 300, { kind: 'prepayment', method: 'transfer' }), pay('2027-03-04', 50, { kind: 'refund' })],
      incomes: [income('2027-03-04', 'debt', 250), income('2027-03-06', 'other', 70), income('2027-03-07', 'emil', 5000), income('2027-03-08', 'sales', 20, { method: 'outside' as never })],
      expenses: [spent('2027-03-02', 'parts', 200), spent('2027-03-02', 'sub', 80), spent('2027-03-09', 'rent', 500, { method: 'transfer' }), spent('2027-03-10', 'salaries', 350), spent('2027-03-11', 'tools', 40), spent('2027-03-12', 'debts', 60), spent('2027-03-12', 'tools', 33, { method: 'outside' as never }), credit, older],
      creditPayments: [repaid(older, '2027-03-15', 150), repaid(credit, '2027-03-16', 100)],
      movements: [moved('2027-03-14', 'in', 'supplier_refund', 25), moved('2027-03-14', 'out', 'collection', 600), moved('2027-03-14', 'out', 'parts_purchase', 15)],
    });
    const r = moneyOf(ops.filter((o) => o.date >= '2027-03-01'), CATS);
    expect(sums(r)).toEqual({ paid: 1250, prepaid: 300, other: 70, shopBack: 25, parts: 465, outside: 80, staff: 350, rent: 500, rest: 40, debts: 60, refunds: 50 });
    expect([r.inFils, r.outFils, r.net]).toEqual([164_500, 154_500, 10_000]);
    // Bought on credit and not given back in these days: said, not counted.
    expect(r.out.find((g) => g.key === 'parts')!.creditFils).toBe(80_000);
    // The owner's own money is neither; what he took and paid himself never came to us.
    expect(r.aside).toEqual({ owner: 500_000, returned: -60_000 });
    expect(r.past).toEqual({ tookFils: 2_000, paidFils: 3_300 });
    expect(r.purse.cash + r.purse.bank).toBe(r.net + 440_000);
  });

  it('a type set by hand moves the sum; only proposed — it does not', () => {
    const own = income('2027-03-01', 'other', 800);
    const few = income('2027-03-01', 'other', 0.5);
    const e = spent('2027-03-02', 'tools', 90, { vendor: 'Emil' });
    const plain = book({ incomes: [own, few], expenses: [e] });
    expect(plain.ops.filter((o) => o.proposal)).toHaveLength(2);
    expect(moneyOf(plain.ops, CATS).net).toBe(80_050 - 9_000);
    const said = book({ incomes: [own, few], expenses: [e] }, { [opKey('income', own.id)]: { type: 'owner_cash_advance' }, [opKey('expense', e.id)]: { type: 'cash_returned_to_owner' } });
    expect(moneyOf(said.ops, CATS).net).toBe(50);
  });

  it('paid from a voucher: the money went when the voucher was bought — once, and nothing is on credit', () => {
    const e = spent('2027-03-05', 'parts', 120, { method: 'credit' });
    const v = { id: 'v1', expenseId: '', voucher: { vendor: 'Shop' }, date: '2027-03-01', paidAt: '2027-03-01T09:00:00.000Z', amountFils: 50_000, method: 'cash' } as unknown as CreditPayment;
    const r = moneyOf(book({ expenses: [e], creditPayments: [v, repaid(e, '2027-03-05', 120, { voucherId: 'v1' })] }).ops, CATS);
    expect(sums(r)).toEqual({ parts: 500 });
    expect(r.out[0].creditFils).toBe(0);
  });

  it('two months and less — by days, longer — by months', () => {
    expect([stepBy('2026-12-01', '2026-12-31'), stepBy('2026-12-01', '2027-01-31'), stepBy('2026-12-01', '2027-02-01')]).toEqual(['day', 'day', 'month']);
  });

  it('ties with the cash and the account to the fils, the days add up, every operation stands once — five hundred made-up books', () => {
    let seed = 7;
    const rnd = (k: number) => ((seed = (seed * 48_271) % 2_147_483_647), seed % k);
    const day = () => `2027-0${2 + rnd(2)}-${String(1 + rnd(28)).padStart(2, '0')}`;
    const some = <T,>(k: number, f: () => T): T[] => Array.from({ length: rnd(k) }, f);
    const way = () => ['cash', 'card', 'transfer', 'cheque', 'outside'][rnd(5)] as never;
    for (let i = 0; i < 500; i++) {
      const expenses = some(12, () => spent(day(), ['parts', 'sub', 'rent', 'salaries', 'tools', 'debts'][rnd(6)], 1 + rnd(900), { method: rnd(4) ? way() : 'credit', ...(rnd(6) ? {} : { vendor: 'Emil' }) }));
      const { ledger, ops } = book(
        {
          payments: some(9, () => pay(day(), 1 + rnd(2000), { method: way(), kind: ['payment', 'prepayment', 'refund'][rnd(3)] as never })),
          incomes: some(6, () => income(day(), ['debt', 'other', 'emil', 'sales'][rnd(4)], 1 + rnd(3000) / 7, { method: way() })).map((x) => ({ ...x, amountFils: Math.round(x.amountFils) })),
          expenses,
          creditPayments: expenses.filter((e) => e.method === 'credit' && rnd(2)).map((e) => repaid(e, day(), e.amountFils / 200, { method: ['cash', 'card'][rnd(2)] as never })),
          movements: some(5, () => moved(day(), rnd(2) ? 'in' : 'out', ['collection', 'adjustment', 'supplier_refund', 'refund', 'other', 'parts_purchase'][rnd(6)], 1 + rnd(300))),
          closings: some(3, () => ({ id: `c${++n}`, date: day(), closedAt: `${day()}T18:00:00.000Z`, actualFils: 1000, diffFils: rnd(900) - 450 }) as CashClosing),
        },
        Object.fromEntries(expenses.slice(0, 2).map((e) => [opKey('expense', e.id), { type: (['internal_transfer', 'customer_refund', 'credit_repayment'] as const)[rnd(3)] }])),
        rnd(3) ? [] : [{ orderId: 'x', at: '2027-02-10T08:00:00.000Z', fils: 700 }],
      );
      const r = moneyOf(ops, CATS);
      const aside = Object.values(r.aside).reduce((s, x) => s + x, 0);
      // (The book's own card balance leaves spending out: the account is added up from its lines.)
      const bank = ledger.entries.filter((e) => e.purse === 'card').reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0);
      expect(r.purse).toEqual({ cash: ledger.cash - 50_000, bank });
      expect(r.purse.cash + r.purse.bank).toBe(r.net + aside);
      expect(r.in.reduce((s, g) => s + g.fils, 0) - r.out.reduce((s, g) => s + g.fils, 0)).toBe(r.net);
      const stands = [...r.in, ...r.out].flatMap((g) => g.ops.map((o) => o.key));
      expect(new Set(stands).size).toBe(stands.length);
      expect(stands.length).toBe(ops.filter((o) => groupOf(o, CATS)).length);
      for (const by of ['day', 'month'] as const) {
        const steps = moneySteps(ops, CATS, by);
        expect([steps.reduce((s, x) => s + x.in, 0), steps.reduce((s, x) => s + x.out, 0)]).toEqual([r.inFils, r.outFils]);
        for (const s of steps) expect(moneyOf(ops.filter((o) => o.date.startsWith(s.at)), CATS).net).toBe(s.in - s.out);
      }
    }
  });
});

describe('what is still to come back (v1.167)', () => {
  const order = (id: string, more: Partial<Order> = {}) => ({ id, number: id, customerId: 'c', vehicleId: `v${id}`, stage: 'in_progress', complaint: '', createdAt: '2027-03-01T06:00:00.000Z', arrivedAt: '2027-03-01T06:00:00.000Z', updatedAt: '', docLanguage: 'en', ...more }) as Order;
  const invoice = (orderId: string, aed: number) =>
    ({ id: `inv-${orderId}`, number: `INV-2027-${orderId}`, type: 'simplified_tax_invoice', orderId, issuedAt: '2027-03-10T08:00:00.000Z', seller: { name: 's' }, buyer: { name: 'b' }, lines: [], subtotalFils: aed * 100, vatFils: 0, totalFils: aed * 100, currency: 'AED', status: 'issued' }) as unknown as Invoice;
  let by: ReturnType<typeof toReturn>['by'] = {};
  const back = (x: { orders: Order[]; invoices?: Invoice[]; payments?: Payment[]; expenses: Expense[]; creditPayments?: CreditPayment[]; items?: OrderItem[]; refunds?: Income[] }, from = '2027-03-01', to = '2027-03-31') => {
    const cars = unpaidCars(profitBook({ orders: x.orders, invoices: x.invoices ?? [], items: x.items ?? [], expenses: x.expenses, payments: x.payments ?? [], refunds: (x.refunds ?? []).map((i) => ({ orderId: i.orderId, amountFils: i.amountFils, at: i.createdAt })), closings: [], incomes: [], ...CATS }));
    const r = toReturn(book({ payments: x.payments ?? [], expenses: x.expenses, creditPayments: x.creditPayments, orders: x.orders, incomes: x.refunds ?? [] }).ops, CATS, cars, from, to);
    expect(Object.values(r.by).reduce((s, x) => s + x, 0)).toBe(r.fils);
    by = r.by;
    return Object.fromEntries(r.jobs.map((j) => [j.orderId, j.fils / 100]));
  };

  it('the parts of cars nobody paid for; paid, closed for nothing, gone — nothing comes', () => {
    const on = (id: string, aed: number) => spent('2027-03-05', 'parts', aed, { orderId: id });
    expect(
      back({
        orders: [order('1'), order('2'), order('3'), order('4', { waived: { at: '2027-03-12T08:00:00.000Z', fils: 500 } as never }), order('5', { stage: 'cancelled' as never })],
        invoices: [invoice('2', 900), invoice('3', 900), invoice('4', 500)],
        payments: [pay('2027-04-02', 900, { orderId: '3' })],
        expenses: [on('1', 100), on('2', 200), on('3', 300), on('4', 400), on('5', 500), spent('2027-03-05', 'rent', 1000)],
      }),
    ).toEqual({ 1: 100, 2: 200 });
  });

  it('a part of it paid — only what it has not covered; never more than the invoice still asks', () => {
    const on = (id: string, aed: number) => spent('2027-03-05', 'parts', aed, { orderId: id });
    expect(
      back({
        orders: [order('1'), order('2'), order('3'), order('4')],
        invoices: [invoice('1', 1000), invoice('2', 1000), invoice('3', 250)],
        payments: [pay('2027-03-11', 150, { orderId: '1' }), pay('2027-03-11', 600, { orderId: '2' }), pay('2027-03-04', 70, { orderId: '4', kind: 'prepayment' })],
        expenses: [on('1', 400), on('2', 400), on('3', 700), on('4', 100)],
      }),
    ).toEqual({ 1: 250, 3: 250, 4: 30 });
  });

  it('only what was paid in these very days: on credit — when it is given back', () => {
    const credit = spent('2027-02-20', 'parts', 300, { orderId: '1', method: 'credit' });
    const x = { orders: [order('1')], expenses: [credit, spent('2027-02-21', 'parts', 50, { orderId: '1' })], creditPayments: [repaid(credit, '2027-03-03', 120)] };
    expect(back(x)).toEqual({ 1: 120 });
    expect(back({ ...x, creditPayments: [] })).toEqual({});
    expect(back(x, '2027-02-01')).toEqual({ 1: 170 });
    expect(back(x, '2027-02-01', '2027-02-28')).toEqual({ 1: 50 });
  });

  it('a prepayment covers what was paid, not what is still owed to the shop; the months add up', () => {
    const credit = spent('2027-03-02', 'parts', 1000, { orderId: '1', method: 'credit' });
    const x = { orders: [order('1')], payments: [pay('2027-03-04', 400, { orderId: '1', kind: 'prepayment' })], expenses: [credit, spent('2027-03-03', 'parts', 300, { orderId: '1' })] };
    expect(back(x)).toEqual({});
    const later = { ...x, creditPayments: [repaid(credit, '2027-04-05', 1000)] };
    expect(back(later)).toEqual({});
    expect(back(later, '2027-04-01', '2027-04-30')).toEqual({ 1: 900 });
    expect(back(later, '2027-03-01', '2027-04-30')).toEqual({ 1: 900 });
  });

  it('what the shop gave back is not to come from the customer too', () => {
    const x = { orders: [order('1')], expenses: [spent('2027-03-02', 'parts', 1000, { orderId: '1' })] };
    expect(back({ ...x, refunds: [income('2027-03-05', 'supplier_refund', 700, { orderId: '1' })] })).toEqual({ 1: 300 });
  });

  it('each line of «Ушло» says its own: the parts paid first are covered first', () => {
    const x = { orders: [order('1')], payments: [pay('2027-03-04', 250, { orderId: '1', kind: 'prepayment' })], expenses: [spent('2027-03-02', 'parts', 200, { orderId: '1' }), spent('2027-03-06', 'sub', 400, { orderId: '1' })] };
    expect(back(x)).toEqual({ 1: 350 });
    expect(by).toEqual({ outside: 35_000 });
    expect(back({ ...x, payments: [] })).toEqual({ 1: 600 });
    expect(by).toEqual({ outside: 40_000, parts: 20_000 });
  });

  it('a part out of a voucher — on the voucher’s day', () => {
    const part = spent('2027-04-02', 'parts', 500, { orderId: '1', method: 'credit' });
    const voucher = repaid({ id: '' } as Expense, '2027-03-05', 800, { voucher: { vendor: 'Test Spares' } });
    const x = { orders: [order('1')], expenses: [part], creditPayments: [voucher, repaid(part, '2027-04-02', 500, { voucherId: voucher.id })] };
    expect(back(x)).toEqual({ 1: 500 });
    expect(back(x, '2027-04-01', '2027-04-30')).toEqual({});
  });

  it('a job split in two: the first paid, the second not — its part is still to come', () => {
    const line = (orderId: string, aed: number) => ({ id: `i${++n}`, orderId, kind: 'part', block: 'A', titleEn: 'PART', qty: 1, unitPriceFils: aed * 200, costPriceFils: aed * 100, vatRateBp: 0, approvalState: 'approved', purchaseVatFils: 0 }) as unknown as OrderItem;
    const two = order('2', { copyOf: { id: '1' } as never });
    const x = { orders: [order('1'), two], items: [line('1', 400), line('2', 600)], expenses: [spent('2027-03-02', 'parts', 1000, { orderId: '1' })], payments: [pay('2027-03-11', 800, { orderId: '1' })] };
    expect(back({ ...x, invoices: [invoice('1', 800)] })).toEqual({ 2: 600 });
    expect(back({ ...x, invoices: [invoice('1', 800), invoice('2', 1200)] })).toEqual({ 2: 600 });
  });

  it('a job split in two, a receipt on each: what one owes the shop is not the other’s', () => {
    const two = order('2', { copyOf: { id: '1' } as never });
    const x = { orders: [order('1'), two], invoices: [invoice('1', 840), invoice('2', 1260)], payments: [pay('2027-03-11', 840, { orderId: '1' })] };
    const parts = (a: Partial<Expense>, b: Partial<Expense>) => [spent('2027-03-02', 'parts', 400, { orderId: '1', ...a }), spent('2027-03-03', 'parts', 600, { orderId: '2', ...b })];
    expect(back({ ...x, expenses: parts({}, {}) })).toEqual({ 2: 600 });
    expect(back({ ...x, expenses: parts({}, { method: 'credit' }) })).toEqual({});
    expect(back({ ...x, expenses: parts({ method: 'credit' }, {}) })).toEqual({ 2: 600 });
    expect(back({ ...x, expenses: parts({ method: 'outside' }, {}) })).toEqual({ 2: 600 });
    expect(back({ ...x, invoices: [invoice('1', 840)], expenses: parts({ method: 'credit' }, {}) })).toEqual({ 2: 600 });
    expect(back({ ...x, expenses: parts({}, {}), refunds: [income('2027-03-05', 'supplier_refund', 250, { orderId: '2' })] })).toEqual({ 2: 350 });
  });
});
