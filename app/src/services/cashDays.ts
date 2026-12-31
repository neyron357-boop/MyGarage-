import { db } from '../db/db';
import { countDay, countedBy, nonCashTotals } from '../domain/cash';
import { noteMove, type ClosingShift } from '../domain/closingMoves';
import { dubaiDate, nowIso } from '../domain/dates';
import type { CashClosing, CashMovement, Expense, Payment } from '../domain/types';

/*
 * Which day closing counted an operation (v0.23.1) — the cash counted then already held, or missed, its money: `countedBy` (domain/cash.ts).
 * None — the cash box is still open for it.
 *
 * A cash movement keeps the closing it belongs to (`closingId`): an operation typed for a day already counted goes
 * into that day's closing (in the open cash box it would be counted twice — the count had it already); so does one
 * moved there or become cash again. A closing's figures always follow what it holds: its movements, and the job
 * payments by card or transfer it counted. The count stays; its difference moves — and the day it is written on, when what
 * it holds turns out to be of a later one (v1.154.1, `countDay`).
 */

const byTime = (a: CashClosing, b: CashClosing) => a.closedAt.localeCompare(b.closedAt);

/** The closing that counted the cash of an operation of `day` typed at `typedAt` (undefined — not counted yet); `card` — whose card total it is in. */
export async function closingFor(day: string, typedAt: string, money: 'cash' | 'card' = 'cash'): Promise<string | undefined> {
  return countedBy(day, typedAt, (await db.cashClosings.toArray()).sort(byTime), nowIso(), money);
}

/** The income, expense or payment of a credit each cash movement came with, by its id: its own day, and when it was typed. */
export async function entriesOf(list: readonly CashMovement[]): Promise<Map<string, { date: string; createdAt: string }>> {
  const ids = (k: 'incomeId' | 'expenseId' | 'creditPaymentId') => list.map((m) => m[k]).filter((id): id is string => !!id);
  const [incomes, expenses, credits] = await Promise.all([db.incomes.bulkGet(ids('incomeId')), db.expenses.bulkGet(ids('expenseId')), db.creditPayments.bulkGet(ids('creditPaymentId'))]);
  const out = new Map<string, { date: string; createdAt: string }>();
  for (const e of [...incomes, ...expenses]) if (e) out.set(e.id, e);
  for (const c of credits) if (c) out.set(c.id, { date: c.date, createdAt: c.paidAt });
  return out;
}

/** …the one of this movement (a job's payment, or cash moved by itself, has none: its day is the movement's). */
export const entryOf = (m: CashMovement, entries: ReadonlyMap<string, { date: string; createdAt: string }>) => entries.get(m.incomeId ?? m.expenseId ?? m.creditPaymentId ?? '');

/** A job payment's day and when it was typed (one from before v0.23.1 — at the moment it was received). */
export const paymentDay = (p: Pick<Payment, 'receivedAt' | 'typedAt'>) => ({ day: dubaiDate(p.receivedAt), typedAt: p.typedAt ?? p.receivedAt });

/** The closing whose card total a job's payment is in (its cash goes by its movement). */
export async function closingOfPayment(p: Pick<Payment, 'receivedAt' | 'typedAt'>): Promise<string | undefined> {
  const d = paymentDay(p);
  return closingFor(d.day, d.typedAt, 'card');
}

/** What a closing's figures are made of. */
export const countTables = () => [db.cashClosings, db.cashMovements, db.payments, db.incomes, db.expenses, db.creditPayments];

/**
 * A closing's figures from what it holds now — its movements; the job payments by card and transfer it counted — the
 * counted cash stays, the difference moves — by `cause`, kept with it (v1.140). Returns how it moved. (Call inside a
 * transaction over `countTables`.)
 */
export async function recountClosing(id: string, cause?: ClosingCause): Promise<ClosingShift | undefined> {
  const sorted = (await db.cashClosings.toArray()).sort(byTime);
  const c = sorted.find((x) => x.id === id);
  if (!c) return undefined;
  const held = await db.cashMovements.where('closingId').equals(id).toArray();
  const entries = await entriesOf(held);
  const asked = c.dayWas ?? c.date;
  const date = countDay(c, held.map((m) => entryOf(m, entries)?.date ?? dubaiDate(m.at)));
  const counts = sorted.map((x) => (x === c ? { ...c, date } : x));
  let cashInFils = 0;
  let cashOutFils = 0;
  for (const m of held) {
    if (m.direction === 'in') cashInFils += m.amountFils;
    else cashOutFils += m.amountFils;
  }
  const now = nowIso();
  const counted = (await db.payments.filter((p) => p.method !== 'cash').toArray()).filter((p) => {
    const d = paymentDay(p);
    return countedBy(d.day, d.typedAt, counts, now, 'card') === id;
  });
  const nonCash = nonCashTotals(counted);
  const expectedFils = c.openingFils + cashInFils - cashOutFils;
  const next = { cashInFils, cashOutFils, expectedFils, diffFils: c.actualFils - expectedFils, cardTotalFils: nonCash.card, transferTotalFils: nonCash.transfer, date, dayWas: date === asked ? undefined : asked };
  if ((Object.keys(next) as (keyof typeof next)[]).every((k) => c[k] === next[k])) return undefined;
  const by = next.diffFils - c.diffFils;
  await db.cashClosings.update(id, { ...next, ...(by && cause ? { moved: noteMove(c.moved, { ...cause, at: now, byFils: by }) } : {}) });
  // (written on another day now: the card payments of the days between are in its total, not in another's)
  if (date !== c.date) for (const x of sorted) if (x !== c) await recountClosing(x.id);
  return by ? { id, date, was: c.diffFils, now: next.diffFils } : undefined;
}

/** An operation just typed into a day counted already: how that day's difference moved (v1.140) — read from what is kept with the count. */
export async function shiftsOf(...keys: string[]): Promise<ClosingShift[]> {
  return (await db.cashClosings.toArray()).flatMap((c) => {
    const by = (c.moved ?? []).reduce((s, m) => s + (keys.includes(m.key) ? m.byFils : 0), 0);
    return by ? [{ id: c.id, date: c.date, was: c.diffFils - by, now: c.diffFils }] : [];
  });
}

/** The keys of an expense just typed — each part's, when it was paid in parts. */
export async function expenseKeys(e: Pick<Expense, 'id' | 'splitId'>): Promise<string[]> {
  const all = e.splitId ? (await db.expenses.filter((x) => x.splitId === e.splitId).toArray()).map((x) => x.id) : [];
  return [...new Set([e.id, ...all])].map((id) => `expense:${id}`);
}

/** The operation that moved a counted day: its key (`expense:<id>`) and whose it is. */
export type ClosingCause = { key: string; what?: string };

/** …read from the cash movement it made. */
async function causeOf(m: CashMovement | undefined): Promise<ClosingCause | undefined> {
  if (!m) return undefined;
  const key = m.expenseId ? `expense:${m.expenseId}` : m.incomeId ? `income:${m.incomeId}` : m.paymentId ? `payment:${m.paymentId}` : m.creditPaymentId ? `credit:${m.creditPaymentId}` : `movement:${m.id}`;
  const job = m.orderId && !m.note ? await db.orders.get(m.orderId) : undefined;
  return { key, what: m.note || (job ? `№${job.number}` : undefined) };
}

/**
 * An operation typed for an earlier day (a job paid, money in or out, a credit paid): its cash movement goes into the
 * closing that counted that day, and that closing's figures follow (a card payment — its card total). Nothing when the
 * day is not counted yet.
 */
export async function placeInDay(day: string, typedAt: string, movementId?: string): Promise<void> {
  await db.transaction('rw', [...countTables(), db.orders], async () => {
    const cid = await closingFor(day, typedAt, movementId ? 'cash' : 'card');
    if (!cid) return;
    if (movementId) await db.cashMovements.update(movementId, { closingId: cid });
    await recountClosing(cid, movementId ? await causeOf(await db.cashMovements.get(movementId)) : undefined);
  });
}
