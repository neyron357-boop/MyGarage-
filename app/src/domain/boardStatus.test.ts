import { describe, expect, it } from 'vitest';
import { customersWithMany } from './boardStatus';

describe('the board’s customers (v1.19)', () => {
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
