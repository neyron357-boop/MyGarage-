import { db, uid } from '../db/db';
import { dubaiDate, monthKey, nowIso } from '../domain/dates';
import {
  appPositionId,
  cleanName,
  isAppPosition,
  isCrew,
  positionNamed,
  positionsOf,
  staffMonth,
  staffMonths,
  payMonth,
  payrollOf,
  withStep,
  type PayRow,
  type Payroll,
  type Position,
  type StaffMonth,
} from '../domain/payroll';
import type { Employee, Expense, SalaryPayment, StaffPosition } from '../domain/types';
import type { PdfFile } from './documents';
import { AppError } from './errors';
import { addMedia } from './media';

/*
 * Staff and their money (v1.25): positions, an employee's card with his history, what was given and held back, his
 * signature. The rules — domain/payroll.ts; the money itself (an advance, the salary, a bonus) — `paySalary`
 * (services/money.ts): an expense of «Зарплаты» each, deleted and changed as any operation (services/entries.ts — its
 * signature goes with it). A deduction moves no money: it is written and taken back here.
 */

// ---------- positions ----------

export async function loadPositions(): Promise<Position[]> {
  return positionsOf(await db.positions.toArray());
}

/** A position of the garage's own, by its name (the same in both languages). One of that name there — it (back in the list). */
export async function addPosition(name: string, crew = true): Promise<Position> {
  const n = cleanName(name);
  if (!n) throw new AppError('err.nameRequired');
  return db.transaction('rw', db.positions, async () => {
    const list = positionsOf(await db.positions.toArray());
    const had = positionNamed(list, n);
    if (had) {
      if (!had.active) await writePosition(had, { active: true });
      return { ...had, active: true };
    }
    const id = uid();
    const p: StaffPosition = {
      id,
      code: `p_${id.slice(0, 8)}`,
      nameRu: n,
      nameEn: n,
      active: true,
      crew,
    };
    await db.positions.add(p);
    return {
      code: p.code,
      nameRu: n,
      nameEn: n,
      active: true,
      crew,
      own: true,
    };
  });
}

/** An app's position is written the first time it is changed — under one id on every device. */
async function writePosition(p: Position, patch: Partial<Pick<StaffPosition, 'nameRu' | 'nameEn' | 'active' | 'crew'>>): Promise<void> {
  const saved = await db.positions.where('code').equals(p.code).first();
  if (saved) {
    await db.positions.update(saved.id, patch);
    return;
  }
  if (!isAppPosition(p.code)) throw new AppError('err.notFound');
  await db.positions.put({
    id: appPositionId(p.code),
    code: p.code,
    nameRu: p.nameRu,
    nameEn: p.nameEn,
    active: p.active,
    crew: p.crew,
    ...patch,
  });
}

async function positionOf(code: string): Promise<Position> {
  const p = (await loadPositions()).find((x) => x.code === code);
  if (!p) throw new AppError('err.notFound');
  return p;
}

/** Its names and whether it works on the cars, as edited (one name at least). */
export async function savePosition(code: string, patch: { nameRu: string; nameEn: string; crew: boolean }): Promise<void> {
  const nameRu = cleanName(patch.nameRu);
  const nameEn = cleanName(patch.nameEn);
  if (!nameRu && !nameEn) throw new AppError('err.nameRequired');
  await writePosition(await positionOf(code), {
    nameRu,
    nameEn,
    crew: patch.crew,
  });
}

/** Out of the list (those who have it keep its name). Returns it for «Отменить». */
export async function hidePosition(code: string): Promise<Position> {
  const p = await positionOf(code);
  if (code === 'other') throw new AppError('err.notFound');
  await writePosition(p, { active: false });
  return p;
}

/** «Отменить» of `hidePosition`. */
export async function showPosition(code: string): Promise<void> {
  await writePosition(await positionOf(code), { active: true });
}

// ---------- employees ----------

/** Those offered as a job's mechanics: working, in a position that works on the cars — and those already on it. */
export async function jobCrew(onIt: readonly string[] = []): Promise<Employee[]> {
  const [staff, positions] = await Promise.all([db.employees.toArray(), loadPositions()]);
  return staff.filter((e) => (e.active && isCrew(e, positions)) || onIt.includes(e.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * An employee as edited. A new one is counted from this month (`since`); a change of the position or the salary is a
 * step of his history from `from` (this month by default) — the months before keep theirs; let go — `until` this month
 * (back — none). Returns him as saved.
 */
export async function saveEmployee(next: Employee, opts: { from?: string } = {}): Promise<Employee> {
  const name = cleanName(next.name);
  if (!name) throw new AppError('err.nameRequired');
  if (!(next.monthlySalaryFils >= 0)) throw new AppError('err.amountRequired');
  const thisMonth = monthKey();
  const phone = next.phone?.trim() || undefined;
  return db.transaction('rw', db.employees, async () => {
    const old = await db.employees.get(next.id);
    let e: Employee;
    if (!old) {
      e = {
        ...next,
        name,
        phone,
        since: next.since ?? thisMonth,
        history: undefined,
        until: next.active ? undefined : thisMonth,
      };
    } else {
      const step = withStep(
        old,
        {
          role: next.role,
          salaryFils: next.monthlySalaryFils,
          from: opts.from ?? thisMonth,
          at: nowIso(),
        },
        thisMonth,
      );
      e = {
        ...old,
        name,
        phone,
        active: next.active,
        since: next.since ?? old.since,
        ...(step ?? {}),
      };
      if (old.active && !next.active) e.until = thisMonth;
      if (!old.active && next.active) delete e.until;
    }
    await db.employees.put(e);
    return e;
  });
}

// ---------- payments ----------

/**
 * His payments of every month, each with its day and — money — its sum and way as its expense has them now (the book
 * changes them: `updateEntry`). A payment whose expense is gone (deleted on another device, not here yet) — as written.
 */
export async function payRows(employeeId?: string): Promise<PayRow[]> {
  const pays = employeeId ? await db.salaryPayments.where('employeeId').equals(employeeId).toArray() : await db.salaryPayments.toArray();
  const ids = pays.map((p) => p.expenseId).filter((x): x is string => !!x);
  const exps = new Map((await db.expenses.bulkGet(ids)).filter((e): e is Expense => !!e).map((e) => [e.id, e]));
  return pays.map((p): PayRow => {
    const e = p.expenseId ? exps.get(p.expenseId) : undefined;
    if (!e) return { ...p, day: p.date ?? dubaiDate(p.paidAt) };
    return {
      ...p,
      amountFils: e.amountFils,
      method: e.method === 'credit' ? p.method : e.method,
      day: e.date,
    };
  });
}

/** The month of all the staff; none asked — the one to open on (`payMonth`). */
export async function loadPayroll(asked?: string): Promise<Payroll & { month: string; positions: Position[] }> {
  const [emps, rows, positions] = await Promise.all([db.employees.toArray(), payRows(), loadPositions()]);
  const month = asked ?? payMonth(emps, rows, monthKey());
  return { ...payrollOf(emps, rows, month), month, positions };
}

export interface StaffView {
  employee: Employee;
  positions: Position[];
  month: StaffMonth;
  /** His months with anything in them, newest first. */
  months: StaffMonth[];
}

/** One employee: the month asked, and his months. */
export async function loadStaff(id: string, month: string): Promise<StaffView | null> {
  const employee = await db.employees.get(id);
  if (!employee) return null;
  const [rows, positions] = await Promise.all([payRows(id), loadPositions()]);
  return {
    employee,
    positions,
    month: staffMonth(employee, rows, month),
    months: staffMonths(employee, rows, monthKey() > month ? monthKey() : month),
  };
}

/** The salary payment an expense is (the book's sheet shows whose it is, for which month, and his signature). */
export async function salaryOfExpense(expenseId: string): Promise<{
  pay: SalaryPayment;
  employee?: Employee;
  positions: Position[];
} | null> {
  const pay = await db.salaryPayments.filter((s) => s.expenseId === expenseId).first();
  if (!pay) return null;
  const [employee, positions] = await Promise.all([db.employees.get(pay.employeeId), loadPositions()]);
  return { pay, employee, positions };
}

/** His signature that he got it, given later (once: a signed one stays as signed). */
export async function signSalary(id: string, signature: Blob): Promise<void> {
  const p = await db.salaryPayments.get(id);
  if (!p) throw new AppError('err.notFound');
  if (p.signatureMediaId) return;
  const m = await addSignature(id, signature);
  await db.salaryPayments.update(id, {
    signatureMediaId: m,
    signedAt: nowIso(),
  });
}

/** The picture of the signature, under the payment (not locked: a payment deleted takes it with it — services/entries.ts). */
export async function addSignature(paymentId: string, signature: Blob): Promise<string> {
  return (
    await addMedia({
      ownerType: 'salary',
      ownerId: paymentId,
      slot: 'signature',
      file: signature,
      kind: 'signature',
      compress: false,
      locked: false,
    })
  ).id;
}

/** Held back of a month's salary (a fine, a damage): no money moves, the month owes that much less. */
export async function addDeduction(input: { employeeId: string; month: string; amountFils: number; note?: string; date?: string }): Promise<SalaryPayment> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  const date = input.date ?? dubaiDate();
  if (date > dubaiDate()) throw new AppError('err.futureDate');
  if (!(await db.employees.get(input.employeeId))) throw new AppError('err.notFound');
  const p: SalaryPayment = {
    id: uid(),
    employeeId: input.employeeId,
    month: input.month,
    kind: 'deduction',
    amountFils: input.amountFils,
    method: 'cash',
    paidAt: nowIso(),
    date,
    note: input.note?.trim() || undefined,
  };
  await db.salaryPayments.add(p);
  return p;
}

/** A deduction taken back (a payment goes through the book — `removeEntry`). Returns it for «Отменить». */
export async function removeDeduction(id: string): Promise<SalaryPayment> {
  const p = await db.salaryPayments.get(id);
  if (!p || p.kind !== 'deduction') throw new AppError('err.notFound');
  await db.salaryPayments.delete(id);
  return p;
}

/** «Отменить» of `removeDeduction` (his card still there). */
export async function restoreDeduction(p: SalaryPayment): Promise<void> {
  if (await db.employees.get(p.employeeId)) await db.salaryPayments.put(p);
}

/** His payslip for a month (English, the garage's documents' look): what was owed, given, held back, and his signatures. */
export async function payslipPdf(employeeId: string, month: string): Promise<PdfFile> {
  const view = await loadStaff(employeeId, month);
  if (!view) throw new AppError('err.notFound');
  const { renderPayslip } = await import('../pdf/payslip');
  return {
    blob: await renderPayslip(view),
    filename: `Payslip - ${view.employee.name} - ${month}.pdf`,
  };
}
