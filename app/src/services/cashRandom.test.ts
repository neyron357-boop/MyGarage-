import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { countedBy } from '../domain/cash';
import { forgetLastNow, nowIso, shiftDay } from '../domain/dates';
import type { CashClosing } from '../domain/types';
import { paymentDay, placeOfNew } from './cashDays';
import { removeEntry, restoreEntry, splitExpense, undoSplitExpense, updateEntry, type EntryPatch, type EntryRef } from './entries';
import { payCredit } from './debts';
import { addItem } from './estimate';
import { approveAll } from './flow';
import { addIncome, loadLedger, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, cashBoxFor, cashState, closeCashDay, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.154.1 — whatever is done to the money, in whatever order (random days of a garage, the same each run): the cash is what was counted last
 * and the cash after it; every operation is counted once; «Отменить» — of a new one, a count, a change — puts everything back to the field.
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

/** An expense written, a job paid: what its sheet says before the button — what stays in the box, «день закрыт» — is what comes of it. */
async function told(money: { date: string; amountFils: number; method: 'cash' | 'card' }, source: 'expense' | 'payment', write: () => Promise<{ id: string }>): Promise<EntryRef> {
  const cash = money.method === 'cash' ? money.amountFils : 0;
  const [was, box, place] = [(await cashState()).expected, await cashBoxFor(money.date, cash), await placeOfNew(money.date, source === 'expense' ? -cash : cash)];
  const { id } = await write();
  const now = (await cashState()).expected;
  expect(now).toBe(was + place.boxFils);
  if (cash && source === 'expense') expect(now).toBe(box === undefined ? was : box - cash);
  if (cash) expect((await db.cashMovements.filter((m) => (m.expenseId ?? m.paymentId) === id).first())!.closingId).toBe(place.closingId);
  return { source, id };
}

/**
 * `steps` things done at the garage, one after another, each checked; every one — a new operation, a count, a change — is taken back at once and
 * all stands as it stood, half of them done again; some changes taken back later, with money written and the box counted since.
 */
async function live(seed: number, steps: number) {
  const { below, of } = dice(seed);
  const D0 = of(['2027-03-02', '2027-02-26', '2026-12-29']);
  const { job, category, owed } = await open(D0);
  let n = 0;
  let minute = 8 * 60;
  const today = () => shiftDay(D0, n);
  const day = () => shiftDay(D0, Math.max(0, n - of([0, 0, 1, 1, 2, 3])));
  const fils = () => (1 + below(6)) * 1_000;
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
  /** A new operation or count, «Отменить» at once — no trace of it — and written all the same, or not. */
  const added = async (write: () => Promise<EntryRef>) => {
    const was = await stands();
    const ref = await write();
    await holds();
    const gone = await removeEntry(ref);
    expect(await stands()).toEqual(was);
    if (!below(4)) return ref.source === 'closing' ? void (await write()) : undefined;
    // (taken back itself taken back — there again, as it was; or written anew)
    if (ref.source === 'closing' || below(2)) await restoreEntry(gone);
    else Object.assign(ref, await write());
    if (ref.source !== 'closing') done.push(ref);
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
    const money = { date: day(), amountFils: fils(), method: way() };
    if (act === 0) await added(() => told(money, 'expense', () => addExpense({ ...money, categoryId: category, vatFils: 0 })));
    else if (act === 1) await added(async () => ({ source: 'income', id: (await addIncome({ ...money, category: 'sales' })).id }));
    else if (act === 2) await added(() => told(money, 'payment', () => addPayment(job, { ...money, kind: 'payment' })));
    else if (act === 3) await added(async () => ({ source: 'movement', id: await addCashMovement({ direction: money.amountFils % 2_000 ? 'in' : 'out', amountFils: money.amountFils, reason: 'other', note: 'Test' }) }));
    else if (act === 13) await added(async () => ({ source: 'credit', id: (await payCredit(owed, money)).id }));
    else if (act <= 6) {
      const st = await cashState();
      const sum = st.expected + of([0, 0, -10_000, -4_000, -2_000, 3_000]);
      if (st.movements.length) await added(async () => ({ source: 'closing', id: (await closeCashDay(sum, 'Test')).id }));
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

// (3068 — a count taken back later, its cash put into an earlier one by that, and back again)
describe('any order of things done to the money', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 3068])('seed %i', (seed) => live(seed, 40), 20_000);
});

/**
 * Nine days of a box counted right each time: at noon (a short day's only count, or the day goes on after it), in the evening, both, in the
 * morning and again at noon (`twice`), or not at all. Money in and out is written in time, forgotten, or written with a wrong day, sum or way —
 * and put right days later. Once all is written and right, no count is short or over, and the box is what is in it. `slips` — a coin or a note
 * too many or too few in the count now and then (up to 4.00, the sums are of 20.00 and more): each count is out by its own slip and the one it
 * started from, by nothing else.
 * On the way: what the card says before its button is what is written down — or the count comes out right; what an expense's sheet says stays
 * in the box is what stays.
 */
async function honest(seed: number, days: 'short' | 'long' | 'evenings' | 'twice' | 'any', slips = false) {
  const { below, of } = dice(seed * 31);
  const D0 = of(['2027-03-02', '2027-02-26', '2026-12-29']);
  const { category } = await open(D0);
  const clock = (n: number, minute: number) => vi.setSystemTime(new Date(`${shiftDay(D0, n)}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+04:00`));
  let inBox = 100_000;
  let later: [n: number, what: () => Promise<unknown>][] = [];
  const fils = () => (slips ? (1 + below(50)) * 2_000 : (1 + below(900)) * 25);
  /** What each count was out by. */
  const slipped: number[] = [];
  const happens = async (n: number) => {
    const out = !!below(3);
    const right = { date: shiftDay(D0, n), amountFils: fils(), method: 'cash' as const };
    inBox += out ? -right.amountFils : right.amountFils;
    const write = async (x: { date: string; amountFils: number; method: 'cash' | 'card' }): Promise<EntryRef> =>
      out ? told(x, 'expense', () => addExpense({ ...x, categoryId: category, vatFils: 0 })) : { source: 'income', id: (await addIncome({ ...x, category: 'sales' })).id };
    const mistake = of<EntryPatch | undefined>([undefined, undefined, undefined, { date: shiftDay(right.date, -1) }, { amountFils: fils() }, { method: 'card' }]);
    const back = n + 1 + below(2);
    const put = async (at: number) => {
      const before = await stands();
      await removeEntry(await write({ ...right, ...mistake } as typeof right));
      expect(await stands()).toEqual(before);
      const ref = await write({ ...right, ...mistake } as typeof right);
      if (!mistake) return;
      const patch: EntryPatch = Object.fromEntries(Object.keys(mistake).map((k) => [k, right[k as keyof typeof right]]));
      later.push([
        at,
        async () => {
          const was = await stands();
          for (const change of [() => updateEntry(ref, patch), () => removeEntry(ref)]) await restoreEntry(await change());
          expect(await stands()).toEqual(was);
          await updateEntry(ref, patch);
        },
      ]);
    };
    if (below(2)) await put(back);
    else later.push([back, () => put(back + 1 + below(2))]);
  };
  const count = async () => {
    if (!below(5) || !(await cashState()).movements.length) return;
    slipped.push(slips ? of([0, 0, 25, -100, 250, -400, 400]) : 0);
    const before = await stands();
    const shown = inBox + slipped.at(-1)! - (await cashState()).expected;
    const made = await closeCashDay(inBox + slipped.at(-1)!, 'Test');
    expect([shown, 0]).toContain(made.diffFils);
    await removeEntry({ source: 'closing', id: made.id });
    expect(await stands()).toEqual(before);
    await closeCashDay(inBox + slipped.at(-1)!, 'Test');
  };
  for (let n = 1; n <= 13; n++) {
    const work = n <= 9;
    const before = days !== 'long' && (days !== 'any' || !!below(2));
    const after = days !== 'short' && (days !== 'any' || !!below(2));
    const twice = days === 'twice' || (days === 'any' && !below(3));
    const due = later.filter(([at]) => at <= n);
    later = later.filter(([at]) => at > n);
    const putRight = async () => {
      for (const [, what] of due.splice(0)) await what();
    };
    clock(n, 8 * 60 + below(60));
    if (below(2)) await putRight();
    if (work && before) for (let i = below(4); i > 0; i--) await happens(n);
    if (work && twice) {
      clock(n, 9 * 60 + below(60));
      await count();
      for (let i = below(3); i > 0; i--) await happens(n);
    }
    clock(n, (twice ? 10 : 9) * 60 + below((twice ? 4 : 5) * 60));
    if (work && days !== 'evenings' && (days !== 'any' || below(2))) await count();
    clock(n, 14 * 60 + below(3 * 60));
    if (work && after) for (let i = below(4); i > 0; i--) await happens(n);
    clock(n, 18 * 60 + below(3 * 60));
    if (work && (days === 'evenings' || (days === 'any' && below(2)))) await count();
    clock(n, 22 * 60);
    await putRight();
  }
  await holds();
  expect(later).toEqual([]);
  const made = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  expect(made.length).toBeGreaterThan(0);
  expect([made.map((c) => c.diffFils), (await cashState()).expected]).toEqual([slipped.map((by, i) => by - (slipped[i - 1] ?? 0)), inBox + slipped.at(-1)!]);
}

// (35, 49, 55, 1072 — days counted early one after another that only together say what each had)
describe('a box counted right, something forgotten or written wrong till later: no count is short or over', () => {
  for (const days of ['short', 'long', 'evenings', 'twice', 'any'] as const)
    for (const slips of [false, true]) it.each(slips ? [1, 2, 3, 35, 49, 55, 1072] : [1, 2, 3, 4, 5])(`${days} days${slips ? ', a small slip in a count' : ''}, seed %i`, (seed) => honest(seed, days, slips), 20_000);
});
