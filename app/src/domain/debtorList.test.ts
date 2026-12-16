import { describe, expect, it } from 'vitest';
import type { Debtor } from './debts';
import { privateDebtors } from './debtorList';

const car = (id: string, make: string, model: string, number: string) => ({ id, make, model, year: 2019, plate: { emirate: 'DXB', code: 'A', number } }) as never;
const job = (since: string, dueFils: number) => ({ since, dueFils }) as never;

describe('the debtors on one sheet (v1.88, note #76)', () => {
  it('private customers only, a line a car, whoever owes most first; old invoices on their car or by their plate', () => {
    const debtors = [
      { customer: { id: 'co', type: 'company', name: '', companyName: 'KABRI LLC', phone: '' }, totalFils: 900_00, cars: [{ vehicle: car('v0', 'Toyota', 'Hiace', '1'), totalFils: 900_00, jobs: [job('2026-10-01', 900_00)] }], history: [], months: [] },
      {
        customer: { id: 'p1', type: 'person', name: 'Navas', phone: '+971566245234' },
        totalFils: 500_00,
        cars: [
          { vehicle: car('v1', 'Kia', 'Soul', '96753'), totalFils: 100_00, jobs: [job('2026-12-01', 100_00)] },
          { vehicle: car('v2', 'Toyota', 'Camry', '11111'), totalFils: 300_00, jobs: [job('2026-11-20', 300_00), job('2026-11-05', 0)] },
        ],
        history: [{ month: '2026-09', dueFils: 100_00, dues: [{ invoiceId: 'h1', date: '2026-09-03', number: '1', numberKind: 'inv', plate: 'Dubai A 96753', vehicleId: 'v1', totalFils: 100_00, dueFils: 100_00 }] }],
        months: [],
      },
      {
        customer: { id: 'p2', type: 'person', name: 'Ton Ton', phone: '' },
        totalFils: 50_00,
        cars: [],
        history: [{ month: '2026-08', dueFils: 50_00, dues: [{ invoiceId: 'h2', date: '2026-08-10', number: '2', numberKind: 'inv', plate: 'Sharjah 3 4444', vehicleId: 'gone', totalFils: 50_00, dueFils: 50_00 }] }],
        months: [],
      },
    ] as unknown as Debtor[];
    const s = privateDebtors(debtors);
    expect(s.people).toBe(2);
    expect(s.totalFils).toBe(550_00);
    expect(s.lines.map((l) => [l.who, l.first, l.car, l.fils, l.since])).toEqual([
      ['Navas', true, 'Toyota Camry 2019', 300_00, '2026-11-20'],
      ['Navas', false, 'Kia Soul 2019', 200_00, '2026-09-03'],
      ['Ton Ton', true, '', 50_00, '2026-08-10'],
    ]);
    expect(s.lines[2].plate).toBe('Sharjah 3 4444');
    expect(s.lines.some((l) => l.who === 'KABRI LLC')).toBe(false);
  });
});
