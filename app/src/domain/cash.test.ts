import { describe, expect, it } from 'vitest';
import { betterSplit, boxDay, cashLeft, countDay, countedBy, mayHold, splitByNew } from './cash';
import { shiftDay } from './dates';

it('v1.147: what an entry leaves in the cash box — or how much is not there', () => {
  expect(cashLeft(1246857, 6000)).toEqual({ leftFils: 1240857, shortFils: 0 });
  expect(cashLeft(6000, 6000)).toEqual({ leftFils: 0, shortFils: 0 });
  expect(cashLeft(5000, 6000)).toEqual({ leftFils: 0, shortFils: 1000 });
  // (below zero already: all that is missing after it)
  expect(cashLeft(-2000, 6000)).toEqual({ leftFils: 0, shortFils: 8000 });
});

/* v1.153 (№25 «Сошлось?»): what the cash box asks, and which day a count made now closes. */
describe('boxDay', () => {
  const T = '2027-03-10';
  const last = (date: string) => ({ date });

  it('cash moved today — today’s', () => {
    expect(boxDay([T], last('2027-03-09'), T)).toEqual({ state: 'ask', day: T });
  });

  it('counted, nothing moved since — closed: not asked again, the next day neither', () => {
    expect(boxDay([], last(T), T)).toEqual({ state: 'closed', day: T });
    expect(boxDay([], last('2027-03-08'), T)).toEqual({ state: 'closed', day: '2027-03-08' });
  });

  it('never counted yet — asks, with nothing moved too', () => {
    expect(boxDay([], undefined, T)).toEqual({ state: 'ask', day: T });
    expect(boxDay(['2027-03-09'], undefined, T)).toEqual({ state: 'ask', day: '2027-03-09' });
  });

  it('forgotten yesterday, no cash today yet — yesterday’s', () => {
    expect(boxDay(['2027-03-09', '2027-03-09'], last('2027-03-08'), T)).toEqual({ state: 'ask', day: '2027-03-09' });
  });

  it('forgotten yesterday and cash moved today already — today’s, and when it was counted last is said', () => {
    expect(boxDay(['2027-03-09', T], last('2027-03-08'), T)).toEqual({ state: 'ask', day: T, since: '2027-03-08' });
    // several days without a count
    expect(boxDay(['2027-03-06', '2027-03-09'], last('2027-03-05'), T)).toEqual({ state: 'ask', day: '2027-03-09', since: '2027-03-05' });
  });

  it('money of a day before the last count, moved into the open box — not before that count', () => {
    expect(boxDay(['2027-03-05'], last('2027-03-08'), T)).toEqual({ state: 'ask', day: '2027-03-08' });
  });

  it('a day ahead by its date — today’s', () => {
    expect(boxDay(['2027-03-12'], undefined, T)).toEqual({ state: 'ask', day: T });
  });
});

/* v1.154.1: which count held the money — by the moment it was made; the day it is written on follows what it holds. */
describe('countedBy', () => {
  const dubai = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+04:00`).toISOString();
  const count = (id: string, date: string, made = date, hhmm = '19:00') => ({ id, date, closedAt: dubai(made, hhmm) });
  // Counted on the 2nd's evening; the 5th's cash counted on the 7th, 09:00; the 8th's — on its own evening, twice.
  const counts = [count('a', '2027-03-02'), count('b', '2027-03-05', '2027-03-07', '09:00'), count('c', '2027-03-08', '2027-03-08', '18:00'), count('d', '2027-03-08', '2027-03-08', '21:00')];
  const now = dubai('2027-03-10', '12:00');
  const late = dubai('2027-03-10', '08:00');
  const cases: [string, string, string, string | undefined, string | undefined][] = [
    // what · its day · typed at · whose cash · whose card total
    ['typed on its day before the count', '2027-03-02', dubai('2027-03-02', '12:00'), 'a', 'a'],
    ['typed on its day after the count', '2027-03-02', dubai('2027-03-02', '20:00'), 'b', 'b'],
    ['between two counts of its day', '2027-03-08', dubai('2027-03-08', '19:30'), 'd', 'd'],
    ['on the morning of a count of an earlier day, before it', '2027-03-07', dubai('2027-03-07', '08:30'), 'b', 'c'],
    ['…after it', '2027-03-07', dubai('2027-03-07', '09:30'), 'c', 'c'],
    ['forgotten: the day has a count', '2027-03-02', late, 'a', 'a'],
    ['forgotten: the day has two — its cash in the last, its card payment in the first', '2027-03-08', late, 'd', 'c'],
    ['forgotten: a day skipped, before the day the next count is of', '2027-03-04', late, 'b', 'b'],
    ['forgotten: a day between the count’s day and its moment', '2027-03-06', late, 'b', 'c'],
    ['forgotten: the day a count of an earlier day was made on in the morning — the day was still ahead', '2027-03-07', late, 'c', 'c'],
    ['forgotten: before every count', '2027-02-27', late, 'a', 'a'],
    ['forgotten: after every count — not counted', '2027-03-09', late, undefined, undefined],
    ['moved to today — as typed now', '2027-03-10', dubai('2027-03-01', '10:00'), undefined, undefined],
  ];
  it.each(cases)('%s', (_what, day, typedAt, cash, card) => {
    expect([countedBy(day, typedAt, counts, now), countedBy(day, typedAt, counts, now, 'card')]).toEqual([cash, card]);
  });
  // The day itself · a month's end · New Year's Eve and the day after it: yesterday's box counted on `day`, `day`'s own cash written the day after.
  describe.each([['2027-03-03'], ['2027-02-28'], ['2027-03-01'], ['2026-12-31'], ['2027-01-01']])('yesterday’s box counted on %s, its own cash forgotten till the next day', (day) => {
    const [before, after] = [shiftDay(day, -1), shiftDay(day, 1)];
    const next = dubai(after, '09:00');
    const held = (counts: ReturnType<typeof count>[], money?: 'card') => countedBy(day, next, counts, next, money);
    it.each([
      ['19:00', 'a'],
      ['23:59', 'a'],
      ['14:00', 'a'],
      ['13:59', undefined],
      ['09:00', undefined],
      ['00:10', undefined],
    ])('counted at %s: %s', (hhmm, by) => {
      expect(held([count('a', before, day, hhmm)])).toBe(by);
      // …its card payment is in no count written on the day before
      expect(held([count('a', before, day, hhmm)], 'card')).toBeUndefined();
    });
    it('the last count made on the day’s evening has it, whichever day that one is of; one made the next morning takes nothing over', () => {
      expect(held([count('a', before, day, '18:00'), count('b', day, day, '21:00')])).toBe('b');
      expect(held([count('a', before, day, '18:00'), count('b', day, after, '08:30')])).toBe('a');
      expect(held([count('a', day, day, '19:00'), count('b', day, after, '08:30')])).toBe('a');
      // (counted in the morning, its own day too: the day was still ahead — the next count missed it, be it of that day, of tonight, or not made yet)
      expect(held([count('a', day, day, '10:00'), count('b', day, after, '08:30')])).toBe('b');
      expect(held([count('a', day, day, '13:59'), count('b', after, after, '08:30')])).toBe('b');
      expect(held([count('a', day, day, '10:00')])).toBeUndefined();
      expect(held([count('a', day, day, '10:00'), count('b', day, day, '14:00'), count('c', day, after, '08:30')])).toBe('b');
      // …and the card payment of the day stands in the first count written on it: one more takes none from it
      expect(held([count('a', day, day, '19:00'), count('b', day, after, '08:30')], 'card')).toBe('a');
      expect(held([count('a', before, day, '18:00'), count('b', day, after, '08:30')], 'card')).toBe('b');
      expect(held([count('a', day, day, '15:00'), count('b', before, day, '21:00')])).toBe('b');
      // (in the morning — the next count: of tonight, or of tomorrow)
      expect(held([count('a', before, day, '09:00'), count('b', after, after, '08:30')])).toBe('b');
    });
    it('typed on its own day it goes by the clock; moved to the day it is typed on — not counted yet', () => {
      const evening = [count('a', before, day, '19:00')];
      expect(countedBy(day, dubai(day, '18:59'), evening, next)).toBe('a');
      expect(countedBy(day, dubai(day, '19:01'), evening, next)).toBeUndefined();
      expect(countedBy(day, dubai(before, '10:00'), evening, dubai(day, '20:00'))).toBeUndefined();
    });
  });
  it('mayHold: every count made on the day, and the first after it — unless the day’s last one was made from 14:00 on', () => {
    const day = '2027-03-03';
    const of = (...list: ReturnType<typeof count>[]) => mayHold(day, list).map((c) => c?.id);
    expect(of()).toEqual([undefined]);
    expect(of(count('a', day, day, '14:00'))).toEqual(['a']);
    expect(of(count('a', day, day, '13:59'))).toEqual(['a', undefined]);
    expect(of(count('a', '2027-03-02'), count('b', '2027-03-04'))).toEqual(['b']);
    expect(of(count('a', '2027-03-02', day, '09:00'), count('b', day, '2027-03-05'))).toEqual(['a', 'b']);
    expect(of(count('a', day, day, '09:00'), count('b', day, day, '13:30'), count('c', day, '2027-03-04', '08:30'), count('d', '2027-03-05'))).toEqual(['a', 'b', 'c']);
    expect(of(count('a', day, day, '09:00'), count('b', day, day, '15:00'), count('c', '2027-03-04'))).toEqual(['a', 'b']);
  });

  it.each<[string, number, number | undefined, number[], number[]]>([
    // what · the early count, the next one (out by, as it stands) · the forgotten cash, what the early one would hold more by · what changes places
    ['a short day: the early one was out by it', -100, 100, [-100], [0]],
    ['…nobody counted since', -100, undefined, [-100], [0]],
    ['the day was ahead: the next one was out by it', 0, 0, [-100], []],
    ['…nobody counted since', 0, undefined, [-100], []],
    ['put into the early one, and it was not short', 100, -100, [100], [0]],
    ['one before the count, one after it', -60, 60, [-50, -60], [1]],
    ['money in and out, neither alone', -70, undefined, [30, -100], [0, 1]],
    ['short by less than it — a little too much in the drawer', -95, undefined, [-100], [0]],
    ['…the next one without it is right', -95, 100, [-100], [0]],
    ['short by more — a little too little', -105, undefined, [-100], [0]],
    ['short by half of it: as near both ways — not counted yet', -50, undefined, [-100], []],
    ['short by most of it, nobody counted since: nearer with it', -20, undefined, [-30], [0]],
    ['…then the next one is short by it all', 10, -30, [30], [0]],
    ['over by a little, money in forgotten', 95, undefined, [100], [0]],
    ['over, and it is money out', 100, undefined, [-100], []],
    ['the early one short of something else, the next one by it', -100, 0, [-80], []],
    ['as near both ways: one right, the other out by it all', -50, -50, [50], [0]],
    ['both short, one thing is written: the early one first', -100, 0, [-100], [0]],
    ['nothing forgotten', -100, -100, [], []],
  ])('betterSplit: %s', (_what, early, next, sums, moved) => {
    expect(split(next === undefined ? [early] : [early, next], sums)).toEqual(moved);
  });
  /** Which of them changes places between two counts: `more` — what the first would hold more by with it there (or, standing there, out of it). */
  const split = (outs: number[], sums: number[]) => betterSplit(outs, sums.map((fils) => ({ fils, at: 1, from: 0, to: 1 }))).map(([i]) => i);
  it('betterSplit: a whole sheet of one day, written one by one', () => {
    const sums = Array.from({ length: 60 }, (_, i) => (i ? 1 : -1) * (i * i + 7));
    expect(split([sums[0], -sums[0]], sums)).toEqual([0]);
  });
  it('betterSplit: two short days one after another — each keeps its own; one of them right is sooner than both out by less', () => {
    // 100.00 of the first day stands in its count, 5.00 over; the second is short: of another 120.00, 100.00 or 30.00 it did not have.
    const first = [{ fils: -10_000, at: 0, from: 0, to: 1 }];
    expect(betterSplit([500, -12_500], first)).toEqual([]);
    expect(betterSplit([500, -11_000], first)).toEqual([]);
    expect(betterSplit([500, -10_000], first)).toEqual([[0, 1]]);
    expect(betterSplit([1_000, -3_000], [{ fils: -3_000, at: 0, from: 0, to: 1 }])).toEqual([[0, 1]]);
  });
  it('betterSplit: days counted early one after another are split together; a day counted twice — any of its counts', () => {
    // 740.00 of the first day stands in its count, 860.00 of the second — in its own; both were spent after them, each count 1.00 and 5.00 out.
    expect(betterSplit([73_900, 12_500], [{ fils: -74_000, at: 0, from: 0, to: 1 }, { fils: -86_000, at: 1, from: 1, to: 2 }])).toEqual([[0, 1], [1, 2]]);
    for (const at of [1, 2]) expect(betterSplit([-5_000, at === 1 ? 5_000 : 0], [{ fils: -5_000, at, from: 0, to: 2 }])).toEqual([[0, 0]]);
    expect(betterSplit([0, 0], [{ fils: -5_000, at: 2, from: 0, to: 2 }])).toEqual([]);
  });

  it('splitByNew: what its card said is written down — unless it comes out right, and no count right already is spoiled for it', () => {
    // 30.00 short, and with the forgotten 30.00 right: the early one was only the nearer with it
    expect(splitByNew({ out: -3_000, by: 3_000 }, [{ out: 1_000, by: -3_000 }])).toBe(true);
    // short less, still short
    expect(splitByNew({ out: -12_500, by: 10_000 }, [{ out: 500, by: -10_000 }])).toBe(false);
    // as much as that forgotten the day before, which that count had: 5.00 over, or none
    for (const out of [500, 0]) expect(splitByNew({ out: -10_000, by: 10_000 }, [{ out, by: -10_000 }])).toBe(false);
  });
  it('nothing counted yet', () => {
    expect(countedBy('2027-03-02', late, [], now)).toBeUndefined();
  });

  it('countDay: the last day of what it holds, not past the day it was made; that gone — the day it was closed as', () => {
    const c = count('b', '2027-02-28', '2027-03-02', '09:00');
    expect(countDay(c, [])).toBe('2027-02-28');
    expect(countDay(c, ['2027-02-27', '2027-02-28'])).toBe('2027-02-28');
    expect(countDay(c, ['2027-03-01', '2027-02-28'])).toBe('2027-03-01');
    expect(countDay(c, ['2027-03-05'])).toBe('2027-02-28');
    expect(countDay({ ...c, date: '2027-03-01', dayWas: '2027-02-28' }, ['2027-02-28'])).toBe('2027-02-28');
  });
});
