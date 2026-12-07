import { describe, expect, it } from 'vitest';
import { ageBucket, agesOf, debtDynamics, debtorMatches, debtorView, EARLIER, gridCell, gridColumns, monthPick, passes, payPlan, pickedDue, toggleMonth } from './debtDesk';
import { debtorLateDays, debtQueue, groupDebts, spread, type DebtJob, type HistoryDue } from './debts';
import type { Customer, Order, Vehicle } from './types';

// Made-up debtors (v1.56): a fleet company on account and a person who pays at once.
const fleet = { id: 'gs', name: '', companyName: 'GULF STAR LOGISTICS', type: 'company', phone: '+971501234567' } as Customer;
const ahmed = { id: 'ah', name: 'Ahmed', type: 'individual', phone: '+971509990000' } as Customer;
const car = (id: string, number = '41002') => ({ id, make: 'Nissan', model: 'Urvan', plate: { emirate: 'DXB', code: 'R', number } }) as Vehicle;
// Invoices issued at noon in Dubai on the day.
const at = (day: string) => `${day}T08:00:00.000Z`;
const job = (n: number, c: Customer, dueFils: number, day: string, extra: Partial<DebtJob> = {}): DebtJob => ({
  order: { id: `o${n}`, number: n, stage: 'delivered' } as Order,
  vehicle: car(`v${n}`),
  customer: c,
  dueFils,
  totalFils: dueFils,
  since: at(day),
  number: `INV-2026-${n}`,
  ...extra,
});
const old = (id: string, date: string, dueFils: number): HistoryDue => ({ invoiceId: id, date, number: `A-${id}`, numberKind: 'invoice', plate: 'R 41008', vehicleId: '', totalFils: dueFils, dueFils });

const TODAY = '2026-12-05';
const debtors = groupDebts(
  [
    job(374, fleet, 87_725, '2026-09-27', { totalFils: 136_500 }),
    job(376, fleet, 47_775, '2026-10-01'),
    job(388, fleet, 23_625, '2026-11-02'),
    job(401, ahmed, 120_000, '2026-11-10', { dueDate: '2026-11-29' }),
    job(402, ahmed, 30_000, '2026-12-01'),
  ],
  [{ customer: fleet, dues: [old('h1', '2026-08-20', 50_000)] }],
);
const views = debtors.map((d) => debtorView(d, TODAY));
const gs = views.find((v) => v.id === 'gs')!;
const ah = views.find((v) => v.id === 'ah')!;

describe('how long past its term (the aging of a debt)', () => {
  it('is in four buckets: not past · 1–30 · 31–60 · 61+ days', () => {
    expect([0, 1, 30, 31, 60, 61, 400].map(ageBucket)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });
  it('a company on account — by its months’ terms (the pay day of the next month)', () => {
    // August — due 15/09 (81 days), September — 15/10 (51), October — 15/11 (20), November — 15/12 (not yet).
    expect(gs.months.map((m) => [m.month, m.term, m.lateDays])).toEqual([
      ['2026-08', '2026-09-15', 81],
      ['2026-09', '2026-10-15', 51],
      ['2026-10', '2026-11-15', 20],
      ['2026-11', '2026-12-15', 0],
    ]);
    expect(gs.ages).toEqual([23_625, 47_775, 87_725, 50_000]);
    expect(gs.lateFils).toBe(gs.totalFils - 23_625);
  });
  it('a person at once — by the day signed on each paper; none signed — not past', () => {
    expect(ah.items.map((i) => [i.key, i.term, i.lateDays, i.bucket])).toEqual([
      ['o401', '2026-11-29', 6, 1],
      ['o402', undefined, 0, 0],
    ]);
  });
  it('says what «Долги» says: the days past its furthest term and the same total', () => {
    for (const d of debtors) {
      const v = debtorView(d, TODAY);
      expect(v.lateDays).toBe(debtorLateDays(d, TODAY));
      expect(v.ages.reduce((a, b) => a + b, 0)).toBe(d.totalFils);
    }
    expect(agesOf(views)).toEqual([53_625, 167_775, 87_725, 50_000]);
  });
  it('a month’s invoices carry their number, car and what they came to', () => {
    const sep = gs.months[1];
    expect(sep.items[0]).toMatchObject({ number: 'INV-2026-374', jobNo: 374, totalFils: 136_500, dueFils: 87_725, vehicle: { make: 'Nissan' } });
    expect(gs.months[0].items[0]).toMatchObject({ key: 'h:h1', number: 'A-h1', plateText: 'R 41008' });
  });
});

describe('picking invoices', () => {
  it('a month all, some or none; a tap on it picks all — or, all picked, lets them go', () => {
    const nov = gs.months[3];
    expect(monthPick(nov, new Set())).toBe('none');
    const on = toggleMonth(gs.months[1], new Set());
    expect(monthPick(gs.months[1], on)).toBe('all');
    expect(monthPick(gs.months[1], toggleMonth(gs.months[1], on))).toBe('none');
    expect(pickedDue(gs, on)).toBe(87_725);
  });
});

describe('what a payment would do, before it is written', () => {
  it('spreads as the payment itself does: the same queue, the invoices picked first', () => {
    const d = debtors.find((x) => x.customer.id === 'gs')!;
    const queue = debtQueue(
      d.cars.flatMap((c) => c.jobs),
      d.history.flatMap((m) => m.dues),
    );
    for (const [sum, picked] of [
      [100_000, []],
      [60_000, ['o388']],
      [500_000, ['o376', 'o374']],
    ] as [number, string[]][]) {
      const plan = payPlan(gs, sum, picked);
      const real = spread(sum, queue, picked);
      expect(plan.parts.map((p) => [p.item.key, p.amountFils])).toEqual(real.parts.map((p) => [p.key, p.amountFils]));
      expect(plan.restFils).toBe(real.restFils);
    }
  });
  it('says what is left after it and the months it closes', () => {
    const plan = payPlan(gs, 50_000 + 87_725 + 10_000);
    expect(plan.closes).toEqual(['2026-08', '2026-09']);
    expect(plan.parts.map((p) => p.whole)).toEqual([true, true, false]);
    expect(plan.leftFils).toBe(gs.totalFils - 147_725);
    // Over the debt: the rest is money in with no debt to it.
    expect(payPlan(gs, gs.totalFils + 1_000).restFils).toBe(1_000);
  });
});

describe('finding and filtering debtors', () => {
  it('by name, phone, plate, invoice or job number', () => {
    expect(debtorMatches(gs, 'gulf')).toBe(true);
    expect(debtorMatches(gs, '050 123 4567')).toBe(true);
    expect(debtorMatches(gs, '055 000 1111')).toBe(false);
    expect(debtorMatches(gs, '1234567')).toBe(true);
    expect(debtorMatches(gs, 'R 41002')).toBe(true);
    expect(debtorMatches(gs, 'inv-2026-376')).toBe(true);
    expect(debtorMatches(gs, '388')).toBe(true);
    expect(debtorMatches(ah, 'gulf')).toBe(false);
  });
  it('late, companies, people, a bucket, a promise', () => {
    expect(views.filter((v) => passes(v, 'company')).map((v) => v.id)).toEqual(['gs']);
    expect(views.filter((v) => passes(v, 'person')).map((v) => v.id)).toEqual(['ah']);
    expect(views.filter((v) => passes(v, 'age3')).map((v) => v.id)).toEqual(['gs']);
    expect(views.filter((v) => passes(v, 'late')).length).toBe(2);
    expect(passes({ ...ah, customer: { ...ahmed, debtPromise: { day: '2026-12-10', at: '' } } }, 'promised')).toBe(true);
    expect(passes(ah, 'promised')).toBe(false);
  });
});

describe('the grid: customers by month', () => {
  it('the latest months each a column, the older ones together', () => {
    expect(gridColumns(views)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    const cols = gridColumns(views, 2);
    expect(cols).toEqual([EARLIER, '2026-11', '2026-12']);
    expect(gridCell(gs, EARLIER, cols)).toEqual({ dueFils: 50_000 + 87_725 + 47_775, late: true, months: ['2026-08', '2026-09', '2026-10'] });
    expect(gridCell(gs, '2026-11', cols)).toEqual({ dueFils: 23_625, late: false, months: ['2026-11'] });
    expect(gridCell(ah, '2026-12', cols).dueFils).toBe(30_000);
  });
});

describe('the debt month by month', () => {
  it('what was invoiced, paid, and owed at the end of each month', () => {
    const flows = [
      { billed: [{ date: '2026-10-03', fils: 100_000 }], paid: [{ date: '2026-10-03', fils: 20_000 }, { date: '2026-11-20', fils: 80_000 }] },
      { billed: [{ date: '2026-11-02', fils: 50_000 }], paid: [] },
      // Paid over: not money owed in another invoice's place.
      { billed: [{ date: '2026-09-10', fils: 10_000 }], paid: [{ date: '2026-09-10', fils: 15_000 }] },
    ];
    expect(debtDynamics(flows, ['2026-09', '2026-10', '2026-11'])).toEqual([
      { month: '2026-09', billedFils: 10_000, paidFils: 15_000, endFils: 0 },
      { month: '2026-10', billedFils: 100_000, paidFils: 20_000, endFils: 80_000 },
      { month: '2026-11', billedFils: 50_000, paidFils: 80_000, endFils: 50_000 },
    ]);
  });
});
