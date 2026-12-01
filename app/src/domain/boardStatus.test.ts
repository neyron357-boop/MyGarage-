import { describe, expect, it } from 'vitest';
import { boardPlaceOf, boardStatusOf, customersWithMany } from './boardStatus';

describe('the board’s tab of a job (v0.70)', () => {
  it('where the manager put it, whatever its step', () => {
    expect(boardStatusOf({ boardTab: 'wait' }, 'work')).toBe('wait');
    expect(boardStatusOf({ boardTab: 'request' }, 'price')).toBe('request');
  });
  it('else by its step: booked — a request, waiting for the answer — waiting, the rest — in work', () => {
    expect(boardStatusOf({}, 'booked')).toBe('request');
    expect(boardStatusOf({}, 'wait')).toBe('wait');
    for (const p of ['look', 'price', 'work', 'pay', 'out'] as const) expect(boardStatusOf({}, p)).toBe('work');
  });
});

describe('the phone board’s places (v1.19)', () => {
  it('awaiting its money — «Оплата» only, whatever tab it was put in', () => {
    expect(boardPlaceOf({}, 'pay')).toBe('pay');
    expect(boardPlaceOf({ boardTab: 'work' }, 'pay')).toBe('pay');
    expect(boardPlaceOf({ boardTab: 'wait' }, 'pay')).toBe('pay');
  });
  it('a tab put by hand; else booked — «Запись», waiting — «Ожидание», the rest — «В работе»', () => {
    expect(boardPlaceOf({ boardTab: 'work' }, 'price')).toBe('work');
    expect(boardPlaceOf({ boardTab: 'request' }, 'look')).toBe('request');
    expect(boardPlaceOf({}, 'booked')).toBe('booked');
    expect(boardPlaceOf({}, 'wait')).toBe('wait');
    for (const p of ['look', 'price', 'work', 'out'] as const) expect(boardPlaceOf({}, p)).toBe('work');
  });
  it('a customer with two jobs or more has a tab — the most jobs first', () => {
    const jobs = [
      { id: 1, c: 'a' },
      { id: 2, c: 'b' },
      { id: 3, c: 'a' },
      { id: 4, c: 'c' },
      { id: 5, c: 'c' },
      { id: 6, c: 'c' },
      { id: 7, c: undefined },
      { id: 8, c: undefined },
    ];
    expect(customersWithMany(jobs, (j) => j.c).map((x) => [x.customerId, x.jobs.map((j) => j.id)])).toEqual([
      ['c', [4, 5, 6]],
      ['a', [1, 3]],
    ]);
  });
});
