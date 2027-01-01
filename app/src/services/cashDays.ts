import { db } from '../db/db';
import { isMuted, isQuiet } from '../db/syncHooks';
import { betterSplit, cashTotals, countDay, countedBy, mayHold, nonCashTotals, splitByNew } from '../domain/cash';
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

const closingsByTime = async () => (await db.cashClosings.toArray()).sort(byTime);

/** The closing that counted the cash of an operation of `day` typed at `typedAt` (undefined — not counted yet); `card` — whose card total it is in. */
export async function closingFor(day: string, typedAt: string, money: 'cash' | 'card' = 'cash'): Promise<string | undefined> {
  return countedBy(day, typedAt, await closingsByTime(), nowIso(), money);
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

/** Cash movements by the day of their operation and when it was typed — what decides which closing counted them (`closingFor`). */
export async function cashStood(list: readonly CashMovement[]) {
  const entries = await entriesOf(list);
  const payments = new Map((await db.payments.bulkGet(list.map((m) => m.paymentId).filter((id): id is string => !!id))).filter((p): p is Payment => !!p).map((p) => [p.id, p]));
  return list.map((m) => {
    const e = entryOf(m, entries);
    const p = m.paymentId ? payments.get(m.paymentId) : undefined;
    const { day, typedAt } = p ? paymentDay(p) : { day: e?.date ?? dubaiDate(m.at), typedAt: e?.createdAt ?? m.writtenAt ?? m.at };
    return { m, day, typedAt, key: `${day} ${typedAt}` };
  });
}

export const putInto = (m: Pick<CashMovement, 'id'>, closingId: string | undefined) => db.cashMovements.update(m.id, { closingId });

const signed = (m: CashMovement) => (m.direction === 'in' ? m.amountFils : -m.amountFils);

/** So many counted days, one after another, are split together. */
const IN_A_ROW = 3;

/** Cash about to be written: of this day, `fils` (in +, out −). */
interface NewCash {
  day: string;
  fils: number;
}

/**
 * Where the forgotten cash of the days counted early stands best (v1.154.1, `mayHold`, `betterSplit`) — of `day`, and of the days of the counts
 * changed; the next count early on its own day too — with that day's, and so on: each says what the others had. Nothing is written here: the
 * movements that change places and where each goes — and `one`, about to be written, under `undefined`: a sheet says before its button what
 * comes of it by the very same road. Each time the counts come out nearer to the box, so it ends. (Moved to a day after the one it was typed
 * on — not a forgotten one: it stands where that day put it.)
 */
async function settled(changed: Iterable<string>, day?: string, one?: NewCash): Promise<Map<CashMovement | undefined, string | undefined>> {
  const counts = await closingsByTime();
  const made = [...new Set(counts.map((c) => dubaiDate(c.closedAt)))];
  // What each count holds — and, under `undefined`, the open cash box.
  type Cash = { m: CashMovement | undefined; fils: number; day: string; typedAt: string };
  const held = new Map<string | undefined, Cash[]>();
  const putAt = one && countedBy(one.day, nowIso(), counts, nowIso());
  const heldBy = async (id: string | undefined) => {
    if (!held.has(id)) {
      const list = await (id ? db.cashMovements.where('closingId').equals(id) : db.cashMovements.filter((m) => !m.closingId)).toArray();
      const cash: Cash[] = (await cashStood(list)).map(({ m, day, typedAt }) => ({ m, fils: signed(m), day, typedAt }));
      if (one && id === putAt) cash.push({ m: undefined, ...one, typedAt: nowIso() });
      held.set(id, cash);
    }
    return held.get(id)!;
  };
  const days = new Set<string>();
  // (each with the days before it: their forgotten cash is split with this one's)
  const upTo = (d: string) => made.filter((x) => x <= d).slice(-IN_A_ROW).forEach((x) => days.add(x));
  const around = (id: string | undefined) => counts.filter((c) => c.id === id).forEach((c) => upTo(dubaiDate(c.closedAt)));
  if (day) upTo(day);
  for (const id of changed) around(id);
  const out = new Map<CashMovement | undefined, string | undefined>();
  for (const from of days) {
    // (out of the set: one it touches later is asked again)
    days.delete(from);
    const chain: { day: string; may: (CashClosing | undefined)[] }[] = [];
    for (let d = from; d < dubaiDate() && chain.length < IN_A_ROW; ) {
      const may = mayHold(d, counts);
      chain.push({ day: d, may });
      const next = may.at(-1);
      if (!next || dubaiDate(next.closedAt) === d) break;
      d = dubaiDate(next.closedAt);
    }
    const row = [...new Set(chain.flatMap((x) => x.may))];
    const outs: number[] = [];
    for (const c of row) if (c) outs.push(c.actualFils - c.openingFils - (await heldBy(c.id)).reduce((s, x) => s + x.fils, 0));
    const late: { x: Cash; at: number; fils: number; from: number; to: number }[] = [];
    for (const { day: d, may } of chain)
      for (const c of may) for (const x of await heldBy(c?.id)) if (x.day === d && dubaiDate(x.typedAt) > d) late.push({ x, at: row.indexOf(c), fils: x.fils, from: row.indexOf(may[0]), to: row.indexOf(may.at(-1)) });
    late.sort((a, b) => b.x.typedAt.localeCompare(a.x.typedAt) || (b.x.m?.id ?? '').localeCompare(a.x.m?.id ?? ''));
    for (const [i, k] of betterSplit(outs, late)) {
      const [{ x, at }, to] = [late[i], row[k]?.id];
      const was = row[at]?.id;
      held.set(was, held.get(was)!.filter((y) => y !== x));
      held.get(to)!.push(x);
      out.set(x.m, to);
      around(was);
      around(to);
    }
  }
  for (const [m, to] of out) if (m ? m.closingId === to : putAt === to) out.delete(m);
  return out;
}

type Move = (m: CashMovement, closingId: string | undefined) => Promise<unknown>;

/** …after cash changed: written down; each count it touched is added to `closings`. */
export async function settleEarly(closings: Set<string>, day: string | undefined, move: Move, when: (by: ReadonlyMap<string, number>) => Promise<boolean> = async () => true): Promise<void> {
  const moves = await settled(closings, day);
  // What each count would be out by more (+) or less (−).
  const by = new Map<string, number>();
  for (const [m, to] of moves) {
    if (m!.closingId) by.set(m!.closingId, (by.get(m!.closingId) ?? 0) + signed(m!));
    if (to) by.set(to, (by.get(to) ?? 0) - signed(m!));
  }
  if (!moves.size || !(await when(by))) return;
  for (const id of by.keys()) closings.add(id);
  for (const [m, to] of moves) await move(m!, to);
}

/** One about to be written now: the count it goes into (none — the open cash box), and by how much that box changes, others' cash it moves too. */
export async function placeOfNew(day: string, fils: number): Promise<{ closingId?: string; boxFils: number }> {
  const byHour = await closingFor(day, nowIso());
  const moves = fils && day < dubaiDate() ? await settled(byHour ? [byHour] : [], day, { day, fils }) : new Map<CashMovement | undefined, string | undefined>();
  const closingId = moves.has(undefined) ? moves.get(undefined) : byHour;
  let boxFils = closingId ? 0 : fils;
  for (const [m, to] of moves) if (m) boxFils += (to ? 0 : signed(m)) - (m.closingId ? 0 : signed(m));
  return { closingId, boxFils };
}

/**
 * A count just made — `shown` short or over (`splitByNew`) — or one taken back, which changes the next count of a day (`next` — the count either
 * is about): the forgotten cash is asked anew (`settleEarly`), and what changes places is told by the other counts as that operation's own
 * («Правка …»), not as one just written.
 */
export async function settleByCount(closings: Set<string>, day: string | undefined, move: Move, next?: string, shown?: number): Promise<void> {
  await settleEarly(
    closings,
    day,
    async (m, closingId) => {
      await move(m, closingId);
      await recountClosings([m.closingId, closingId].filter((id): id is string => !!id && id !== next), await causeOf(m));
    },
    async (by) => {
      if (shown === undefined) return true;
      const others = (await closingsByTime()).filter((c) => c.id !== next && by.has(c.id));
      return splitByNew({ out: shown, by: by.get(next!) ?? 0 }, others.map((c) => ({ out: c.diffFils, by: by.get(c.id)! })));
    },
  );
}

/** What writing an operation of an earlier day, or a count, changed besides it: the cash of others, the counts' figures as they were. */
interface Beside {
  moved: { id: string; was?: string; now?: string }[];
  counts: CashClosing[];
  /** The counts and the open cash box as it left them. */
  left: string;
}
/** …of the last written here, by its key (`expense:<id>`, `closing:<id>`). In memory: «Отменить» of a new record lives no longer. */
const written = new Map<string, Beside>();
const KEPT_WRITTEN = 30;

const plain = (x: object) => Object.entries(x).filter(([k, v]) => k !== '_t' && v !== undefined).sort(([a], [b]) => a.localeCompare(b));
const countsNow = async () => JSON.stringify([(await closingsByTime()).map(plain), (await db.cashMovements.filter((m) => !m.closingId).toArray()).map((m) => [m.id, signed(m)])]);

/**
 * Writes an operation into the counts (or a count), keeping what it changed besides it — for `besideOf`. (A sheet's rows, a copy brought back:
 * no «Отменить» of each.) Call inside a transaction.
 */
export async function keepBeside(key: string, write: () => Promise<unknown>): Promise<void> {
  if (isQuiet() || isMuted()) return void (await write());
  const held = async () => new Map((await db.cashMovements.toArray()).map((m) => [m.id, m.closingId]));
  const [counts, was] = [await closingsByTime(), await held()];
  await write();
  const now = await held();
  written.delete(key);
  written.set(key, { moved: [...was].filter(([id, c]) => c !== now.get(id)).map(([id, c]) => ({ id, was: c, now: now.get(id) })), counts, left: await countsNow() });
  for (const old of written.keys()) if (written.size > KEPT_WRITTEN) written.delete(old);
}

/** …while all still stands as it left it: taken off now, it leaves no trace (`putBeside`). Undefined — something changed since, decided anew. */
export async function besideOf(key: string): Promise<Beside | undefined> {
  const b = written.get(key);
  return b && b.left === (await countsNow()) ? b : undefined;
}

/** The record itself is gone: the cash of others where it was, the counts' figures to the field. Returns how the counts moved. */
export async function putBeside(b: Beside, move: Move): Promise<ClosingShift[]> {
  for (const { id, was } of b.moved) {
    const m = await db.cashMovements.get(id);
    if (m && m.closingId !== was) await move(m, was);
  }
  const shifts: ClosingShift[] = [];
  for (const c of b.counts) {
    const now = (await db.cashClosings.get(c.id))!;
    if (JSON.stringify(plain(now)) === JSON.stringify(plain(c))) continue;
    await db.cashClosings.put(c);
    if (now.diffFils !== c.diffFils) shifts.push({ id: c.id, date: c.date, was: now.diffFils, now: c.diffFils });
  }
  return shifts;
}

/** What a closing's figures are made of. */
export const countTables = () => [db.cashClosings, db.cashMovements, db.payments, db.incomes, db.expenses, db.creditPayments];

/**
 * The figures of these closings from what they hold now — their movements; the job payments by card and transfer they counted — the
 * counted cash stays, the difference moves — by `cause`, kept with it (v1.140). Returns how each moved. The card totals are told of every
 * closing from the first of these on: a payment is in one of them, and one gone, or written on another day now, passes it to a later one.
 * (Call inside a transaction over `countTables`.)
 */
export async function recountClosings(ids: Iterable<string>, cause?: ClosingCause): Promise<ClosingShift[]> {
  const asked = new Set(ids);
  const sorted = await closingsByTime();
  const first = sorted.findIndex((c) => asked.has(c.id));
  if (first < 0) return [];
  const now = nowIso();
  const counts = sorted.map((c) => ({ ...c }));
  for (const c of counts.filter((x) => asked.has(x.id))) {
    const held = await db.cashMovements.where('closingId').equals(c.id).toArray();
    const entries = await entriesOf(held);
    const { inFils: cashInFils, outFils: cashOutFils } = cashTotals(held);
    const expectedFils = c.openingFils + cashInFils - cashOutFils;
    const closedAs = c.dayWas ?? c.date;
    const date = countDay(c, held.map((m) => entryOf(m, entries)?.date ?? dubaiDate(m.at)));
    Object.assign(c, { cashInFils, cashOutFils, expectedFils, diffFils: c.actualFils - expectedFils, date, dayWas: date === closedAs ? undefined : closedAs });
  }
  const cards = new Map<string, Payment[]>(counts.slice(first).map((c) => [c.id, []]));
  for (const p of await db.payments.filter((x) => x.method !== 'cash').toArray()) {
    const d = paymentDay(p);
    cards.get(countedBy(d.day, d.typedAt, counts, now, 'card') ?? '')?.push(p);
  }
  const shifts: ClosingShift[] = [];
  for (const [i, c] of counts.entries()) {
    if (i < first) continue;
    const was = sorted[i];
    const nonCash = nonCashTotals(cards.get(c.id)!);
    Object.assign(c, { cardTotalFils: nonCash.card, transferTotalFils: nonCash.transfer });
    const by = c.diffFils - was.diffFils;
    if (by && cause) c.moved = noteMove(was.moved, { ...cause, at: now, byFils: by });
    if ((Object.keys(c) as (keyof CashClosing)[]).some((k) => c[k] !== was[k])) await db.cashClosings.put(c);
    if (by) shifts.push({ id: c.id, date: c.date, was: was.diffFils, now: c.diffFils });
  }
  return shifts;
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
 * day is not counted yet. `key` — the operation (`expense:<id>`).
 */
export async function placeInDay(key: string, day: string, typedAt: string, movementId?: string): Promise<void> {
  await db.transaction('rw', [...countTables(), db.orders], async () =>
    keepBeside(key, async () => {
      const cid = await closingFor(day, typedAt, movementId ? 'cash' : 'card');
      const closings = new Set(cid ? [cid] : []);
      if (movementId) {
        if (cid) await putInto({ id: movementId }, cid);
        await settleEarly(closings, day, putInto);
      }
      await recountClosings(closings, movementId ? await causeOf(await db.cashMovements.get(movementId)) : undefined);
    }),
  );
}
