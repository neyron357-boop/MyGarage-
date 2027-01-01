import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate, monthKey } from '../domain/dates';
import { shiftMonth } from '../domain/payroll';
import type { Employee } from '../domain/types';
import { removeEntry, restoreEntry, updateEntry } from './entries';
import { loadLedger, setOpeningBalances } from './ledger';
import { cashState, cashToGive, paySalary } from './money';
import {
  addDeduction,
  addPosition,
  hidePosition,
  jobCrew,
  loadPayroll,
  loadPositions,
  loadStaff,
  removeDeduction,
  restoreDeduction,
  saveEmployee,
  savePosition,
  showPosition,
  signSalary,
} from './payroll';
import { ensureSeed } from './seed';

/*
 * v1.25 — salaries and staff (the owner: «доскональный качественный учёт зарплат, авансов… подпись сотрудника, чтобы он
 * поставил во время того, когда получит… разные должности, нужно чтобы можно было менять профессии, то есть должности»).
 */

const sig = () => new Blob(['signature'], { type: 'image/png' });
const month = monthKey();

async function ali(p: Partial<Employee> = {}): Promise<Employee> {
  return saveEmployee({
    id: uid(),
    name: '  Ali  Hassan ',
    role: 'mechanic',
    monthlySalaryFils: 200_000,
    active: true,
    ...p,
  });
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  // The seed's two mechanics are not part of these cases.
  await db.employees.clear();
});

describe('money given — with his signature', () => {
  it('an advance in cash: an expense of «Зарплаты», out of the cash box, his signature kept with it', async () => {
    const e = await ali();
    expect(e.name).toBe('Ali Hassan');
    expect(e.since).toBe(month);
    const before = (await cashState()).expected;
    const expenseId = await paySalary({
      employeeId: e.id,
      month,
      kind: 'advance',
      amountFils: 50_000,
      method: 'cash',
      signature: sig(),
    });
    const [pay] = await db.salaryPayments.toArray();
    expect(pay.expenseId).toBe(expenseId);
    expect(pay.signatureMediaId).toBeTruthy();
    expect(pay.signedAt).toBeTruthy();
    const media = await db.media.get(pay.signatureMediaId!);
    expect(media).toMatchObject({
      ownerType: 'salary',
      ownerId: pay.id,
      slot: 'signature',
      kind: 'signature',
      locked: false,
    });
    expect((await cashState()).expected).toBe(before - 50_000);
    const exp = (await db.expenses.get(expenseId))!;
    expect(exp.vendor).toBe('Ali Hassan');
    expect(exp.note).toBeUndefined();
    const line = (await loadLedger()).entries.find((x) => x.id === expenseId)!;
    expect(line.salary).toMatchObject({
      kind: 'advance',
      month,
      signed: true,
      employeeId: e.id,
    });
  });

  it('deleted from the book — the payment and its signature go; «Отменить» brings both back', async () => {
    const e = await ali();
    const expenseId = await paySalary({
      employeeId: e.id,
      month,
      kind: 'salary',
      amountFils: 150_000,
      method: 'cash',
      signature: sig(),
    });
    const [pay] = await db.salaryPayments.toArray();
    const removed = await removeEntry({ source: 'expense', id: expenseId });
    expect(await db.salaryPayments.count()).toBe(0);
    expect(await db.media.get(pay.signatureMediaId!)).toBeUndefined();
    expect(await db.mediaBlobs.get(pay.signatureMediaId!)).toBeUndefined();
    await restoreEntry(removed);
    expect(await db.salaryPayments.get(pay.id)).toBeTruthy();
    expect(await db.media.get(pay.signatureMediaId!)).toBeTruthy();
    expect(await db.mediaBlobs.get(pay.signatureMediaId!)).toBeTruthy();
  });

  it('given unsigned — signed later, once; the month says how many are not signed', async () => {
    const e = await ali();
    await paySalary({
      employeeId: e.id,
      month,
      kind: 'advance',
      amountFils: 30_000,
      method: 'cash',
    });
    await paySalary({
      employeeId: e.id,
      month,
      kind: 'advance',
      amountFils: 20_000,
      method: 'transfer',
    });
    let roll = await loadPayroll(month);
    expect(roll.rows[0].unsigned).toBe(1);
    const cashPay = (await db.salaryPayments.toArray()).find((p) => p.method === 'cash')!;
    await signSalary(cashPay.id, sig());
    const signed = (await db.salaryPayments.get(cashPay.id))!;
    expect(signed.signatureMediaId).toBeTruthy();
    await signSalary(cashPay.id, sig());
    expect((await db.salaryPayments.get(cashPay.id))!.signatureMediaId).toBe(signed.signatureMediaId);
    roll = await loadPayroll(month);
    expect(roll.rows[0].unsigned).toBe(0);
  });

  it('the book changes its sum, way and day — his month follows', async () => {
    const e = await ali();
    const expenseId = await paySalary({
      employeeId: e.id,
      month,
      kind: 'advance',
      amountFils: 30_000,
      method: 'cash',
    });
    await updateEntry({ source: 'expense', id: expenseId }, { amountFils: 40_000 });
    await updateEntry({ source: 'expense', id: expenseId }, { method: 'card' });
    const view = (await loadStaff(e.id, month))!;
    expect(view.month.advanceFils).toBe(40_000);
    expect(view.month.rows[0].method).toBe('card');
    expect(view.month.leftFils).toBe(160_000);
  });

  it('a day after today, or no sum — not given', async () => {
    const e = await ali();
    await expect(
      paySalary({
        employeeId: e.id,
        month,
        kind: 'advance',
        amountFils: 0,
        method: 'cash',
      }),
    ).rejects.toThrow();
    await expect(
      paySalary({
        employeeId: e.id,
        month,
        kind: 'advance',
        amountFils: 1000,
        method: 'cash',
        date: '2999-01-01',
      }),
    ).rejects.toThrow();
    expect(await db.salaryPayments.count()).toBe(0);
  });
});

describe('his month', () => {
  it('salary, advances, a bonus, a deduction — and what is still to pay', async () => {
    const e = await ali();
    await paySalary({
      employeeId: e.id,
      month,
      kind: 'advance',
      amountFils: 50_000,
      method: 'cash',
      signature: sig(),
    });
    await paySalary({
      employeeId: e.id,
      month,
      kind: 'bonus',
      amountFils: 10_000,
      method: 'cash',
      note: 'Sunday',
      signature: sig(),
    });
    const d = await addDeduction({
      employeeId: e.id,
      month,
      amountFils: 5_000,
      note: 'broken tool',
    });
    let m = (await loadStaff(e.id, month))!.month;
    expect(m.salaryFils).toBe(200_000);
    expect(m.dueFils).toBe(200_000 + 10_000 - 5_000);
    expect(m.paidFils).toBe(60_000);
    expect(m.leftFils).toBe(145_000);
    expect(m.rows.find((r) => r.kind === 'bonus')!.note).toBe('Sunday');
    // A deduction moves no money: not in the book.
    expect((await loadLedger()).entries.some((x) => x.salary?.kind === 'deduction')).toBe(false);
    const gone = await removeDeduction(d.id);
    m = (await loadStaff(e.id, month))!.month;
    expect(m.leftFils).toBe(150_000);
    await restoreDeduction(gone);
    m = (await loadStaff(e.id, month))!.month;
    expect(m.leftFils).toBe(145_000);
  });

  it('what a month left is carried to the next', async () => {
    const last = shiftMonth(month, -1);
    const e = await ali({ since: last });
    await paySalary({
      employeeId: e.id,
      month: last,
      kind: 'salary',
      amountFils: 150_000,
      method: 'transfer',
      date: dubaiDate(),
    });
    const m = (await loadStaff(e.id, month))!.month;
    expect(m.carryFils).toBe(50_000);
    expect(m.leftFils).toBe(250_000);
    expect((await loadPayroll(month)).leftFils).toBe(250_000);
  });
});

describe('«Зарплаты» opens on what is owed (v1.161)', () => {
  it('the last month while it is owed for, this one once it is given; a month asked is that month', async () => {
    const last = shiftMonth(month, -1);
    const e = await ali({ since: last });
    expect(await loadPayroll()).toMatchObject({ month: last, leftFils: 200_000 });
    expect((await loadPayroll(month)).month).toBe(month);
    const id = await paySalary({ employeeId: e.id, month: last, kind: 'salary', amountFils: 200_000, method: 'cash' });
    expect(await loadPayroll()).toMatchObject({ month, leftFils: 200_000 });
    await removeEntry({ source: 'expense', id });
    expect((await loadPayroll()).month).toBe(last);
  });

  it('the cash there is to give — what «Касса» says; not known or below zero — nothing', async () => {
    expect(await cashToGive()).toBeUndefined();
    await setOpeningBalances(150_000, 0);
    expect(await cashToGive()).toBe(150_000);
    const e = await ali();
    await paySalary({ employeeId: e.id, month, kind: 'salary', amountFils: 100_000, method: 'cash' });
    expect(await cashToGive()).toBe((await cashState()).expected);
    await paySalary({ employeeId: e.id, month, kind: 'salary', amountFils: 100_000, method: 'transfer' });
    expect(await cashToGive()).toBe(50_000);
    await paySalary({ employeeId: e.id, month, kind: 'advance', amountFils: 60_000, method: 'cash' });
    expect(await cashToGive()).toBeUndefined();
  });
});

describe('his position and salary change — the months before keep theirs', () => {
  it('a raise and another position from this month: last month still on the old ones; the history says so', async () => {
    const last = shiftMonth(month, -1);
    const e = await ali({ since: last });
    const next = await saveEmployee({
      ...e,
      role: 'electrician',
      monthlySalaryFils: 250_000,
    });
    expect(next.role).toBe('electrician');
    expect(next.history?.map((s) => [s.from, s.role, s.salaryFils])).toEqual([
      [last, 'mechanic', 200_000],
      [month, 'electrician', 250_000],
    ]);
    const view = (await loadStaff(e.id, month))!;
    expect(view.month.salaryFils).toBe(250_000);
    expect(view.month.carryFils).toBe(200_000);
    expect((await loadStaff(e.id, last))!.month.salaryFils).toBe(200_000);
  });

  it('let go — no salary after this month; back — counted again', async () => {
    const e = await ali();
    const gone = await saveEmployee({ ...e, active: false });
    expect(gone.until).toBe(month);
    expect((await loadStaff(e.id, shiftMonth(month, 1)))!.month.salaryFils).toBe(0);
    const back = await saveEmployee({ ...gone, active: true });
    expect(back.until).toBeUndefined();
  });

  it('a name is needed', async () => {
    await expect(
      saveEmployee({
        id: uid(),
        name: '  ',
        role: 'mechanic',
        monthlySalaryFils: 0,
        active: true,
      }),
    ).rejects.toThrow();
  });
});

describe('positions', () => {
  it('the garage’s own — added once by its name, renamed, taken out and back; an app’s one renamed under one id', async () => {
    const p = await addPosition('Шиномонтажник');
    expect(p.code).toMatch(/^p_/);
    const again = await addPosition('  шиномонтажник ');
    expect(again.code).toBe(p.code);
    expect((await db.positions.toArray()).length).toBe(1);
    await savePosition(p.code, {
      nameRu: 'Шиномонтажник',
      nameEn: 'Tyre fitter',
      crew: true,
    });
    await hidePosition(p.code);
    expect((await loadPositions()).find((x) => x.code === p.code)!.active).toBe(false);
    await showPosition(p.code);
    expect((await loadPositions()).find((x) => x.code === p.code)!.active).toBe(true);

    await savePosition('helper', {
      nameRu: 'Ученик',
      nameEn: 'Helper',
      crew: true,
    });
    expect(await db.positions.get('pos:helper')).toMatchObject({
      code: 'helper',
      nameRu: 'Ученик',
    });
    await hidePosition('helper');
    expect((await db.positions.toArray()).filter((x) => x.code === 'helper')).toHaveLength(1);
  });

  it('a job’s mechanics are those who work on the cars — and whoever is already on it', async () => {
    const mech = await ali();
    const washer = await saveEmployee({
      id: uid(),
      name: 'Wasim',
      role: 'washer',
      monthlySalaryFils: 100_000,
      active: true,
    });
    expect((await jobCrew()).map((e) => e.name)).toEqual(['Ali Hassan']);
    expect((await jobCrew([washer.id])).map((e) => e.name).sort()).toEqual(['Ali Hassan', 'Wasim']);
    const own = await addPosition('Мастер-приёмщик', false);
    await saveEmployee({ ...mech, role: own.code });
    expect(await jobCrew()).toHaveLength(0);
  });
});
