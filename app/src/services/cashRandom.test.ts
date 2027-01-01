import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { countedBy } from '../domain/cash';
import { forgetLastNow, nowIso, shiftDay } from '../domain/dates';
import type { CashClosing } from '../domain/types';
import { paymentDay } from './cashDays';
import { removeEntry, restoreEntry, splitExpense, undoSplitExpense, updateEntry, type EntryPatch, type EntryRef } from './entries';
import { payCredit } from './debts';
import { addItem } from './estimate';
import { approveAll } from './flow';
import { addIncome, loadLedger, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, cashState, closeCashDay, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.154.1 — whatever is done to the money, in whatever order (random days of a garage, the same each run): the cash is what was counted last
 * and the cash after it; every operation is counted once; «Отменить» puts everything back to the field.
 */

/** A row of numbers from a seed (mulberry32). */
function dice(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n: number) => Math.floor(next() * n), of: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] };
}

const TABLES = ['expenses', 'incomes', 'payments', 'creditPayments', 'cashMovements', 'cashClosings'] as const;
/** The money as it stands, field by field (a field that is not there and one of nothing — the same). */
async function stands() {
  const out: Record<string, unknown> = {};
  for (const t of TABLES) out[t] = JSON.parse(JSON.stringify((await db.table(t).orderBy('id').toArray()).map((r) => ({ ...r, _t: undefined }))));
  return out;
}

async function holds() {
  const [st, book, payments, movements] = await Promise.all([cashState(), loadLedger(), db.payments.toArray(), db.cashMovements.toArray()]);
  const made = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  const sum = (list: typeof movements) => list.reduce((s, m) => s + (m.direction === 'in' ? m.amountFils : -m.amountFils), 0);
  // The cash: what was counted last and what came after it — in the box and in the book.
  const cash = (made.at(-1)?.actualFils ?? 100_000) + sum(movements.filter((m) => !m.closingId));
  expect([st.expected, book.cash]).toEqual([cash, cash]);
  for (const e of book.entries) if (e.closing) expect(e.cashAfter).toBe(e.closing.actualFils);
  // Every operation in cash — one movement of its sum, in one count or in none.
  const ops = [...(await db.expenses.toArray()), ...(await db.incomes.toArray()), ...(await db.creditPayments.toArray()), ...payments].filter((o) => o.method === 'cash');
  expect(movements.filter((m) => m.expenseId || m.incomeId || m.creditPaymentId || m.paymentId).map((m) => `${m.expenseId ?? m.incomeId ?? m.creditPaymentId ?? m.paymentId} ${m.amountFils}`).sort()).toEqual(ops.map((o) => `${o.id} ${o.amountFils}`).sort());
  for (const m of movements) if (m.closingId) expect(made.some((c) => c.id === m.closingId)).toBe(true);
  // The counts: one goes from another, never back in days; what each says is what it holds; what changed since adds up to its difference.
  const cards = new Map<string | undefined, number>();
  for (const p of payments.filter((x) => x.method === 'card')) {
    const d = paymentDay(p);
    const by = countedBy(d.day, d.typedAt, made, nowIso(), 'card');
    cards.set(by, (cards.get(by) ?? 0) + p.amountFils);
  }
  made.forEach((c, i) => {
    expect([c.openingFils, i === 0 || c.date >= made[i - 1].date]).toEqual([i ? made[i - 1].actualFils : 100_000, true]);
    expect(c.actualFils - c.diffFils).toBe(c.openingFils + sum(movements.filter((m) => m.closingId === c.id)));
    // (each card payment in one count's total at most)
    expect(c.cardTotalFils).toBe(cards.get(c.id) ?? 0);
  });
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

async function open(day: string) {
  forgetLastNow();
  vi.setSystemTime(new Date(`${day}T07:00:00+04:00`));
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
  const job = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '45454' }, make: 'Toyota', model: 'Camry', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(job.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: 90_000_000, vatRateBp: 0 });
  await approveAll(job.id);
  await quickInvoice(job.id);
  const category = (await db.expenseCategories.where('code').equals('parts').first())!.id;
  const owed = await addExpense({ date: day, categoryId: category, amountFils: 90_000_000, vatFils: 0, vendor: 'Made Up Parts', method: 'credit' });
  return { job: job.id, category, owed: owed.id };
}

/** `steps` things done at the garage, one after another, each checked; every change is taken back at once, half of them done again — and some taken back later, with money written and the box counted since. */
async function live(seed: number, steps: number) {
  const { below, of } = dice(seed);
  const D0 = of(['2027-03-02', '2027-02-26', '2026-12-29']);
  const { job, category, owed } = await open(D0);
  let n = 0;
  let minute = 8 * 60;
  const today = () => shiftDay(D0, n);
  const day = () => shiftDay(D0, Math.max(0, n - of([0, 0, 1, 1, 2, 3])));
  const fils = () => (1 + below(40)) * 1_000;
  const way = () => of(['cash', 'cash', 'card'] as const);
  /** Every operation written, in the order it was. */
  const done: EntryRef[] = [];
  /** «Отменить» of the last change, not tapped yet: money may be written and the box counted meanwhile. */
  let toast: (() => Promise<unknown>) | undefined;
  /** Done, taken back — all as it stood, to the field — and, half of the times, done all the same. */
  const andBack = async (what: () => Promise<() => Promise<unknown>>) => {
    const was = await stands();
    const undo = await what();
    await holds();
    await undo();
    expect(await stands()).toEqual(was);
    toast = below(2) ? await what() : undefined;
  };
  for (let i = 0; i < steps; i++) {
    minute += 1 + below(200);
    if (minute >= 23 * 60) {
      n += of([1, 1, 1, 2]);
      minute = 8 * 60 + below(120);
    }
    vi.setSystemTime(new Date(`${today()}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+04:00`));
    const ops: EntryRef[] = [];
    for (const o of done) if (await db.table(`${{ movement: 'cashMovement', credit: 'creditPayment' }[o.source as string] ?? o.source}s`).get(o.id)) ops.push(o);
    const act = below(ops.length ? 14 : 4);
    if (act === 0) done.push({ source: 'expense', id: (await addExpense({ date: day(), categoryId: category, amountFils: fils(), vatFils: 0, method: way() })).id });
    else if (act === 1) done.push({ source: 'income', id: (await addIncome({ date: day(), category: 'sales', amountFils: fils(), method: way() })).id });
    else if (act === 2) done.push({ source: 'payment', id: (await addPayment(job, { kind: 'payment', method: way(), amountFils: fils(), date: day() })).id });
    else if (act === 3) done.push({ source: 'movement', id: await addCashMovement({ direction: of(['in', 'out']), amountFils: fils(), reason: 'other', note: 'Test' }) });
    else if (act === 13) done.push({ source: 'credit', id: (await payCredit(owed, { method: way(), amountFils: fils(), date: day() })).id });
    else if (act <= 6) {
      const st = await cashState();
      if (st.movements.length) await closeCashDay(st.expected + of([0, 0, -10_000, 5_000]), 'Test');
    } else if (act === 7) {
      const last = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt)) as CashClosing[];
      if (last.length)
        await andBack(async () => {
          const gone = await removeEntry({ source: 'closing', id: of(last).id }).catch(() => undefined);
          return async () => gone && restoreEntry(gone);
        });
    } else {
      const ref = of(ops);
      const patch: EntryPatch | undefined = act <= 9 ? { date: day() } : act === 10 && ref.source !== 'movement' ? { method: way() } : act === 11 ? { amountFils: fils() } : undefined;
      const e = act === 12 && ref.source === 'expense' ? await db.expenses.get(ref.id) : undefined;
      if (e && !e.splitId && below(2))
        await andBack(async () => {
          const back = await splitExpense(e.id, [{ method: 'credit', amountFils: 400 }, { method: 'card', amountFils: e.amountFils - 400 }], { kind: 'new', name: 'Test Person' });
          return () => undoSplitExpense(back);
        });
      else
        await andBack(async () => {
          const back = patch ? await updateEntry(ref, patch) : await removeEntry(ref);
          return () => restoreEntry(back);
        });
    }
    await holds();
    if (toast && !below(4)) {
      await toast();
      toast = undefined;
      await holds();
    }
  }
}

describe('any order of things done to the money', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('seed %i', (seed) => live(seed, 40), 20_000);
});

/** Ten days of a box counted right each time, now and then an expense forgotten till the next day: once all is written, no count is short or over. */
async function honest(seed: number, evening: boolean) {
  const { below, of } = dice(seed);
  const D0 = of(['2027-03-02', '2027-02-26', '2026-12-29']);
  const { category } = await open(D0);
  const clock = (n: number, minute: number) => vi.setSystemTime(new Date(`${shiftDay(D0, n)}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+04:00`));
  const fils = () => (1 + below(40)) * 1_000;
  const count = async (n: number, minute: number) => {
    clock(n, minute);
    if (below(5) && (await cashState()).movements.length) await closeCashDay(inBox, 'Test');
  };
  let inBox = 100_000;
  let forgot: [day: string, fils: number][] = [];
  const write = async () => {
    for (const [date, amountFils] of forgot) await addExpense({ date, categoryId: category, amountFils, vatFils: 0, method: 'cash' });
    forgot = [];
  };
  for (let n = 1; n <= 10; n++) {
    // The morning: cash now and then before the box is counted; what was forgotten yesterday is written before the count or after it.
    clock(n, 8 * 60 + below(30));
    if (below(2)) await write();
    for (let i = below(2); i > 0; i--) {
      const f = fils();
      await addIncome({ category: 'sales', amountFils: f, method: 'cash' });
      inBox += f;
    }
    if (!evening) await count(n, 9 * 60 + below(60));
    clock(n, 13 * 60 + below(60));
    await write();
    if (below(4)) {
      const f = fils();
      await addIncome({ category: 'sales', amountFils: f, method: 'cash' });
      inBox += f;
    }
    if (below(2)) {
      const f = fils();
      forgot.push([shiftDay(D0, n), f]);
      inBox -= f;
    }
    if (evening) await count(n, 14 * 60 + below(8 * 60));
  }
  clock(11, 11 * 60);
  await write();
  await holds();
  expect((await cashState()).expected).toBe(inBox);
  const made = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  expect(made.length).toBeGreaterThan(3);
  expect(made.map((c) => c.diffFils)).toEqual(made.map(() => 0));
}

describe('a box counted right, something forgotten till the next day: no count is short or over', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('every morning, seed %i', (seed) => honest(seed, false), 20_000);
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('every evening, seed %i', (seed) => honest(seed, true), 20_000);
});
