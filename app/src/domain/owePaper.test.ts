import { describe, expect, it } from 'vitest';
import { MOST_ITEMS, oweLedger, onePaperOnce, numberAndNote, owePaper, paidAtOnce, pricesOf } from './owePaper';

/* What the garage owes, laid out for the owner (v1.119, №141–№142) — on made-up purchases. */

const buy = (id: string, date: string, amountFils: number, more: object = {}) => ({ id, date, createdAt: `${date}T08:00:00.000Z`, categoryId: 'parts', amountFils, ...more });
const pay = (id: string, date: string, amountFils: number, paidAt = `${date}T09:00:00.000Z`, method: 'cash' | 'card' = 'cash') => ({ id, date, method, amountFils, paidAt });

describe('owePaper', () => {
  it('two purchases, nothing paid: what each was for, the paper’s number, the sums', () => {
    const p = owePaper([
      { expense: buy('b', '2026-12-22', 4_730, { note: '#90317', lines: [{ name: 'LOWER ARM BUSH', qty: 1 }], orderId: 'o1' }), paid: [], leftFils: 4_730 },
      { expense: buy('a', '2026-12-20', 19_430, { note: '#5550101 · by taxi', lines: [{ name: 'BUMPER ASSY', qty: 2 }] }), paid: [], leftFils: 19_430 },
    ]);
    expect(p.rows.map((r) => [r.id, r.number, r.items, r.note, r.orderId])).toEqual([
      ['a', '#5550101', ['BUMPER ASSY ×2'], 'by taxi', undefined],
      ['b', '#90317', ['LOWER ARM BUSH'], undefined, 'o1'],
    ]);
    expect([p.totalFils, p.paidFils, p.leftFils]).toEqual([24_160, 0, 24_160]);
    // one month: no months
    expect(p.months).toEqual([]);
  });

  it('paid in part (№142): the total, each payment, what is left', () => {
    const paid = [pay('p2', '2026-12-23', 5_000, undefined, 'card'), pay('p1', '2026-12-22', 10_000)];
    const p = owePaper([{ expense: buy('a', '2026-12-22', 16_810), paid, leftFils: 1_810 }], paid);
    expect(p.rows[0]).toMatchObject({ totalFils: 16_810, paidFils: 15_000, leftFils: 1_810 });
    expect(p.rows[0].paid).toEqual([
      { id: 'p1', date: '2026-12-22', method: 'cash', fils: 10_000 },
      { id: 'p2', date: '2026-12-23', method: 'card', fils: 5_000 },
    ]);
    expect([p.totalFils, p.paidFils, p.leftFils]).toEqual([16_810, 15_000, 1_810]);
  });

  it('one sum over several purchases: the part here says the whole sum handed over', () => {
    const settled = pay('p1', '2026-12-22', 30_000, '2026-12-22T09:00:00.000Z');
    const here = pay('p2', '2026-12-22', 7_000, '2026-12-22T09:00:00.400Z');
    const p = owePaper([{ expense: buy('b', '2026-12-10', 10_000), paid: [here], leftFils: 3_000 }], [settled, here]);
    expect(p.rows[0].paid).toEqual([{ id: 'p2', date: '2026-12-22', method: 'cash', fils: 7_000, wholeFils: 37_000 }]);
  });

  it('a part paid at the shop, the rest on credit: the invoice’s whole sum, that part among the payments', () => {
    const there = [{ id: 'a0', date: '2026-12-22', method: 'card' as const, amountFils: 6_000 }];
    const p = owePaper([{ expense: buy('a', '2026-12-22', 4_000), paid: [pay('p', '2026-12-23', 1_000)], leftFils: 3_000, there }]);
    expect([p.totalFils, p.paidFils, p.leftFils]).toEqual([10_000, 7_000, 3_000]);
    expect(p.rows[0].paid).toEqual([
      { id: 'a0', date: '2026-12-22', method: 'card', fils: 6_000, atPurchase: true },
      { id: 'p', date: '2026-12-23', method: 'cash', fils: 1_000 },
    ]);
  });

  it('two months: by month, each with what is left of it', () => {
    const p = owePaper([
      { expense: buy('d', '2026-12-05', 2_000), paid: [], leftFils: 2_000 },
      { expense: buy('n', '2026-11-17', 5_000), paid: [pay('x', '2026-12-01', 1_000)], leftFils: 4_000 },
    ]);
    expect(p.months).toEqual([
      { month: '2026-11', leftFils: 4_000, ids: ['n'] },
      { month: '2026-12', leftFils: 2_000, ids: ['d'] },
    ]);
  });

  it('a long paper: the first positions, how many more; one over the limit is named', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `PART ${i + 1}`, qty: 1 }));
    const of = (n: number) => owePaper([{ expense: buy('a', '2026-12-22', 100, { lines: lines(n) }), paid: [], leftFils: 100 }]).rows[0];
    expect([of(24).items.length, of(24).more]).toEqual([MOST_ITEMS, 24 - MOST_ITEMS]);
    expect([of(MOST_ITEMS + 1).items.length, of(MOST_ITEMS + 1).more]).toEqual([MOST_ITEMS + 1, 0]);
  });
});

describe('paidAtOnce', () => {
  it('another way, another day or later — sums of their own; a cancelled one does not count', () => {
    const at = (s: number) => `2026-12-22T09:00:${String(s).padStart(2, '0')}.000Z`;
    const whole = paidAtOnce([
      pay('a', '2026-12-22', 100, at(0)),
      pay('b', '2026-12-22', 200, at(1)),
      pay('c', '2026-12-22', 400, at(2), 'card'),
      pay('d', '2026-12-21', 800, at(3), 'card'),
      pay('e', '2026-12-21', 1_600, at(30), 'card'),
      { ...pay('v', '2026-12-22', 9_999, at(1)), voidedAt: at(5) },
    ]);
    expect(Object.fromEntries(whole)).toEqual({ a: 300, b: 300, c: 400, d: 800, e: 1_600 });
  });
});

describe('onePaperOnce', () => {
  it('one sum over both parts of a purchase is one payment of it — not «for several purchases»', () => {
    const pay = (id: string, amountFils: number, ms: number) => ({ id, date: '2026-12-22', method: 'cash' as const, amountFils, paidAt: new Date(Date.UTC(2026, 11, 22, 9) + ms).toISOString() });
    const part = (id: string, amountFils: number, paid: ReturnType<typeof pay>[]) => ({ expense: { id, splitId: 's', date: '2026-12-20', createdAt: '2026-12-20T09:00:00.000Z', categoryId: 'c', amountFils }, paid, leftFils: amountFils - paid.reduce((s, p) => s + p.amountFils, 0) });
    const two = [part('a', 10_000, [pay('p1', 10_000, 0)]), part('b', 20_000, [pay('p2', 15_000, 40)])];
    const [row] = owePaper(onePaperOnce(two)).rows;
    expect(row.paid).toEqual([{ id: 'p1', also: ['p2'], date: '2026-12-22', method: 'cash', fils: 25_000 }]);
    expect([row.totalFils, row.paidFils, row.leftFils]).toEqual([30_000, 25_000, 5_000]);
    // A third purchase paid by the same sum: that is said.
    expect(owePaper(onePaperOnce(two), [pay('p3', 5_000, 80)]).rows[0].paid[0].wholeFils).toBe(30_000);
  });

  it('two parts of one paper on credit — one purchase, the one paid off with it; others — each its own', () => {
    const c = (id: string, amountFils: number, leftFils: number, splitId?: string) => ({ expense: { id, amountFils, ...(splitId ? { splitId } : {}) }, paid: leftFils < amountFils ? [`p-${id}`] : [], leftFils });
    const a = c('a', 10_000, 10_000, 's');
    const b = c('b', 20_000, 5_000, 's');
    const off = c('off', 7_000, 0, 's');
    const alone = c('alone', 4_000, 4_000);
    const other = c('other', 3_000, 0, 't');
    expect(onePaperOnce([a, alone, b], [a, alone, b, off, other]).map((x) => [x.expense.id, x.expense.amountFils, x.leftFils, x.paid, x.ids])).toEqual([
      ['a', 37_000, 15_000, ['p-b', 'p-off'], ['a', 'b', 'off']],
      ['alone', 4_000, 4_000, [], ['alone']],
    ]);
    expect(onePaperOnce([b], [a, b]).map((x) => [x.expense.id, x.ids])).toEqual([['b', ['b', 'a']]]);
  });
});

describe('numberAndNote', () => {
  it('the number first, the words after it; words alone stay words', () => {
    expect(numberAndNote('#90344')).toEqual({ number: '#90344' });
    expect(numberAndNote('# 90344 · from Sharjah')).toEqual({ number: '#90344', note: 'from Sharjah' });
    // read with its letters
    expect(numberAndNote('#CR 10254 · by taxi')).toEqual({ number: '#CR 10254', note: 'by taxi' });
    expect(numberAndNote('#90317 by taxi')).toEqual({ note: '#90317 by taxi' });
    expect(numberAndNote('paid the taxi #5 too')).toEqual({ note: 'paid the taxi #5 too' });
    expect(numberAndNote(undefined)).toEqual({});
  });
});

describe('oweLedger (v1.126, №148)', () => {
  const a = buy('a', '2026-12-01', 30_000, { lines: [{ name: 'OIL PUMP', qty: 1 }], note: '#10001' });
  const b = buy('b', '2026-12-05', 20_000);
  it('purchases and payments in their order, what was owed after each; paid-off ones too', () => {
    const l = oweLedger([
      { expense: b, paid: [pay('p2', '2026-12-10', 5_000, '2026-12-10T09:00:00.300Z')], leftFils: 15_000 },
      { expense: a, paid: [pay('p0', '2026-12-03', 10_000), pay('p1', '2026-12-10', 20_000, '2026-12-10T09:00:00.000Z')], leftFils: 0 },
    ])!;
    expect(l.entries.map((e) => [e.kind, e.date, e.fils, e.leftFils, e.purchases])).toEqual([
      ['bought', '2026-12-01', 30_000, 30_000, undefined],
      ['paid', '2026-12-03', 10_000, 20_000, 1],
      ['bought', '2026-12-05', 20_000, 40_000, undefined],
      // one sum handed over for two purchases — one line
      ['paid', '2026-12-10', 25_000, 15_000, 2],
    ]);
    expect(l.entries[0]).toMatchObject({ number: '#10001', items: ['OIL PUMP'] });
    expect([l.boughtFils, l.paidFils, l.leftFils]).toEqual([50_000, 35_000, 15_000]);
  });
  it('a payment dated before its purchase stands after it: never below nothing', () => {
    const l = oweLedger([
      { expense: a, paid: [], leftFils: 30_000 },
      { expense: b, paid: [pay('p', '2026-11-20', 20_000)], leftFils: 0 },
    ])!;
    expect(l.entries.map((e) => e.leftFils)).toEqual([30_000, 50_000, 30_000]);
  });
  it('nothing paid, one purchase only, or sums that do not meet — no account; one taken back is not in it', () => {
    expect(oweLedger([{ expense: a, paid: [], leftFils: 30_000 }, { expense: b, paid: [], leftFils: 20_000 }])).toBeUndefined();
    expect(oweLedger([{ expense: a, paid: [pay('p', '2026-12-03', 10_000)], leftFils: 20_000 }])).toBeUndefined();
    expect(oweLedger([{ expense: a, paid: [pay('p', '2026-12-03', 40_000)], leftFils: -10_000 }, { expense: b, paid: [], leftFils: 20_000 }])).toBeUndefined();
    expect(oweLedger([{ expense: a, paid: [{ ...pay('p', '2026-12-03', 10_000), voidedAt: '2026-12-04T00:00:00.000Z' }], leftFils: 30_000 }, { expense: b, paid: [], leftFils: 20_000 }])).toBeUndefined();
  });
  it('a long account: the latest, and what was owed before them', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ expense: buy(`x${i}`, `2026-12-${10 + i}`, 1_000), paid: i ? [] : [pay('p', '2026-12-28', 400)], leftFils: i ? 1_000 : 600 }));
    const l = oweLedger(many, 4)!;
    expect(l.before).toEqual({ count: 7, leftFils: 7_000 });
    expect(l.entries.map((e) => e.leftFils)).toEqual([8_000, 9_000, 10_000, 9_600]);
    expect(l.leftFils).toBe(9_600);
  });
});

describe('the prices of a paper’s positions (v1.128)', () => {
  const line = (unitFils: number | undefined, qty = 1) => ({ name: 'X', qty, ...(unitFils ? { unitFils } : {}) });
  it('said when with the VAT they are the invoice’s sum, else not', () => {
    expect(pricesOf({ amountFils: 14_700, vatFils: 700, lines: [line(10_000), line(2_000, 2)] })).toEqual({ fils: [10_000, 4_000], vatFils: 700 });
    // a piece's price rounded (three for 100.00): the line is whole again, the VAT is the paper's
    expect(pricesOf({ amountFils: 10_000, vatFils: 0, lines: [line(3_333, 3)] })).toEqual({ fils: [10_000], vatFils: 0 });
    expect(pricesOf({ amountFils: 10_500, vatFils: 500, lines: [line(3_333, 3)] })).toEqual({ fils: [10_000], vatFils: 500 });
    expect(pricesOf({ amountFils: 14_702, vatFils: 700, lines: [line(14_000)] })).toBeUndefined();
    expect(pricesOf({ amountFils: 14_000, vatFils: 700, lines: [line(14_000)] })).toBeUndefined();
    expect(pricesOf({ amountFils: 14_700, vatFils: 700, lines: [line(10_000), line(undefined)] })).toBeUndefined();
    expect(pricesOf({ amountFils: 14_700, vatFils: 700 })).toBeUndefined();
  });
});
