import { describe, expect, it } from 'vitest';
import { boxDay, cashLeft } from './cash';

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
