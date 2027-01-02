import { describe, expect, it } from 'vitest';
import type { FeedOp } from './types';
import { byPurpose, byWay, byWho, cameIn, cashNow, cashOf, daysOf, filsOf, newestFirst, pick, sideOf, splitText, total, wentOut } from './sums';

const cats = { p: { en: 'Spare parts', ru: 'Запчасти' }, r: { en: 'Rent', ru: 'Аренда' } };
let box = 0;
/** An operation of the cash box carries what is in it after. */
const op = (k: string, d: string, dir: FeedOp['dir'], f: number, x: Partial<FeedOp> = {}): FeedOp => {
  const o: FeedOp = { k, d, at: `${d}T10:00:00Z`, dir, kind: dir === 'in' ? 'customer' : 'expense', f, way: 'cash', ...x };
  if (o.way === 'cash' && o.kind !== 'credit_buy') o.after = box = o.count ? o.count.actual : box + (dir === 'in' ? f : -f);
  return o;
};
box = 100_00;
const nov = [op('a', '2027-02-27', 'in', 500_00, { who: 'Ahmed', job: { n: 412, car: 'Toyota Camry', plate: 'Dubai A 11111', who: 'Ahmed' } }), op('b', '2027-02-28', 'out', 120_00, { cat: 'p', who: 'Star Spares', lines: [['FRONT BRAKE PADS', 2]] })];
const dec = [
  op('g', '2027-03-01', 'in', 300_00, { kind: 'from_you' }),
  op('c', '2027-03-01', 'none', 775_00, { kind: 'count', count: { actual: 775_00, diff: -5_00, why: 'change' } }),
  op('e', '2027-03-02', 'out', 60_00, { cat: 'p', kind: 'debt_paid', who: 'Star Spares' }),
  op('h', '2027-03-02', 'out', 200_00, { kind: 'to_you' }),
  op('i', '2027-03-02', 'out', 1_000_00, { way: 'you', cat: 'r', note: 'WORKSHOP RENT' }),
  op('j', '2027-03-02', 'in', 840_00, { way: 'you', who: 'Anna' }),
  op('k', '2027-03-02', 'none', 90_00, { way: 'credit', kind: 'credit_buy', cat: 'p' }),
  op('l', '2027-03-03', 'in', 1_240_50, { way: 'card', who: 'Ahmed' }),
];
const all = newestFirst({ '2027-02': nov, '2027-03': dec });
const now = box;

describe('the owner’s sums (v1.109)', () => {
  it('the newest first, by days', () => {
    expect(all.map((o) => o.k).join('')).toBe('lkjihecgba');
    expect(daysOf(all).map((d) => `${d.d}:${d.ops.length}`)).toEqual(['2027-03-03:1', '2027-03-02:5', '2027-03-01:2', '2027-02-28:1', '2027-02-27:1']);
  });
  it('his own money is neither an income nor spending; bought on credit — nothing went out', () => {
    expect(all.filter(cameIn).map((o) => o.k)).toEqual(['l', 'j', 'a']);
    expect(all.filter(wentOut).map((o) => o.k)).toEqual(['i', 'e', 'b']);
    expect(all.map((o) => sideOf(o))).toEqual(['in', 'credit', 'in', 'out', 'toYou', 'out', 'rest', 'fromYou', 'out', 'in']);
  });
  it('the cash adds up: counted + in − out — now, each day, each month', () => {
    const c = cashNow(all, { cash: { f: now } });
    expect(c.count?.k).toBe('c');
    expect(c.from + total(c.rows)).toBe(now);
    const old = all.filter((o) => o.k === 'a' || o.k === 'b');
    const d = cashNow(old, { cash: { f: 480_00 } });
    expect([d.count, d.from, d.from + total(d.rows)]).toEqual([undefined, 100_00, 480_00]);
    for (const when of [...daysOf(all).map((x) => x.d), '2027-02', '2027-03']) {
      const x = cashOf(all, when);
      if (!x) continue;
      expect(x.from + total(x.rows)).toBe(x.to);
      // Each line opens exactly what it is made of.
      for (const r of x.rows) expect(pick(all, r.pick).map((o) => o.k)).toEqual(r.ops.map((o) => o.k));
    }
    expect(cashOf(all, '2027-03-01')).toMatchObject({ from: 480_00, to: 775_00 });
    expect(cashOf(all, '2027-03-01')!.rows.find((r) => r.key === 'diff')!.f).toBe(-5_00);
    // Only the card that day: no cash to say.
    expect(cashOf(all, '2027-03-03')).toBeUndefined();
  });
  it('typed the day after for the day of the count: the count held it — the cash goes on from what was counted', () => {
    // 1,900.00 counted on the 1st; the day after, 100.00 forgotten of the 1st and 300.00 of the 2nd.
    const k = { kind: 'count', dir: 'none', f: 0, way: 'cash' } as const;
    const o = (x: Partial<FeedOp>): FeedOp => ({ k: '', d: '2027-04-01', at: '', dir: 'out', kind: 'expense', f: 0, way: 'cash', ...x });
    const list = [o({ k: 'z', d: '2027-04-02', t: '20:40', f: 300_00, after: 1_600_00 }), o({ k: 'y', f: 100_00, after: 1_900_00 }), o({ k: 'x', t: '20:00', ...k, count: { actual: 1_900_00, diff: 0 }, after: 2_000_00 })];
    const c = cashNow(list, { cash: { f: 1_600_00 } });
    expect([c.from, c.rows.map((r) => r.f), c.to]).toEqual([1_900_00, [-300_00], 1_600_00]);
    expect(pick(list, c.rows[0].pick).map((x) => x.k)).toEqual(['z']);
  });
  it('a line under a name opens that name alone — not the others who only have the word, or the car', () => {
    const o = (x: Partial<FeedOp>): FeedOp => ({ k: '', d: '2027-04-01', at: '', dir: 'in', kind: 'customer', f: 100, way: 'cash', ...x });
    const camry = { n: 1, car: 'Toyota Camry' };
    const list = [o({ k: '1', job: camry }), o({ k: '2', job: camry }), o({ k: '3', who: 'Rustam', job: { ...camry, who: 'Rustam' } }), o({ k: '4', dir: 'out', kind: 'salary', who: 'Rustam' }), o({ k: '5', dir: 'out', kind: 'expense', who: 'Star Spares', job: { ...camry, who: 'Rustam' } }), o({ k: '6', dir: 'out', kind: 'expense' })];
    for (const side of ['in', 'out'] as const) for (const p of byWho(pick(list, { side }), cats, 'ru')) expect(pick(list, { side, name: p.key }, cats)).toEqual(p.ops);
    expect(pick(list, { side: 'out', name: '' }, cats).map((x) => x.k)).toEqual(['6']);
    // Everything with a person — his jobs' operations too.
    expect(pick(list, { who: 'Rustam' }).map((x) => x.k)).toEqual(['3', '4', '5']);
  });
  it('a month split: each part is the sum of its list, together — the whole', () => {
    const out = all.filter(wentOut);
    const p = byPurpose(out, cats, 'en');
    expect(p.map((x) => [x.name, x.f])).toEqual([['Rent', 1_000_00], ['Spare parts', 120_00], ['Debt paid back', 60_00]]);
    expect(total(p)).toBe(total(out));
    expect(byWay(out, 'en').map((x) => x.name)).toEqual(['Cash', 'Paid by you']);
    // Money to him, not by him.
    expect([splitText(all.filter((x) => x.k === 'j' || x.k === 'a'), 'en'), splitText(all.filter((x) => x.k === 'i'), 'en'), splitText(all.filter((x) => x.k === 'j'), 'ru')]).toEqual(['500.00 cash + 840.00 to you', 'by you', 'вам']);
    expect(byWho(all.filter(cameIn), cats, 'en').map((x) => [x.name, x.f])).toEqual([['Ahmed', 1_740_50], ['Anna', 840_00]]);
  });
  it('found by a name, a part, a car, a plate, a job, a sum', () => {
    const find = (q: string) => pick(all, { q }, cats).map((o) => o.k).join('');
    expect([find('ahmed'), find('brake'), find('camry'), find('11111'), find('412'), find('#412'), find('1240.50'), find('1,240'), find('запчасти'), find('star brake'), find('xyz')]).toEqual(['la', 'b', 'a', 'a', 'a', 'a', 'l', 'l', 'keb', 'b', '']);
  });
  it('what a sum opens is what it is made of', () => {
    const keys = (p: Parameters<typeof pick>[1]) => pick(all, p, cats).map((o) => o.k).join('');
    expect([keys({ side: 'out', m: '2027-03' }), keys({ cat: 'debt_paid' }), keys({ d: '2027-03-02', side: ['fromYou', 'toYou'] }), keys({ who: 'Star Spares' }), keys({ car: 'Dubai A 11111' })]).toEqual(['ie', 'e', 'h', 'eb', 'a']);
    for (const part of byPurpose(all.filter(wentOut), cats, 'en')) expect(total(pick(all, { side: 'out', cat: part.key }))).toBe(part.f);
    for (const part of byWay(all.filter(cameIn), 'en')) expect(total(pick(all, { side: 'in', way: part.key as 'cash' }))).toBe(part.f);
    for (const r of cashNow(all, { cash: { f: now } }).rows) expect(pick(all, r.pick)).toEqual(r.ops);
  });
});

describe('a sum he types (v1.168)', () => {
  it('as people and keyboards write it', () => {
    for (const [t, f] of [['1240', 124_000], ['1,240.50', 124_050], ['1.240,50', 124_050], ['1240,5', 124_050], ['1 240.5', 124_050], ['500,', 50_000], ['500.', 50_000], ['1,732,500.25', 173_250_025], ['1.500', 150_000], ['٥٠٠', 50_000], ['0', 0]] as const) expect(filsOf(t), t).toBe(f);
  });
  it('what is no sum is nothing', () => {
    for (const t of ['', '.', ',5', '5,0,0', '500..', '1240,500', '12.3456', '-5', '1e3', 'AED']) expect(filsOf(t), t).toBeUndefined();
  });
});
