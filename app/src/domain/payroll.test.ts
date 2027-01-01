import { describe, expect, it } from 'vitest';
import {
  accrues,
  isCrew,
  LEGACY_SINCE,
  needsSignature,
  payMonth,
  payrollOf,
  positionName,
  positionNamed,
  positionsOf,
  renamed,
  roleFor,
  salaryFor,
  shiftMonth,
  splitPayroll,
  staffMonth,
  staffMonths,
  toPay,
  withStep,
  type PayRow,
} from './payroll';
import type { Employee, StaffPosition } from './types';

const aed = (n: number) => n * 100;
const emp = (p: Partial<Employee> = {}): Employee => ({
  id: 'e1',
  name: 'Ali',
  role: 'mechanic',
  monthlySalaryFils: aed(2000),
  active: true,
  since: '2026-11',
  ...p,
});
let n = 0;
const pay = (p: Partial<PayRow>): PayRow => ({
  id: `p${++n}`,
  employeeId: 'e1',
  month: '2026-11',
  kind: 'advance',
  amountFils: aed(500),
  method: 'cash',
  paidAt: '2026-11-10T08:00:00.000Z',
  day: '2026-11-10',
  ...p,
});

describe('positions (v1.25: «нужно чтобы можно было менять профессии, то есть должности»)', () => {
  it('the app’s ones, the garage’s own by name, «Другое» last', () => {
    const own: StaffPosition[] = [
      {
        id: 'x',
        code: 'p_tyre',
        nameRu: 'Шиномонтажник',
        nameEn: 'Шиномонтажник',
        active: true,
        crew: true,
      },
      {
        id: 'y',
        code: 'p_aa',
        nameRu: 'Админ',
        nameEn: 'Админ',
        active: true,
        crew: false,
      },
    ];
    const list = positionsOf(own);
    expect(list[0].code).toBe('mechanic');
    expect(list.at(-1)!.code).toBe('other');
    expect(list.slice(-3, -1).map((p) => p.code)).toEqual(['p_aa', 'p_tyre']);
    expect(list.find((p) => p.code === 'p_tyre')!.own).toBe(true);
  });

  it('an app’s one renamed or taken out keeps its code; an employee who has it still has its name', () => {
    const list = positionsOf([
      {
        id: 'pos:helper',
        code: 'helper',
        nameRu: 'Ученик',
        nameEn: 'Helper',
        active: false,
        crew: true,
      },
    ]);
    const helper = list.find((p) => p.code === 'helper')!;
    expect(helper.nameRu).toBe('Ученик');
    expect(helper.active).toBe(false);
    expect(positionName('helper', list, 'ru')).toBe('Ученик');
    expect(positionName('helper', list, 'en')).toBe('Helper');
    expect(positionName('p_unknown', list, 'ru')).toBe('');
  });

  it('a name typed twice is the one there is, whatever the case and spaces', () => {
    const list = positionsOf([]);
    expect(positionNamed(list, '  механик ')?.code).toBe('mechanic');
    expect(positionNamed(list, 'car WASHER')?.code).toBe('washer');
    expect(positionNamed(list, 'Шиномонтажник')).toBeUndefined();
  });

  it('renaming an app’s one changes this language; the garage’s own — both', () => {
    const list = positionsOf([
      {
        id: 'z',
        code: 'p_z',
        nameRu: 'Мастер',
        nameEn: 'Мастер',
        active: true,
        crew: true,
      },
    ]);
    expect(
      renamed(
        list.find((p) => p.code === 'mechanic')!,
        'Слесарь',
        'ru',
      ),
    ).toEqual({ nameRu: 'Слесарь', nameEn: 'Mechanic' });
    expect(
      renamed(
        list.find((p) => p.code === 'p_z')!,
        ' Старший  мастер ',
        'en',
      ),
    ).toEqual({ nameRu: 'Старший мастер', nameEn: 'Старший мастер' });
  });

  it('a washer, a driver, a manager are not offered as a job’s mechanic; «Другое» still is (as before v1.25)', () => {
    const list = positionsOf([]);
    expect(isCrew({ role: 'mechanic' }, list)).toBe(true);
    expect(isCrew({ role: 'washer' }, list)).toBe(false);
    expect(isCrew({ role: 'manager' }, list)).toBe(false);
    expect(isCrew({ role: 'other' }, list)).toBe(true);
    expect(isCrew({ role: 'p_not_here_yet' }, list)).toBe(true);
  });
});

describe('the salary by month — a raise from December does not change November', () => {
  it('no history — the salary there is', () => {
    expect(salaryFor(emp(), '2026-01')).toBe(aed(2000));
  });

  it('a step from a month on; the month before keeps the old salary and position', () => {
    const e = emp();
    const next = withStep(
      e,
      {
        role: 'electrician',
        salaryFils: aed(2500),
        from: '2026-12',
        at: '2026-12-01T09:00:00.000Z',
      },
      '2026-12',
    )!;
    expect(next.monthlySalaryFils).toBe(aed(2500));
    expect(next.role).toBe('electrician');
    const after = { ...e, ...next };
    expect(salaryFor(after, '2026-11')).toBe(aed(2000));
    expect(roleFor(after, '2026-11')).toBe('mechanic');
    expect(salaryFor(after, '2026-12')).toBe(aed(2500));
    expect(salaryFor(after, '2027-03')).toBe(aed(2500));
    expect(next.history!.map((s) => s.from)).toEqual(['2026-11', '2026-12']);
  });

  it('the same month changed again stands in its place; nothing changed — no step', () => {
    const e = {
      ...emp(),
      ...withStep(emp(), { role: 'mechanic', salaryFils: aed(2500), from: '2026-12', at: 'a' }, '2026-12')!,
    };
    const again = withStep(e, { role: 'mechanic', salaryFils: aed(2400), from: '2026-12', at: 'b' }, '2026-12')!;
    expect(again.history!.map((s) => [s.from, s.salaryFils])).toEqual([
      ['2026-11', aed(2000)],
      ['2026-12', aed(2400)],
    ]);
    expect(withStep(e, { role: 'mechanic', salaryFils: aed(2500), from: '2026-12', at: 'c' }, '2026-12')).toBeNull();
  });
});

describe('a month of an employee', () => {
  it('advances and the salary given: what is left of the salary', () => {
    const m = staffMonth(emp(), [pay({ amountFils: aed(500) }), pay({ kind: 'salary', amountFils: aed(1000), day: '2026-11-30' })], '2026-11');
    expect(m.advanceFils).toBe(aed(500));
    expect(m.salaryPaidFils).toBe(aed(1000));
    expect(m.paidFils).toBe(aed(1500));
    expect(m.leftFils).toBe(aed(500));
    expect(toPay(m)).toBe(aed(500));
  });

  it('a bonus is owed and given at once; a deduction is owed less, no money', () => {
    const m = staffMonth(emp(), [pay({ kind: 'bonus', amountFils: aed(300) }), pay({ kind: 'deduction', amountFils: aed(200), method: 'cash' })], '2026-11');
    expect(m.dueFils).toBe(aed(2000 + 300 - 200));
    expect(m.paidFils).toBe(aed(300));
    expect(m.leftFils).toBe(aed(1800));
  });

  it('what is left is carried to the next month — owed, and paid ahead (an advance over the salary)', () => {
    const pays = [
      pay({
        month: '2026-10',
        kind: 'salary',
        amountFils: aed(1500),
        day: '2026-10-31',
      }),
      pay({ month: '2026-11', amountFils: aed(2600) }),
    ];
    const nov = staffMonth(emp({ since: '2026-10' }), pays, '2026-11');
    expect(nov.carryFils).toBe(aed(500));
    expect(nov.leftFils).toBe(aed(500 + 2000 - 2600));
    const dec = staffMonth(emp({ since: '2026-10' }), pays, '2026-12');
    expect(dec.carryFils).toBe(aed(-100));
    expect(dec.leftFils).toBe(aed(1900));
  });

  it('before `since` a month stands alone; an employee from before v1.25 is owed nothing older than it', () => {
    const old = emp({ since: undefined });
    const pays = [pay({ month: '2026-11', amountFils: aed(500) })];
    const nov = staffMonth(old, pays, '2026-11');
    expect(nov.counted).toBe(false);
    expect(nov.leftFils).toBe(aed(1500));
    const dec = staffMonth(old, pays, LEGACY_SINCE);
    expect(dec.carryFils).toBe(0);
    expect(dec.leftFils).toBe(aed(2000));
  });

  it('let go: no salary after his last month, what is left is still carried; one let go before v1.25 accrues nothing', () => {
    const gone = emp({ active: false, until: '2026-11' });
    const pays = [pay({ month: '2026-11', amountFils: aed(1000) })];
    expect(accrues(gone, '2026-11')).toBe(true);
    expect(accrues(gone, '2026-12')).toBe(false);
    const dec = staffMonth(gone, pays, '2026-12');
    expect(dec.salaryFils).toBe(0);
    expect(dec.carryFils).toBe(aed(1000));
    expect(dec.leftFils).toBe(aed(1000));
    expect(accrues(emp({ active: false, since: undefined }), '2027-01')).toBe(false);
  });

  it('a salary changed from December: November carries on its old salary', () => {
    const base = emp({ since: '2026-10' });
    const e = {
      ...base,
      ...withStep(base, { role: 'mechanic', salaryFils: aed(3000), from: '2026-12', at: 'x' }, '2026-12')!,
    };
    const dec = staffMonth(e, [pay({ month: '2026-11', kind: 'salary', amountFils: aed(2000) }), pay({ month: '2026-10', kind: 'salary', amountFils: aed(2000) })], '2026-12');
    expect(dec.carryFils).toBe(0);
    expect(dec.salaryFils).toBe(aed(3000));
  });

  it('the month’s rows in the order given; another employee’s are not his', () => {
    const m = staffMonth(emp(), [pay({ day: '2026-11-20' }), pay({ day: '2026-11-05' }), pay({ employeeId: 'e2', day: '2026-11-01' })], '2026-11');
    expect(m.rows.map((r) => r.day)).toEqual(['2026-11-05', '2026-11-20']);
  });

  it('his months with anything in them, newest first', () => {
    const list = staffMonths(emp({ since: '2026-11' }), [pay({ month: '2026-09' }), pay({ month: '2026-11' })], '2026-12');
    expect(list.map((m) => m.month)).toEqual(['2026-12', '2026-11', '2026-09']);
  });
});

describe('signatures (v1.25: «подпись сотрудника, чтобы он поставил во время того, когда получит»)', () => {
  it('cash given without his signature; a transfer, a signed one and a deduction — not', () => {
    expect(needsSignature(pay({}))).toBe(true);
    expect(needsSignature(pay({ signatureMediaId: 'm' }))).toBe(false);
    expect(needsSignature(pay({ method: 'transfer' }))).toBe(false);
    expect(needsSignature(pay({ kind: 'deduction' }))).toBe(false);
  });
});

describe('the staff’s month', () => {
  it('to pay — everyone’s left (one paid ahead does not take from another’s); unsigned counted', () => {
    const a = emp();
    const b = emp({ id: 'e2', name: 'Bilal', monthlySalaryFils: aed(1000) });
    const p = payrollOf([b, a], [pay({ amountFils: aed(500) }), pay({ employeeId: 'e2', amountFils: aed(1200), signatureMediaId: 'm' })], '2026-11');
    expect(p.rows.map((r) => r.employee.name)).toEqual(['Ali', 'Bilal']);
    expect(p.leftFils).toBe(aed(1500));
    expect(p.paidFils).toBe(aed(1700));
    expect(p.rows[0].unsigned).toBe(1);
    expect(p.rows[1].unsigned).toBe(0);
  });

  it('one let go with nothing in the month is not there; with something owed he is', () => {
    const gone = emp({
      id: 'e3',
      name: 'Zed',
      active: false,
      since: '2026-10',
      until: '2026-10',
    });
    expect(
      payrollOf(
        [gone],
        [
          pay({
            employeeId: 'e3',
            month: '2026-10',
            kind: 'salary',
            amountFils: aed(2000),
          }),
        ],
        '2026-12',
      ).rows,
    ).toHaveLength(0);
    expect(
      payrollOf(
        [gone],
        [
          pay({
            employeeId: 'e3',
            month: '2026-10',
            kind: 'salary',
            amountFils: aed(1000),
          }),
        ],
        '2026-12',
      ).rows[0].month.leftFils,
    ).toBe(aed(1000));
  });
});

describe('what «Осталось раздать» is made of (v1.164.1)', () => {
  const ali = emp();
  const later = emp({ id: 'e2', name: 'Bilal', monthlySalaryFils: aed(2500), since: '2026-12' });
  const made = (p: ReturnType<typeof payrollOf>) =>
    p.dueFils - p.paidFils + p.rows.reduce((s, r) => s + r.month.carryFils, 0) + p.rows.reduce((s, r) => s + Math.max(0, r.month.counted ? -r.month.leftFils : 0), 0);

  it('one counted from a later month is in none of it — with an advance in this one too', () => {
    for (const pays of [[], [pay({ employeeId: 'e2', amountFils: aed(300) })], [pay({ amountFils: aed(2200) }), pay({ employeeId: 'e2', amountFils: aed(300) })]]) {
      const p = payrollOf([ali, later], pays, '2026-11');
      expect(made(p)).toBe(p.leftFils);
      expect(p.dueFils).toBe(aed(2000));
    }
    // What he was given stays in his own row.
    expect(payrollOf([ali, later], [pay({ employeeId: 'e2', amountFils: aed(300) })], '2026-11').rows.map((r) => r.month.paidFils)).toEqual([0, aed(300)]);
  });

  it('…and is counted from his own month', () => {
    const p = payrollOf([ali, later], [pay({ month: '2026-12', employeeId: 'e2', amountFils: aed(300) })], '2026-12');
    expect([p.dueFils, p.paidFils, p.leftFils]).toEqual([aed(4500), aed(300), aed(6200)]);
    expect(made(p)).toBe(p.leftFils);
  });

  it('«Всё роздано» — something was given in the month, to one not counted in it too; nothing given — not said', () => {
    expect(payrollOf([later], [pay({ employeeId: 'e2', amountFils: aed(300) })], '2026-11')).toMatchObject({ given: true, paidFils: 0, leftFils: 0 });
    expect(payrollOf([later], [], '2026-11')).toMatchObject({ given: false, leftFils: 0 });
    expect(payrollOf([ali], [pay({ kind: 'salary', amountFils: aed(2000) })], '2026-11')).toMatchObject({ given: true, leftFils: 0 });
  });
});

describe('«Осталось раздать» (v1.161, №35 «Одна цифра»)', () => {
  const ali = emp();
  const bilal = emp({ id: 'e2', name: 'Bilal', monthlySalaryFils: aed(1000) });
  const split = (emps: Employee[], pays: PayRow[], month = '2026-12') => {
    const p = payrollOf(emps, pays, month);
    const s = splitPayroll(p.rows);
    return { all: p.leftFils, waiting: s.waiting.map((r) => [r.employee.name, r.leftFils]), settled: s.settled.map((r) => r.employee.name) };
  };

  it('the sum is the sum of the rows: what was left of the last month in it, one ahead takes from nobody', () => {
    const p = split([ali, bilal], [pay({ kind: 'salary', amountFils: aed(1500) }), pay({ employeeId: 'e2', amountFils: aed(2200) })]);
    expect(p.waiting).toEqual([['Ali', aed(2500)]]);
    expect(p.settled).toEqual(['Bilal']);
    expect(p.all).toBe(aed(2500));
  });

  it('all given and one not signed for — still waits, with nothing to give; signed, or not cash — settled', () => {
    const given = { month: '2026-11', kind: 'salary' as const, amountFils: aed(2000) };
    expect(split([ali], [pay(given)], '2026-11')).toEqual({ all: 0, waiting: [['Ali', 0]], settled: [] });
    expect(payrollOf([ali], [pay(given), pay({ kind: 'bonus', amountFils: aed(100), signatureMediaId: 'm' })], '2026-11').rows[0].unsignedFils).toBe(aed(2000));
    expect(split([ali], [pay({ ...given, signatureMediaId: 'm' })], '2026-11').settled).toEqual(['Ali']);
    expect(split([ali], [pay({ ...given, method: 'transfer' })], '2026-11').settled).toEqual(['Ali']);
  });

  it('no salary set — nothing to give him; let go with something owed — waits', () => {
    expect(split([emp({ monthlySalaryFils: 0 })], [])).toEqual({ all: 0, waiting: [], settled: ['Ali'] });
    expect(split([emp({ active: false, until: '2026-11' })], [pay({ amountFils: aed(500) })])).toEqual({ all: aed(1500), waiting: [['Ali', aed(1500)]], settled: [] });
  });

  it('a month before he was counted is not owed: he is there only with what he got in it', () => {
    const late = emp({ since: '2026-12' });
    expect(split([late], [], '2026-11')).toEqual({ all: 0, waiting: [], settled: [] });
    expect(split([late], [pay({ amountFils: aed(500), signatureMediaId: 'm' })], '2026-11')).toEqual({ all: 0, waiting: [], settled: ['Ali'] });
  });

  it('opens on the last month while it is owed for', () => {
    expect(payMonth([ali], [pay({})], '2026-12')).toBe('2026-11');
    // an advance of the new month does not close the last one
    expect(payMonth([ali], [pay({ month: '2026-12' })], '2026-12')).toBe('2026-11');
  });

  it('…on this one: all given, paid ahead, a salary of this month given (the rest is carried into it), nobody counted then', () => {
    const paid = (p: Partial<PayRow> = {}) => pay({ kind: 'salary', amountFils: aed(2000), ...p });
    expect(payMonth([ali], [paid()], '2026-12')).toBe('2026-12');
    expect(payMonth([ali], [paid({ amountFils: aed(2100) })], '2026-12')).toBe('2026-12');
    expect(payMonth([ali], [pay({}), paid({ month: '2026-12' })], '2026-12')).toBe('2026-12');
    expect(payMonth([emp({ since: '2026-12' })], [], '2026-12')).toBe('2026-12');
    expect(payMonth([emp({ monthlySalaryFils: 0 })], [], '2026-12')).toBe('2026-12');
    expect(payMonth([], [], '2026-12')).toBe('2026-12');
  });
});

describe('months', () => {
  it('shiftMonth crosses years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-05', -17)).toBe('2024-12');
  });
});
