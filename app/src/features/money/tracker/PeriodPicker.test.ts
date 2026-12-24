import { describe, expect, it } from 'vitest';
import { askedPeriod, periodQuery } from './PeriodPicker';

/* The days of the Money Tracker and of «Отчёт» are one address (v1.116): what one opens the other with is what it shows. */
const back = (q: string) => askedPeriod(new URLSearchParams(q));

describe('the period in the address', () => {
  it('a day, a week, a month, any days — the same after the address', () => {
    for (const q of ['p=day&d=2026-11-03', 'p=week&d=2026-11-04', 'p=month&m=2026-10', 'p=custom&from=2026-10-05&to=2026-11-09']) {
      const a = back(q);
      const b = back(periodQuery(a));
      expect([b.kind, b.period]).toEqual([a.kind, a.period]);
    }
    expect(back('p=day&d=2026-11-03').period).toEqual({ from: '2026-11-03', to: '2026-11-03' });
    expect(back('p=month&m=2026-10').period).toEqual({ from: '2026-10-01', to: '2026-10-31' });
  });
});
