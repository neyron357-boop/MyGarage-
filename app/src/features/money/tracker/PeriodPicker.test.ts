import { describe, expect, it } from 'vitest';
import { askedPeriod } from './PeriodPicker';

/* The days of the Money Tracker are in its address — an old address of «Отчёт» (v1.118: the tracker shows it) asks for them the same way. */
const back = (q: string) => askedPeriod(new URLSearchParams(q));

describe('the period in the address', () => {
  it('a day, a week, a month, any days', () => {
    expect(back('p=day&d=2026-11-03').period).toEqual({ from: '2026-11-03', to: '2026-11-03' });
    expect(back('p=week&d=2026-11-04').period).toEqual({ from: '2026-11-02', to: '2026-11-08' });
    expect(back('p=month&m=2026-10').period).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(back('p=custom&from=2026-10-05&to=2026-11-09').period).toEqual({ from: '2026-10-05', to: '2026-11-09' });
  });
});
