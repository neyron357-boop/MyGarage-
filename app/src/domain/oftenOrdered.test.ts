import { describe, expect, it } from 'vitest';
import { mostOrdered, soldForMake, timesOrdered, type ShopOrder } from './oftenOrdered';
import type { Ranked } from './supplierRank';

/* v1.166 (№7): «3 самых часто заказываемых». Every name and number is made up. */
const NOW = Date.parse('2026-12-30T06:00:00.000Z');
const o = (supplierId: string, key: string, at = '2026-12-10'): ShopOrder => ({ supplierId, key, at });
const shop = (id: string, makeJobs: Record<string, number> = {}, phone?: string) => ({ supplier: { id, name: id, phone }, score: 1, use: { makeJobs }, why: [] }) as unknown as Ranked;
const ids = (l: Ranked[]) => l.map((r) => r.supplier.id);

describe('how often a shop is ordered from', () => {
  it('a job is one purchase, however many lines and papers', () => {
    expect(timesOrdered([o('a', 'job1'), o('a', 'job1', '2026-12-11'), o('a', 'paper:1', '2026-01-05')], NOW).get('a')).toEqual({ recent: 1, all: 2, last: '2026-12-11' });
  });
  it('lately — then ever — then the latest; never — after them, in the rules’ order', () => {
    const times = timesOrdered([o('old', '1', '2026-01-01'), o('old', '2', '2026-01-02'), o('old', '3', '2026-01-03'), o('now', '4'), o('now', '5'), o('once', '6')], NOW);
    expect(ids(mostOrdered(['best', 'once', 'old', 'next', 'now'].map((x) => shop(x)), times))).toEqual(['now', 'once', 'old', 'best', 'next']);
  });
  it('bought from five times and always for one other make — not among the first', () => {
    const times = timesOrdered([1, 2, 3, 4, 5].map((n) => o('kia', String(n))).concat(o('any', '9')), NOW);
    const list = [shop('kia', { kia: 5 }), shop('any', { ford: 1 })];
    expect(ids(mostOrdered(list, times, 'Ford'))).toEqual(['any', 'kia']);
    expect(ids(mostOrdered(list, times, 'Kia'))).toEqual(['kia', 'any']);
    expect(ids(mostOrdered(list, times))).toEqual(['kia', 'any']);
  });
  it('one shop on two cards with one number — once', () => {
    const times = timesOrdered([o('a', '1'), o('a', '2'), o('b', '3')], NOW);
    expect(ids(mostOrdered([shop('b', {}, '+971500000001'), shop('a', {}, '+971500000001'), shop('c', {}, '+971500000002')], times))).toEqual(['a', 'c']);
  });
  it('sold for this make before', () => {
    expect(soldForMake(shop('a', { ford: 1 }), 'Ford')).toBe(true);
    expect(soldForMake(shop('a', { kia: 3 }), 'Ford')).toBe(false);
    expect(soldForMake(shop('a', { kia: 3 }))).toBe(false);
  });
});
