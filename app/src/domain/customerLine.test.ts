import { describe, expect, it } from 'vitest';
import { customerLineOf, lineIsEmpty, type LineCar } from './customerLine';
import type { Debtor } from './debts';
import type { JobStatus } from './jobStatus';
import type { Customer } from './types';

/*
 * v1.54 — the customer in one line (the status audit 05/12, С6): what they owe and for which months, red past the term by the rule of
 * «Долги», and their cars in the garage with the job's one status. Made-up customers.
 */

const company = { id: 'c1', type: 'company', companyName: 'TEST FLEET LLC', name: '' } as Customer;
const person = { id: 'c2', type: 'individual', name: 'Omar' } as Customer;
const debtor = (customer: Customer, months: { month: string; dueFils: number }[], dueDate?: string): Debtor =>
  ({
    customer,
    totalFils: months.reduce((a, m) => a + m.dueFils, 0),
    months: months.map((m) => ({ ...m, jobs: [], history: [] })),
    cars: dueDate ? [{ vehicle: { id: 'v' }, totalFils: 0, jobs: [{ order: { id: 'o' }, since: '2026-11-20T10:00:00Z', dueDate }] }] : [],
    history: [],
  }) as unknown as Debtor;
const st = (s: Partial<JobStatus>): JobStatus => ({ kind: 'waitAnswer', turn: 'client', where: 'here', since: '2026-12-05T06:00:00Z', late: false, tab: 'client', ...s });
const car = (orderId: string, s: Partial<JobStatus>): LineCar => ({ orderId, vehicleId: `v${orderId}`, name: `Car ${orderId}`, status: st(s) });

describe('the customer in one line (v1.54, С6)', () => {
  it('a company on account: its months owing, oldest first; red only past its term (the 15th of the next month)', () => {
    const d = debtor(company, [
      { month: '2026-10', dueFils: 40000 },
      { month: '2026-11', dueFils: 20000 },
    ]);
    const l = customerLineOf(d, [], '2026-12-05');
    expect([l.owesFils, l.months, l.lateDays]).toEqual([60000, ['2026-10', '2026-11'], 20]);
    // November alone — not due before the 15th of December.
    expect(customerLineOf(debtor(company, [{ month: '2026-11', dueFils: 20000 }]), [], '2026-12-05').lateDays).toBe(0);
  });

  it('a person: by the day signed on the paper', () => {
    expect(customerLineOf(debtor(person, [{ month: '2026-11', dueFils: 5000 }], '2026-12-01'), [], '2026-12-05').lateDays).toBe(4);
    expect(customerLineOf(debtor(person, [{ month: '2026-11', dueFils: 5000 }], '2026-12-09'), [], '2026-12-05').lateDays).toBe(0);
  });

  it('their cars on the board only, the late first, then the longest waiting; nothing owed and no car — nothing to say', () => {
    const l = customerLineOf(undefined, [car('a', { since: '2026-12-04T06:00:00Z' }), car('b', { late: true, since: '2026-12-01T06:00:00Z' }), car('gone', { kind: 'owes', tab: undefined })], '2026-12-05');
    expect(l.cars.map((c) => c.orderId)).toEqual(['b', 'a']);
    expect(l.owesFils).toBe(0);
    expect(lineIsEmpty(customerLineOf(undefined, [car('gone', { kind: 'closed', tab: undefined })], '2026-12-05'))).toBe(true);
  });
});
