import { db } from '../db/db';
import { nonCashTotals } from '../domain/cash';
import { noteMove, type ClosingShift } from '../domain/closingMoves';
import { dubaiDate, nowIso } from '../domain/dates';
import type { CashClosing, CashMovement, Expense, Payment } from '../domain/types';

/*
 * Which day closing counted an operation (v0.23.1) — the cash counted then already held, or missed, its money:
 * - typed on its own day: the first closing made after it was typed (two counts of one day keep their order);
 * - typed on a later day, or moved to an earlier one: that day's own count — the last closing made on that day, else
 *   the first one made after it. Its time of day is not known, and is not guessed from the clock it was typed at;
 * - dated today but typed on another day (moved to today): not counted yet — as one typed now.
 * None — the cash box is still open for it.
 *
 * A cash movement keeps the closing it belongs to (`closingId`): an operation typed for a day already counted goes
 * into that day's closing (in the open cash box it would be counted twice — the count had it already); so does one
 * moved there or become cash again. A closing's figures always follow what it holds: its movements, and the job
 * payments by card or transfer it counted. The count stays; its difference moves.
 */

const byTime = (a: CashClosing, b: CashClosing) => a.closedAt.localeCompare(b.closedAt);

/** The closing (id) that counted an operation of `day` typed at `typedAt`; `sorted` by the time they were made. */
export function countedBy(day: string, typedAt: string, sorted: CashClosing[], now = nowIso()): string | undefined {
  // (a count made this morning of yesterday's box — v1.153 — does not take today's card payment typed before it)
  if (dubaiDate(typedAt) === day) return sorted.find((c) => c.closedAt > typedAt && c.date >= day)?.id;
  if (day >= dubaiDate(now)) return sorted.find((c) => c.closedAt > now)?.id;
  let last: CashClosing | undefined;
  for (const c of sorted) {
    const d = c.date;
    if (d === day) last = c;
    else if (d > day) return (last ?? c).id;
  }
  return last?.id;
}

/** The closing that counted an operation of `day` typed at `typedAt` (undefined — not counted yet). */
export async function closingFor(day: string, typedAt: string): Promise<string | undefined> {
  return countedBy(day, typedAt, (await db.cashClosings.toArray()).sort(byTime));
}

/** A job payment's day and when it was typed (one from before v0.23.1 — at the moment it was received). */
export const paymentDay = (p: Pick<Payment, 'receivedAt' | 'typedAt'>) => ({ day: dubaiDate(p.receivedAt), typedAt: p.typedAt ?? p.receivedAt });

/** The closing that counted a job's payment (its card total, or its cash movement). */
export async function closingOfPayment(p: Pick<Payment, 'receivedAt' | 'typedAt'>): Promise<string | undefined> {
  const d = paymentDay(p);
  return closingFor(d.day, d.typedAt);
}

/**
 * A closing's figures from what it holds now — its movements; the job payments by card and transfer it counted — the
 * counted cash stays, the difference moves — by `cause`, kept with it (v1.140). Returns how it moved. (Call inside a
 * transaction over cashClosings, cashMovements and payments.)
 */
export async function recountClosing(id: string, cause?: ClosingCause): Promise<ClosingShift | undefined> {
  const sorted = (await db.cashClosings.toArray()).sort(byTime);
  const c = sorted.find((x) => x.id === id);
  if (!c) return undefined;
  let cashInFils = 0;
  let cashOutFils = 0;
  for (const m of await db.cashMovements.where('closingId').equals(id).toArray()) {
    if (m.direction === 'in') cashInFils += m.amountFils;
    else cashOutFils += m.amountFils;
  }
  const now = nowIso();
  const counted = (await db.payments.filter((p) => p.method !== 'cash').toArray()).filter((p) => {
    const d = paymentDay(p);
    return countedBy(d.day, d.typedAt, sorted, now) === id;
  });
  const nonCash = nonCashTotals(counted);
  const expectedFils = c.openingFils + cashInFils - cashOutFils;
  const next = { cashInFils, cashOutFils, expectedFils, diffFils: c.actualFils - expectedFils, cardTotalFils: nonCash.card, transferTotalFils: nonCash.transfer };
  if ((Object.keys(next) as (keyof typeof next)[]).every((k) => c[k] === next[k])) return undefined;
  const by = next.diffFils - c.diffFils;
  await db.cashClosings.update(id, { ...next, ...(by && cause ? { moved: noteMove(c.moved, { ...cause, at: now, byFils: by }) } : {}) });
  return by ? { id, date: c.date, was: c.diffFils, now: next.diffFils } : undefined;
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
  await db.transaction('rw', db.cashMovements, db.cashClosings, db.payments, db.orders, async () => {
    const cid = await closingFor(day, typedAt);
    if (!cid) return;
    if (movementId) await db.cashMovements.update(movementId, { closingId: cid });
    await recountClosing(cid, movementId ? await causeOf(await db.cashMovements.get(movementId)) : undefined);
  });
}
