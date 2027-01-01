import type { Employee, Lang, SalaryPayment, StaffPosition, StaffStep } from './types';

/*
 * Salaries and staff (v1.25, the owner: «доскональный качественный учёт зарплат, авансов… подпись сотрудника, чтобы он
 * поставил во время того, когда получит… разные должности есть, нужно чтобы можно было менять профессии, то есть
 * должности»). Pure rules only — the services write (services/payroll.ts), the screens show.
 *
 * - A position: the app's (`POSITIONS`, not written until renamed or taken out — then a record `pos:<code>`) or the
 *   garage's own (`p_…`). An employee keeps its code; a position taken out of the list keeps its name on him.
 *   «Works on the cars» (`crew`) — offered as a job's mechanic; a washer, a driver, a manager are staff, not mechanics.
 * - The salary of a month: the step of the employee's history it falls in (`salaryFor`): a raise from December does not
 *   change November. A change of the position or the salary is a step (`withStep`), kept with the day it was made.
 * - A month of an employee (`staffMonth`): his salary, what was given for that month (advances, the salary, bonuses) and
 *   what was held back of it (deductions — no money moves); bonuses are owed and paid at once. From `since` on, what is
 *   left of a month — owed to him, or paid ahead (an advance over the salary: he owes it back) — is carried to the next
 *   (`carryFils`): «к выплате» is everything still owed to him by the end of that month. Before `since` a month stands
 *   alone (the app did not count it); after `until` (let go) there is no salary, what is left is still carried.
 * - Money given by hand is signed by the one who got it: a cash payment without his signature is «без подписи»
 *   (`needsSignature`) until he signs it.
 */

/** The month the app began counting salaries (v1.25): an employee from before is owed nothing older than it. */
export const LEGACY_SINCE = '2026-12';

export interface Position {
  code: string;
  nameRu: string;
  nameEn: string;
  /** Offered in an employee's card. */
  active: boolean;
  /** Works on the cars — offered as a job's mechanic. */
  crew: boolean;
  /** The garage's own (not one of the app's). */
  own: boolean;
}

type AppPosition = Pick<Position, 'code' | 'nameRu' | 'nameEn' | 'crew'>;

/** The app's positions, in their order (`other` — always last). The first three are the ones employees had before v1.25. */
export const POSITIONS: readonly AppPosition[] = [
  { code: 'mechanic', nameRu: 'Механик', nameEn: 'Mechanic', crew: true },
  {
    code: 'electrician',
    nameRu: 'Механик-электрик',
    nameEn: 'Auto electrician',
    crew: true,
  },
  { code: 'ac', nameRu: 'Кондиционерщик', nameEn: 'AC technician', crew: true },
  {
    code: 'body',
    nameRu: 'Жестянщик-маляр',
    nameEn: 'Denter & painter',
    crew: true,
  },
  { code: 'helper', nameRu: 'Помощник механика', nameEn: 'Helper', crew: true },
  { code: 'washer', nameRu: 'Мойщик', nameEn: 'Car washer', crew: false },
  { code: 'driver', nameRu: 'Водитель', nameEn: 'Driver', crew: false },
  { code: 'manager', nameRu: 'Менеджер', nameEn: 'Manager', crew: false },
  {
    code: 'accountant',
    nameRu: 'Бухгалтер',
    nameEn: 'Accountant',
    crew: false,
  },
  // Before v1.25 every employee was offered as a mechanic — «Другое» too, so it still is.
  { code: 'other', nameRu: 'Другое', nameEn: 'Other', crew: true },
];

const APP_CODES = new Set(POSITIONS.map((p) => p.code));
export const isAppPosition = (code: string) => APP_CODES.has(code);
/** The record an app's position is kept in, once renamed or taken out: one id on every device. */
export const appPositionId = (code: string) => `pos:${code}`;

const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
export const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');

/** Every position: the app's (as the garage renamed them), the garage's own by name, «Другое» last. */
export function positionsOf(saved: readonly StaffPosition[]): Position[] {
  const byCode = new Map(saved.map((p) => [p.code, p]));
  const app = POSITIONS.map((p): Position => {
    const s = byCode.get(p.code);
    return s
      ? {
          ...p,
          nameRu: s.nameRu || p.nameRu,
          nameEn: s.nameEn || p.nameEn,
          active: s.active,
          crew: s.crew,
          own: false,
        }
      : { ...p, active: true, own: false };
  });
  const own = saved
    .filter((p) => !APP_CODES.has(p.code))
    .map((p): Position => ({
      code: p.code,
      nameRu: p.nameRu,
      nameEn: p.nameEn,
      active: p.active,
      crew: p.crew,
      own: true,
    }))
    .sort((a, b) => plain(a.nameRu || a.nameEn).localeCompare(plain(b.nameRu || b.nameEn)));
  const other = app.filter((p) => p.code === 'other');
  return [...app.filter((p) => p.code !== 'other'), ...own, ...other];
}

/** Its name in this language (the other one's when this one is empty). */
export function nameIn(p: Pick<Position, 'nameRu' | 'nameEn'>, lang: Lang): string {
  return (lang === 'ru' ? p.nameRu || p.nameEn : p.nameEn || p.nameRu).trim();
}

/** The name of a position by its code ('' — one this device does not know yet). */
export function positionName(code: string, list: readonly Position[], lang: Lang): string {
  const p = list.find((x) => x.code === code);
  return p ? nameIn(p, lang) : '';
}

/** The position of this name, in either language, whatever the case and spaces (one typed twice is one). */
export function positionNamed(list: readonly Position[], name: string): Position | undefined {
  const n = plain(name);
  if (!n) return undefined;
  return list.find((p) => plain(p.nameRu) === n || plain(p.nameEn) === n);
}

/** A new name typed in this language: the garage's own is named the same in both, an app's one — in this language only. */
export function renamed(p: Position, name: string, lang: Lang): Pick<Position, 'nameRu' | 'nameEn'> {
  const n = cleanName(name);
  if (p.own || plain(p.nameRu) === plain(p.nameEn)) return { nameRu: n, nameEn: n };
  return lang === 'ru' ? { nameRu: n, nameEn: p.nameEn } : { nameRu: p.nameRu, nameEn: n };
}

/** Offered as a job's mechanic: his position works on the cars (one this device does not know yet — yes, as before). */
export function isCrew(e: Pick<Employee, 'role'>, list: readonly Position[]): boolean {
  return list.find((p) => p.code === e.role)?.crew ?? true;
}

// ---------- months ----------

/** "YYYY-MM" n months later (earlier when n < 0). */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
}

/** The first month counted: his own, else the month the app began counting. */
export const sinceOf = (e: Pick<Employee, 'since'>): string => e.since ?? LEGACY_SINCE;

/** His salary is owed for this month: from `since`, up to the month he was let go (one let go before v1.25 — none). */
export const accrues = (e: Pick<Employee, 'since' | 'until' | 'active'>, month: string): boolean => month >= sinceOf(e) && (e.until ? month <= e.until : e.active !== false);

const byFrom = (a: StaffStep, b: StaffStep) => a.from.localeCompare(b.from) || a.at.localeCompare(b.at);

/** The step of his history a month falls in (the first one for a month before all of them; none — no history). */
function stepFor(e: Pick<Employee, 'history'>, month: string): StaffStep | undefined {
  const steps = [...(e.history ?? [])].sort(byFrom);
  let s: StaffStep | undefined;
  for (const x of steps) if (x.from <= month) s = x;
  return s ?? steps[0];
}

/** His salary for this month, as it was then. */
export function salaryFor(e: Pick<Employee, 'monthlySalaryFils' | 'history'>, month: string): number {
  return stepFor(e, month)?.salaryFils ?? e.monthlySalaryFils;
}

/** His position in this month, as it was then. */
export function roleFor(e: Pick<Employee, 'role' | 'history'>, month: string): string {
  return stepFor(e, month)?.role ?? e.role;
}

/**
 * A change of his position or salary from a month on, as a step of his history (the first change keeps what he had
 * before as the first step). The same month changed again — the new one stands in its place. Nothing changed — null.
 * What he has now (`role`, `monthlySalaryFils`) — the step this month falls in.
 */
export function withStep(
  e: Pick<Employee, 'role' | 'monthlySalaryFils' | 'history' | 'since'>,
  next: { role: string; salaryFils: number; from: string; at: string },
  thisMonth: string,
): Pick<Employee, 'role' | 'monthlySalaryFils' | 'history'> | null {
  // As it already is from that month: no step (a later step keeps its own).
  if (roleFor(e, next.from) === next.role && salaryFor(e, next.from) === next.salaryFils) return null;
  const before: StaffStep[] = e.history?.length
    ? [...e.history]
    : [
        {
          from: sinceOf(e),
          role: e.role,
          salaryFils: e.monthlySalaryFils,
          at: next.at,
        },
      ];
  const history = [
    ...before.filter((s) => s.from !== next.from),
    {
      from: next.from,
      role: next.role,
      salaryFils: next.salaryFils,
      at: next.at,
    },
  ].sort(byFrom);
  const now = { history, role: e.role, monthlySalaryFils: e.monthlySalaryFils };
  return {
    history,
    role: roleFor(now, thisMonth),
    monthlySalaryFils: salaryFor(now, thisMonth),
  };
}

// ---------- a month of an employee ----------

/** Money given or held back, with the day it was given (a payment's — its expense's). */
export type PayRow = SalaryPayment & { day: string };

export const isMoney = (p: Pick<SalaryPayment, 'kind'>) => p.kind !== 'deduction';

/** Cash given by hand without the signature of the one who got it. */
export const needsSignature = (p: Pick<SalaryPayment, 'kind' | 'method' | 'signatureMediaId'>) => isMoney(p) && p.method === 'cash' && !p.signatureMediaId;

export interface StaffMonth {
  month: string;
  /** Counted by the app (from `since`): what is left is carried on. */
  counted: boolean;
  /** The salary owed for it (0 after he was let go). */
  salaryFils: number;
  advanceFils: number;
  salaryPaidFils: number;
  bonusFils: number;
  deductionFils: number;
  /** Given for it: advances + the salary + bonuses. */
  paidFils: number;
  /** Owed for it: the salary + bonuses − deductions. */
  dueFils: number;
  /** From the months before it: owed to him (> 0) or paid ahead (< 0). */
  carryFils: number;
  /** Still to pay him by its end (< 0 — paid ahead: he owes it back). */
  leftFils: number;
  /** Its payments and deductions, the day they were given (oldest first). */
  rows: PayRow[];
}

function sums(rows: readonly PayRow[]) {
  const s = {
    advanceFils: 0,
    salaryPaidFils: 0,
    bonusFils: 0,
    deductionFils: 0,
  };
  for (const p of rows) {
    if (p.kind === 'advance') s.advanceFils += p.amountFils;
    else if (p.kind === 'salary') s.salaryPaidFils += p.amountFils;
    else if (p.kind === 'bonus') s.bonusFils += p.amountFils;
    else s.deductionFils += p.amountFils;
  }
  return s;
}

/** What one month of his comes to by itself: owed minus given. */
function monthOwes(e: Pick<Employee, 'monthlySalaryFils' | 'history' | 'since' | 'until' | 'active'>, month: string, rows: readonly PayRow[]): number {
  const s = sums(rows);
  const salary = accrues(e, month) ? salaryFor(e, month) : 0;
  return salary + s.bonusFils - s.deductionFils - (s.advanceFils + s.salaryPaidFils + s.bonusFils);
}

/** One month of one employee (his payments of any months: only that month's and the counted ones before it are read). */
export function staffMonth(e: Pick<Employee, 'id' | 'monthlySalaryFils' | 'history' | 'since' | 'until' | 'active'>, pays: readonly PayRow[], month: string): StaffMonth {
  const mine = pays.filter((p) => p.employeeId === e.id);
  const byMonth = new Map<string, PayRow[]>();
  for (const p of mine) byMonth.set(p.month, [...(byMonth.get(p.month) ?? []), p]);
  const rows = [...(byMonth.get(month) ?? [])].sort((a, b) => a.day.localeCompare(b.day) || a.paidAt.localeCompare(b.paidAt));
  const s = sums(rows);
  const since = sinceOf(e);
  const counted = month >= since;
  const salaryFils = counted ? (accrues(e, month) ? salaryFor(e, month) : 0) : salaryFor(e, month);
  let carryFils = 0;
  if (counted) for (let m = since; m < month; m = shiftMonth(m, 1)) carryFils += monthOwes(e, m, byMonth.get(m) ?? []);
  const paidFils = s.advanceFils + s.salaryPaidFils + s.bonusFils;
  const dueFils = salaryFils + s.bonusFils - s.deductionFils;
  return {
    month,
    counted,
    salaryFils,
    ...s,
    paidFils,
    dueFils,
    carryFils,
    leftFils: carryFils + dueFils - paidFils,
    rows,
  };
}

/** What the salary sheet offers to pay: all that is left by the month's end (nothing when nothing is). */
export const toPay = (m: Pick<StaffMonth, 'leftFils'>): number => Math.max(0, m.leftFils);

/** His months with anything in them, newest first: from his first payment or `since`, up to this month. */
export function staffMonths(e: Pick<Employee, 'id' | 'monthlySalaryFils' | 'history' | 'since' | 'until' | 'active'>, pays: readonly PayRow[], upTo: string): StaffMonth[] {
  const mine = pays.filter((p) => p.employeeId === e.id);
  const first = [sinceOf(e), ...mine.map((p) => p.month)].sort()[0];
  const out: StaffMonth[] = [];
  for (let m = upTo; m >= first && out.length < 36; m = shiftMonth(m, -1)) {
    const sm = staffMonth(e, mine, m);
    if (sm.rows.length || (sm.counted && (sm.salaryFils || sm.leftFils))) out.push(sm);
  }
  return out;
}

export interface PayrollRow {
  employee: Employee;
  month: StaffMonth;
  /** Still to give him, as the list and its sum say it (`owedFor`). */
  leftFils: number;
  /** Cash he got this month without signing: how many times, and how much. */
  unsigned: number;
  unsignedFils: number;
}

export interface Payroll {
  rows: PayrollRow[];
  /** Owed for the month (salaries + bonuses − deductions) — to those counted in it, as what is left is (v1.164.1). */
  dueFils: number;
  /** Given them for it. */
  paidFils: number;
  /** Anything given in it — to one not counted in it yet too. */
  given: boolean;
  /** Still to pay, everyone — the sum of the rows' (paid ahead does not take from another's). */
  leftFils: number;
}

/** What is owed him for a month the app counts; one before it began counting him is owed nothing (`sinceOf`: «старое должным не считается»). */
const owedFor = (m: StaffMonth): number => (m.counted ? toPay(m) : 0);

/**
 * The month of all the staff: those working, and those let go who have something in it or still owed; working first,
 * by name, let go after them.
 */
export function payrollOf(emps: readonly Employee[], pays: readonly PayRow[], month: string): Payroll {
  const rows: PayrollRow[] = [];
  for (const e of emps) {
    const m = staffMonth(e, pays, month);
    if (!e.active && !m.rows.length && !m.leftFils && !accrues(e, month)) continue;
    const unsigned = m.rows.filter(needsSignature);
    rows.push({
      employee: e,
      month: m,
      leftFils: owedFor(m),
      unsigned: unsigned.length,
      unsignedFils: unsigned.reduce((s, p) => s + p.amountFils, 0),
    });
  }
  rows.sort((a, b) => Number(b.employee.active) - Number(a.employee.active) || a.employee.name.localeCompare(b.employee.name));
  const counted = rows.filter((r) => r.month.counted);
  return {
    rows,
    dueFils: counted.reduce((s, r) => s + r.month.dueFils, 0),
    paidFils: counted.reduce((s, r) => s + r.month.paidFils, 0),
    given: rows.some((r) => r.month.paidFils > 0),
    leftFils: rows.reduce((s, r) => s + r.leftFils, 0),
  };
}

/**
 * «Осталось раздать» (v1.161): whom something is still asked of — money to give him, or his signature for what he got — and those settled:
 * all given, taken ahead, or nothing owed. One the app did not count yet that month and who got nothing in it is in neither.
 */
export function splitPayroll(rows: readonly PayrollRow[]): { waiting: PayrollRow[]; settled: PayrollRow[] } {
  const there = rows.filter((r) => r.month.counted || r.month.rows.length > 0);
  const waits = (r: PayrollRow) => r.leftFils > 0 || r.unsigned > 0;
  return { waiting: there.filter(waits), settled: there.filter((r) => !waits(r)) };
}

/**
 * The month «Зарплаты» opens on (v1.161, the owner's №35: on the 1st the new month opened — nothing given, and all of a month not worked
 * yet «к выплате»): the last one while it is still owed for. Not once a salary of this month was given: what was left of the last one is
 * carried into it, and was in that sum.
 */
export function payMonth(emps: readonly Employee[], pays: readonly PayRow[], thisMonth: string): string {
  if (pays.some((p) => p.kind === 'salary' && p.month === thisMonth)) return thisMonth;
  const last = shiftMonth(thisMonth, -1);
  return payrollOf(emps, pays, last).leftFils > 0 ? last : thisMonth;
}

/** The legacy note a salary's expense was written with before v1.25 («advance 2026-11»): not the manager's words. */
export const machineNote = (p: Pick<SalaryPayment, 'kind' | 'month'>) => `${p.kind} ${p.month}`;
