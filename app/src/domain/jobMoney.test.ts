import { describe, expect, it } from 'vitest';
import { moneyByVisit, moneyTotals } from './jobMoney';
import type { LedgerEntry } from './ledger';

const entry = (id: string, p: Partial<LedgerEntry>): LedgerEntry => ({
  id,
  source: 'expense',
  at: `${p.date ?? '2026-12-01'}T10:00:00.000Z`,
  date: '2026-12-01',
  kind: 'out',
  purse: 'cash',
  amountFils: 100_00,
  category: 'parts',
  cashAfter: 0,
  cardAfter: 0,
  ...p,
});

describe('a job\'s «Расходы» — the car\'s money by visit (v1.100, note #96)', () => {
  it('this job first, then the other visits newest first, then the car\'s own', () => {
    const v = moneyByVisit(
      [
        entry('a', { orderId: 'old', date: '2026-10-01', at: '2026-10-01T09:00' }),
        entry('b', { orderId: 'job', date: '2026-12-10', at: '2026-12-10T09:00', amountFils: 240_00 }),
        entry('c', { date: '2026-12-15', at: '2026-12-15T09:00' }),
        entry('d', { orderId: 'mid', date: '2026-11-05', at: '2026-11-05T09:00' }),
        entry('e', { orderId: 'job', source: 'income', kind: 'in', date: '2026-12-12', at: '2026-12-12T09:00', amountFils: 50_00 }),
      ],
      'job',
    );
    expect(v.map((x) => x.orderId ?? '-')).toEqual(['job', 'mid', 'old', '-']);
    expect(v[0].here).toBe(true);
    expect(v[0].entries.map((e) => e.id)).toEqual(['e', 'b']);
    expect(v[0].outFils).toBe(240_00);
    expect(v[0].inFils).toBe(50_00);
    expect(moneyTotals(v)).toEqual({ outFils: 540_00, inFils: 50_00, count: 5 });
  });

  it('this job is there even with nothing on it; an entry read twice (by the car and by the job) counts once', () => {
    const twice = entry('x', { orderId: 'other' });
    const v = moneyByVisit([twice, twice], 'job');
    expect(v[0]).toMatchObject({ orderId: 'job', here: true, entries: [], outFils: 0, inFils: 0 });
    expect(v[1].entries).toHaveLength(1);
    expect(moneyTotals(v).count).toBe(1);
  });

  it('an income and an expense with the same id are two entries', () => {
    const v = moneyByVisit([entry('same', { orderId: 'job' }), entry('same', { orderId: 'job', source: 'income', kind: 'in' })], 'job');
    expect(v[0].entries).toHaveLength(2);
  });
});
