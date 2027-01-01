import { db, uid } from '../db/db';
import { arrivalAfter } from '../domain/arrival';
import type { ClosingShift } from '../domain/closingMoves';
import { dubaiDate, nowIso, onDubaiDay } from '../domain/dates';
import { isCustomerDebt, orderDue } from '../domain/debts';
import { amountDue } from '../domain/invoice';
import { agreedGross } from '../domain/discount';
import { DEBTS_CODE } from '../domain/debtPay';
import { partsFit, shareVat, type ExpensePart } from '../domain/expenseParts';
import type { OwedPick } from '../domain/lenders';
import { opKey, writtenAtOf } from '../domain/finance';
import type { LedgerSource } from '../domain/ledger';
import { cleanPaperLines, expenseNoteLine } from '../domain/paperLines';
import type { CashClosing, CashMovement, CreditPayment, Expense, ExpenseMethod, Income, Media, PaperLine, PayMethod, Payment } from '../domain/types';
import { besideOf, cashStood, closingFor, closingOfPayment, putBeside, putInto, recountClosings, settleByCount, settleEarly, type ClosingCause } from './cashDays';
import { AppError } from './errors';
import { owedFields } from './lenders';
import { copyMedia } from './media';
import { settleIfPaid } from './money';
import { logEvent } from './orders';

/*
 * Every operation of the money book can be deleted, and its date, sum, way and note changed (v0.23 — the user's call:
 * «все операции, какими бы они ни были, можно удалять, менять дату и т. д.»). Before, money never changed: a mistake
 * was cancelled, and a cash one reversed in the cash box — the pairs that left («Расход −180», «Корректировка +180»)
 * are deleted here as one: a movement of an operation takes the operation with it, whole.
 *
 * A deletion takes the operation whole — its cash movements, its photos and what hangs on it: a debt payment's job
 * payments, an expense's payments of its credit and its salary payment; a contractor's line forgets it was paid.
 * "Undo" — of a deletion or of a change (v1.154.1) — puts all back as it stood: each record only where what it hangs on is still
 * there, a field only where it is still as it was left, the closings' figures among them; then everything that follows from them
 * is worked out again from what is there now (the day closings' figures, the jobs' debts).
 *
 * Jobs follow their payments: one that owes again has its signed debt open again; one paid in full now is settled as
 * after any payment; one closed without payment lets go of what is unpaid now. A day closing counted the cash: a
 * movement belongs to the closing made after its operation's moment (services/cashDays.ts); one that goes, changes or
 * moves leaves the count as it was and moves that day's difference — the book and the cash box always agree.
 * The screens never write these tables themselves: only through here (and the services that add money).
 */

const TABLE_OF: Record<LedgerSource, 'payments' | 'incomes' | 'expenses' | 'creditPayments' | 'cashMovements' | 'cashClosings'> = {
  payment: 'payments',
  income: 'incomes',
  expense: 'expenses',
  credit: 'creditPayments',
  movement: 'cashMovements',
  closing: 'cashClosings',
};

/** When an operation was written down in the app (v1.115, №136) — the clock of that moment, whatever was changed since. */
export async function writtenAtOfEntry(ref: { source: LedgerSource; id: string }): Promise<string | undefined> {
  const table = TABLE_OF[ref.source];
  const rec = await db.table(table).get(ref.id);
  if (!rec) return undefined;
  const raw = { payments: [], incomes: [], expenses: [], creditPayments: [], movements: [], closings: [] };
  const log = table === 'payments' || table === 'cashMovements' ? await db.moneyLog.where('rec').equals(`${table}:${ref.id}`).toArray() : [];
  return writtenAtOf({ ...raw, [table === 'cashMovements' ? 'movements' : table === 'cashClosings' ? 'closings' : table]: [rec] }, log).get(opKey(ref.source, ref.id));
}

export interface EntryRef {
  source: LedgerSource;
  id: string;
}

const KEPT = ['payments', 'incomes', 'expenses', 'creditPayments', 'cashMovements', 'cashClosings', 'salaryPayments', 'items', 'media', 'mediaBlobs'] as const;
type Kept = (typeof KEPT)[number];
type Rec = { id: string };
type Fields = Record<string, unknown>;

/** Fields a deletion changed on a record that stays: put back only where they are still as it left them. */
interface Change {
  table: Kept;
  id: string;
  before: Fields;
  after: Fields;
  /** Made by deleting this closing (its next closing's start). */
  of?: string;
}

/** A deletion, or a change of an operation, as all stood before it — for "Undo" (`restoreEntry`). */
export interface EntryBack {
  /** The records it took away, as they were. */
  gone: Partial<Record<Kept, Rec[]>>;
  /** What it changed on the records that stay — the closings' figures too, as they stood (v1.154.1). */
  changed: Change[];
  /** The records it made (the cash movement of one become cash). */
  added: [Kept, string][];
  /** When it was. */
  at: string;
  /** v1.154.1: a change, not a deletion — of what, and what to ask for when the operation was changed again since: decided anew then. */
  edit?: { ref: EntryRef; was: EntryPatch };
  /** When each closing was made: a movement whose closing went since goes where that closing's movements went. */
  closedAt: Record<string, string>;
  /** The closings there were right after it (a closing it deleted comes back only into that same row). */
  closingsLeft: string[];
  /** The closing each deleted closing came after (none — the first): it comes back only after that one. */
  after: Record<string, string | undefined>;
  /** A closing deleted: the cash left open by it, the cash of the closing after it (its own went there) and what it moved besides, each as it stood by its day (`cashStood`) — only what changed since is placed anew. */
  stood?: Record<string, string>;
  /** The closings whose figures it changed and the jobs whose payments went: worked out again after "Undo". */
  closings: string[];
  orders: string[];
  /** v1.140: what a counted day's difference moved by, and by how much. */
  cause?: ClosingCause;
  shifts?: ClosingShift[];
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What one change touches: what it took away and changed, the closings to count again, the jobs paid. */
class Touch {
  readonly gone = new Map<Kept, Map<string, Rec>>();
  readonly changed: Change[] = [];
  readonly added: [Kept, string][] = [];
  readonly closings = new Set<string>();
  readonly orders = new Set<string>();
  readonly after: Record<string, string | undefined> = {};

  /** `counts` — every closing as it stands before the change. */
  private constructor(private readonly counts: readonly CashClosing[]) {}

  static async start(): Promise<Touch> {
    return new Touch(await db.cashClosings.toArray());
  }

  async drop(t: Kept, rec: Rec) {
    let m = this.gone.get(t);
    if (!m) this.gone.set(t, (m = new Map()));
    if (m.has(rec.id)) return;
    m.set(rec.id, rec);
    await db.table(t).delete(rec.id);
  }

  /** (A record changed twice — cash put into one count and then into another — is one change: from what it was to what it is.) */
  async change(t: Kept, rec: Rec, patch: Fields, of?: string) {
    const was = rec as unknown as Fields;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, was[k]]));
    const had = this.changed.find((c) => c.table === t && c.id === rec.id && c.of === of);
    if (had) Object.assign(had, { before: { ...before, ...had.before }, after: { ...had.after, ...patch } });
    else this.changed.push({ table: t, id: rec.id, before, after: patch, of });
    await db.table(t).update(rec.id, patch);
  }

  readonly putInto = (m: CashMovement, closingId: string | undefined) => this.change('cashMovements', m, { closingId });

  async add(t: Kept, rec: Rec) {
    this.added.push([t, rec.id]);
    await db.table(t).add(rec);
  }

  /** Once the operation is changed: the forgotten cash of a day counted early follows its counts (`settleEarly`); `day` — the operation's. */
  async settle(day?: string) {
    await settleEarly(this.closings, day, this.putInto);
  }

  /** A closing whose figures follow (the one that holds a movement, or counted a job's card payment). */
  async dayOf(closingId: string | undefined) {
    if (closingId) this.closings.add(closingId);
  }

  async removed(): Promise<EntryBack> {
    const gone: EntryBack['gone'] = {};
    for (const [t, m] of this.gone) gone[t] = [...m.values()];
    const left = await db.cashClosings.toArray();
    // The closings' figures it moved: put back as they stood, not told again («what changed since» with its clock, the day it is written on).
    for (const c of left as unknown as (Fields & Rec)[]) {
      const was = this.counts.find((x) => x.id === c.id) as unknown as Fields | undefined;
      const moved = was ? [...new Set([...Object.keys(was), ...Object.keys(c)])].filter((k) => k !== '_t' && !same(was[k], c[k])) : [];
      if (moved.length) this.changed.push({ table: 'cashClosings', id: c.id, before: Object.fromEntries(moved.map((k) => [k, was![k]])), after: Object.fromEntries(moved.map((k) => [k, c[k]])) });
    }
    const closedAt = Object.fromEntries(left.map((c) => [c.id, c.closedAt]));
    for (const c of (gone.cashClosings ?? []) as CashClosing[]) closedAt[c.id] = c.closedAt;
    const next = new Set(this.changed.filter((c) => c.of).map((c) => c.id));
    // (and what the counts left put elsewhere since — an earlier one of its day had it: it comes back as it was, not by its hour)
    const moved = new Set(this.changed.filter((c) => c.table === 'cashMovements').map((c) => c.id));
    const stood = gone.cashClosings ? Object.fromEntries((await cashStood(await db.cashMovements.filter((m) => !m.closingId || next.has(m.closingId) || moved.has(m.id)).toArray())).map((s) => [s.m.id, s.key])) : undefined;
    return { ...(stood ? { stood } : {}), gone, changed: this.changed, added: this.added, at: nowIso(), closedAt, closingsLeft: left.map((c) => c.id), after: this.after, closings: [...this.closings], orders: [...this.orders] };
  }
}

type LinkKey = 'paymentId' | 'incomeId' | 'expenseId' | 'creditPaymentId';
/** The cash movements an operation made: its own and, if it was cancelled, its reversal. */
const movementsOf = (key: LinkKey, id: string) => db.cashMovements.filter((m) => m[key] === id).toArray();
const linked = (m: CashMovement) => !!(m.paymentId || m.incomeId || m.expenseId || m.creditPaymentId);

async function takeMediaOf(t: Touch, ownerId: string) {
  for (const m of await db.media.where('ownerId').equals(ownerId).toArray()) {
    // A signed paper never hangs on money; were one there, it stays, as the database keeps it.
    if (m.locked) continue;
    const blob = await db.mediaBlobs.get(m.id);
    await t.drop('media', m);
    if (blob) await t.drop('mediaBlobs', blob);
  }
}

async function takeMovements(t: Touch, list: CashMovement[]) {
  for (const m of list) {
    await t.dayOf(m.closingId);
    await t.drop('cashMovements', m);
    await takeMediaOf(t, m.id);
  }
}

async function takePayment(t: Touch, p: Payment) {
  t.orders.add(p.orderId);
  // A card payment was in the card total of the day that counted it.
  await t.dayOf(await closingOfPayment(p));
  await t.drop('payments', p);
  await takeMediaOf(t, p.id);
  await takeMovements(t, await movementsOf('paymentId', p.id));
}

async function takeIncome(t: Touch, i: Income) {
  await t.drop('incomes', i);
  await takeMediaOf(t, i.id);
  await takeMovements(t, await movementsOf('incomeId', i.id));
  // A debt payment: the job payments it was spread into (and their refunds, had it been cancelled) go with it.
  for (const p of await db.payments.where('incomeId').equals(i.id).toArray()) await takePayment(t, p);
}

async function takeCredit(t: Touch, c: CreditPayment) {
  await t.drop('creditPayments', c);
  // A voucher (v1.127): what was paid from it was never paid — owed again.
  if (c.voucher) for (const u of await db.creditPayments.filter((x) => x.voucherId === c.id).toArray()) await t.drop('creditPayments', u);
  await takeMediaOf(t, c.id);
  await takeMovements(t, await movementsOf('creditPaymentId', c.id));
}

async function takeExpense(t: Touch, e: Expense) {
  await t.drop('expenses', e);
  await takeMediaOf(t, e.id);
  await takeMovements(t, await movementsOf('expenseId', e.id));
  // On credit: what was paid towards it goes too (it paid off this debt and nothing else).
  for (const c of await db.creditPayments.where('expenseId').equals(e.id).toArray()) await takeCredit(t, c);
  // A salary payment (v1.25: with the signature of the one who got it — a payment that never was keeps no signature).
  for (const s of await db.salaryPayments.filter((s) => s.expenseId === e.id).toArray()) {
    await t.drop('salaryPayments', s);
    await takeMediaOf(t, s.id);
  }
  // A contractor paid from the job: its line is not paid any more («Платим» again).
  for (const it of await db.items.filter((i) => i.outsource?.expenseId === e.id).toArray()) {
    const outsource = { ...it.outsource! };
    delete outsource.expenseId;
    await t.change('items', it, { outsource });
  }
}

/** A closing deleted: its movements go to the next closing (that one counted them), or back to the open cash box. */
async function takeClosing(t: Touch, c: CashClosing) {
  const all = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  const next = all.find((x) => x.closedAt > c.closedAt);
  t.after[c.id] = all.filter((x) => x.closedAt < c.closedAt).at(-1)?.id;
  await t.drop('cashClosings', c);
  for (const m of await db.cashMovements.where('closingId').equals(c.id).toArray()) await t.change('cashMovements', m, { closingId: next?.id });
  if (next) {
    // It starts where the deleted one started; its figures (and card totals, a longer time now) follow.
    await t.change('cashClosings', next, { openingFils: c.openingFils }, c.id);
    await t.dayOf(next.id);
  }
}

async function takeRef(t: Touch, ref: EntryRef): Promise<void> {
  const gone = () => new AppError('err.notFound');
  switch (ref.source) {
    case 'expense': {
      const e = await db.expenses.get(ref.id);
      if (!e) throw gone();
      return takeExpense(t, e);
    }
    case 'income': {
      const i = await db.incomes.get(ref.id);
      if (!i) throw gone();
      return takeIncome(t, i);
    }
    case 'payment': {
      const p = await db.payments.get(ref.id);
      if (!p) throw gone();
      // A part of a debt payment: the money came in once — the income goes, with all its parts.
      const i = p.incomeId ? await db.incomes.get(p.incomeId) : undefined;
      return i ? takeIncome(t, i) : takePayment(t, p);
    }
    case 'credit': {
      const c = await db.creditPayments.get(ref.id);
      if (!c) throw gone();
      return takeCredit(t, c);
    }
    case 'closing': {
      const c = await db.cashClosings.get(ref.id);
      if (!c) throw gone();
      return takeClosing(t, c);
    }
    case 'movement': {
      const m = await db.cashMovements.get(ref.id);
      if (!m) throw gone();
      // A movement of an operation (a cancelled one's reversal too) takes the operation, whole.
      if (m.paymentId && (await db.payments.get(m.paymentId))) return takeRef(t, { source: 'payment', id: m.paymentId });
      if (m.incomeId && (await db.incomes.get(m.incomeId))) return takeRef(t, { source: 'income', id: m.incomeId });
      if (m.expenseId && (await db.expenses.get(m.expenseId))) return takeRef(t, { source: 'expense', id: m.expenseId });
      if (m.creditPaymentId && (await db.creditPayments.get(m.creditPaymentId))) return takeRef(t, { source: 'credit', id: m.creditPaymentId });
      return takeMovements(t, [m]);
    }
  }
}

/**
 * Jobs whose payments changed: one closed without payment lets go of what is unpaid now; one gone that owes again is
 * a debt again — its signed debt open again, and a closed one back to «Выдана» (the board's «Долг», «Сегодня», «Оплата»
 * on the job). (One paid in full now is settled after the transaction — `settleIfPaid`: closed again.)
 */
async function resettle(orderIds: Iterable<string>) {
  for (const id of orderIds) {
    const order = await db.orders.get(id);
    if (!order) continue;
    const [items, invoices, payments, debts] = await Promise.all([
      db.items.where('orderId').equals(id).toArray(),
      db.invoices.where('orderId').equals(id).toArray(),
      db.payments.where('orderId').equals(id).toArray(),
      db.debts.where('orderId').equals(id).toArray(),
    ]);
    if (order.waived) {
      const unpaid = Math.max(0, amountDue(agreedGross(items), invoices, payments));
      if (unpaid !== order.waived.fils) await db.orders.update(id, { waived: { ...order.waived, fils: unpaid } });
      continue;
    }
    if (!isCustomerDebt(order, orderDue(order, items, invoices, payments))) continue;
    if (order.stage === 'closed') {
      const now = nowIso();
      await db.orders.update(id, { stage: 'delivered', stageChangedAt: now, updatedAt: now });
      await logEvent(id, 'stage', { from: 'closed', to: 'delivered', reason: 'payment' });
    }
    if (debts.some((d) => d.status === 'open')) continue;
    const paid = debts.filter((d) => d.status === 'paid').sort((a, b) => b.signedAt.localeCompare(a.signedAt))[0];
    if (paid) await db.debts.update(paid.id, { status: 'open' });
  }
}

/** After money changed: the closings' figures, the jobs' debts — from what is there now. */
async function followUp(closings: Iterable<string>, orders: Iterable<string>, cause?: ClosingCause): Promise<ClosingShift[]> {
  const shifts = await recountClosings(closings, cause);
  await resettle(orders);
  return shifts;
}

/** Which operation moves a counted day (v1.140): the one it is a part of; a count deleted — an operation of its own, no cause. */
async function causeOf(ref: EntryRef): Promise<ClosingCause | undefined> {
  const job = async (id: string | undefined) => {
    const o = id ? await db.orders.get(id) : undefined;
    return o ? `№${o.number}` : undefined;
  };
  switch (ref.source) {
    case 'expense': {
      const e = await db.expenses.get(ref.id);
      return { key: `expense:${ref.id}`, what: e?.vendor || e?.note || (await job(e?.orderId)) };
    }
    case 'income': {
      const i = await db.incomes.get(ref.id);
      return { key: `income:${ref.id}`, what: i?.note || (await job(i?.orderId)) };
    }
    case 'payment': {
      const p = await db.payments.get(ref.id);
      return p?.incomeId ? causeOf({ source: 'income', id: p.incomeId }) : { key: `payment:${ref.id}`, what: await job(p?.orderId) };
    }
    case 'credit': {
      const c = await db.creditPayments.get(ref.id);
      const e = c?.expenseId ? await db.expenses.get(c.expenseId) : undefined;
      return { key: `credit:${ref.id}`, what: e?.vendor || c?.voucher?.vendor || c?.note };
    }
    case 'movement': {
      const m = await db.cashMovements.get(ref.id);
      if (m?.paymentId && (await db.payments.get(m.paymentId))) return causeOf({ source: 'payment', id: m.paymentId });
      if (m?.incomeId && (await db.incomes.get(m.incomeId))) return causeOf({ source: 'income', id: m.incomeId });
      if (m?.expenseId && (await db.expenses.get(m.expenseId))) return causeOf({ source: 'expense', id: m.expenseId });
      if (m?.creditPaymentId && (await db.creditPayments.get(m.creditPaymentId))) return causeOf({ source: 'credit', id: m.creditPaymentId });
      return { key: `movement:${ref.id}`, what: m?.note };
    }
    default:
      return undefined;
  }
}

/**
 * A job deleted whole with its money (v0.38): each of its payments goes as it would by itself — its cash movement, its
 * proofs, the day closings' figures counted again. A debt payment stays (the money came): it pays less of the debts now.
 * Runs inside the caller's transaction (all tables); returns what went, for "Undo" (`restoreEntry`, after the job is back).
 */
export async function takeJobPayments(orderId: string): Promise<EntryBack> {
  const t = await Touch.start();
  for (const p of await db.payments.where('orderId').equals(orderId).toArray()) await takePayment(t, p);
  await t.settle();
  const o = await db.orders.get(orderId);
  const cause = { key: `order:${orderId}`, what: o ? `№${o.number}` : undefined };
  await recountClosings(t.closings, cause);
  return { ...(await t.removed()), cause };
}

/** The debts of a job signed and open — asked right before a payment, for `undoPaid`. */
export const openDebtsOf = async (orderId: string): Promise<string[]> => (await db.debts.where('orderId').equals(orderId).toArray()).filter((d) => d.status === 'open').map((d) => d.id);

/**
 * «Отменить» of a payment just taken (v1.139): the debts it settled (`signed` — open right before it) are open again while the job owes —
 * the car back in the workshop is no debtor yet (`resettle` passes it by), and its signed paper stayed «paid».
 */
export async function undoPaid(p: Pick<Payment, 'id' | 'orderId'>, signed: string[]): Promise<void> {
  await removeEntry({ source: 'payment', id: p.id });
  if (!signed.length) return;
  const [order, items, invoices, payments, debts] = await Promise.all([
    db.orders.get(p.orderId),
    db.items.where('orderId').equals(p.orderId).toArray(),
    db.invoices.where('orderId').equals(p.orderId).toArray(),
    db.payments.where('orderId').equals(p.orderId).toArray(),
    db.debts.bulkGet(signed),
  ]);
  if (!order || amountDue(agreedGross(items), invoices, payments) <= 0) return;
  for (const d of debts) if (d?.status === 'paid') await db.debts.update(d.id, { status: 'open' });
}

/** The day a count was made on. */
const madeOn = async (id: string | undefined) => {
  const c = id ? await db.cashClosings.get(id) : undefined;
  return c && dubaiDate(c.closedAt);
};

/**
 * «Пришёл на счёт? · Да» (v1.163, №37): the transfer is on the account — a moment on the operation itself, nothing else of it or of its job
 * moves. Returns its «Отменить» (asked again, if nothing was changed since); nothing to say — undefined.
 */
export async function markArrived(ref: EntryRef): Promise<(() => Promise<void>) | undefined> {
  if (ref.source !== 'payment' && ref.source !== 'income') return undefined;
  const table = ref.source === 'payment' ? db.payments : db.incomes;
  const put = (from: Payment['arrived'], to: Payment['arrived']) =>
    db.transaction('rw', table, async () => {
      const r = await table.get(ref.id);
      if (!r || r.method !== 'transfer' || r.arrived !== from) return false;
      await table.update(ref.id, { arrived: to });
      return true;
    });
  const at = nowIso();
  return (await put(false, at)) ? async () => void (await put(at, false)) : undefined;
}

/** Delete an operation of the money book — whatever it is, with everything that hangs on it. Returns it for "Undo". */
export async function removeEntry(ref: EntryRef): Promise<EntryBack> {
  const removed = await db.transaction('rw', db.tables, async () => {
    const t = await Touch.start();
    const cause = await causeOf(ref);
    // «Отменить» of what was just written (v1.154.1): all it changed besides it goes back as it stood, not decided a second time.
    const beside = await besideOf(cause?.key ?? `closing:${ref.id}`);
    await takeRef(t, ref);
    const back = beside && (await putBeside(beside, t.putInto));
    // (a count deleted — another one is the next: the forgotten cash before it is asked of that one, or of nobody)
    if (!back && ref.source === 'closing') await settleByCount(t.closings, await madeOn(t.after[ref.id]), t.putInto, [...t.closings][0]);
    else if (!back) await t.settle();
    const shifts = [...(back ?? []), ...(await followUp(back ? [] : t.closings, t.orders, cause))];
    for (const c of back ?? []) t.closings.add(c.id);
    return { ...(await t.removed()), ...(cause ? { cause } : {}), ...(shifts.length ? { shifts } : {}) };
  });
  // A refund gone may leave a job paid in full: settled as after any payment.
  for (const id of removed.orders) await settleIfPaid(id);
  return removed;
}

/** What a record hangs on — "Undo" puts it back only where that is still there (or comes back with it). */
function parentOf(table: Kept, rec: Rec): [Kept, string][] {
  const r = rec as unknown as Record<string, string | undefined>;
  switch (table) {
    case 'payments':
      return r.incomeId ? [['incomes', r.incomeId]] : [];
    case 'creditPayments':
      return [...(r.expenseId ? [['expenses', r.expenseId] as [Kept, string]] : []), ...(r.voucherId ? [['creditPayments', r.voucherId] as [Kept, string]] : [])];
    case 'salaryPayments':
      return r.expenseId ? [['expenses', r.expenseId]] : [];
    case 'cashMovements':
      if (r.paymentId) return [['payments', r.paymentId]];
      if (r.incomeId) return [['incomes', r.incomeId]];
      if (r.expenseId) return [['expenses', r.expenseId]];
      if (r.creditPaymentId) return [['creditPayments', r.creditPaymentId]];
      return [];
    case 'mediaBlobs':
      return [['media', rec.id]];
    default:
      return [];
  }
}
// v1.25: a salary payment owns its signature.
const OWNERS: Kept[] = ['payments', 'incomes', 'expenses', 'creditPayments', 'cashMovements', 'salaryPayments'];

/**
 * "Undo" of a deletion or a change: what it took comes back — each record only where what it hangs on is still there; the fields it
 * changed come back only where they are still as it left them, the closings' figures among them; what it made goes. Then the closings'
 * figures and the jobs' debts are worked out again from what is there now (a closing deleted since: its movements went to the next one —
 * so do these).
 *
 * v1.154.1: a change is put back as it stood too — which closing held the cash, when the payment was typed — not decided a second time by
 * `countedBy`: «moved to today — not counted yet» is known only that day, and a payment moved to today and back had lost its clock. Only an
 * operation changed again since is asked anew, by the reverse change.
 */
export async function restoreEntry(r: EntryBack): Promise<void> {
  const orders = new Set(r.orders);
  const closings = new Set(r.closings);
  let again = false;
  await db.transaction('rw', db.tables, async () => {
    // What is still as it was left. (Which closing holds a movement counts only when closings were deleted: a count made since took it, that is all.)
    const left = new Set<Change>();
    for (const c of r.changed) {
      const rec = (await db.table(c.table).get(c.id)) as Fields | undefined;
      if (rec && Object.keys(c.after).every((f) => same(rec[f], c.after[f]) || (f === 'closingId' && !r.gone.cashClosings))) left.add(c);
    }
    if (r.edit) {
      for (const c of r.changed) if (!left.has(c) && (c.table === TABLE_OF[r.edit.ref.source] || c.table === 'cashMovements')) again = true;
      for (const [t, id] of r.added) if (!(await db.table(t).get(id))) again = true;
      if (again) return;
    }
    const back = new Map<Kept, Map<string, Rec>>(KEPT.map((k) => [k, new Map((r.gone[k] ?? []).map((x) => [x.id, x]))]));
    const there = async (t: Kept, id: string) => back.get(t)!.has(id) || !!(await db.table(t).get(id));
    // A closing deleted comes back only into the row of closings it left — each starts where the one before ended:
    // after the same closing as before, still ending where it starts; none made after it since; its next one still
    // starting where it was left (else the book and the cash box part).
    const skip = new Set<Change>();
    const cashStart = (await db.settings.get('main'))?.cashStartFils ?? 0;
    for (const c of [...back.get('cashClosings')!.values()] as CashClosing[]) {
      const all = await db.cashClosings.toArray();
      const later = all.filter((x) => x.closedAt > c.closedAt);
      const before = all.filter((x) => x.closedAt < c.closedAt).sort((a, b) => a.closedAt.localeCompare(b.closedAt)).at(-1);
      const starts = r.changed.filter((x) => x.of === c.id);
      let ok = later.every((x) => r.closingsLeft.includes(x.id)) && before?.id === r.after?.[c.id] && (before ? before.actualFils : cashStart) === c.openingFils;
      for (const x of starts) if (!left.has(x)) ok = false;
      if (ok) continue;
      back.get('cashClosings')!.delete(c.id);
      for (const x of r.changed) if (x.table === 'cashClosings' || (x.table === 'cashMovements' && x.before.closingId === c.id)) skip.add(x);
    }
    // A payment of a credit only while its debt still takes it: on credit, and no more paid than it is.
    const paidOf = new Map<string, number>();
    // (from a voucher — while it still has as much)
    const tookOf = new Map<string, number>();
    for (const c of ([...back.get('creditPayments')!.values()] as CreditPayment[]).sort((a, b) => a.paidAt.localeCompare(b.paidAt))) {
      if (c.voucher) continue;
      if (c.voucherId) {
        const v = (back.get('creditPayments')!.get(c.voucherId) as CreditPayment | undefined) ?? (await db.creditPayments.get(c.voucherId));
        if (!tookOf.has(c.voucherId)) tookOf.set(c.voucherId, (await db.creditPayments.filter((x) => x.voucherId === c.voucherId && !back.get('creditPayments')!.has(x.id)).toArray()).reduce((s, x) => s + x.amountFils, 0));
        const took = tookOf.get(c.voucherId)! + c.amountFils;
        if (!v || took > v.amountFils) {
          back.get('creditPayments')!.delete(c.id);
          continue;
        }
        tookOf.set(c.voucherId, took);
      }
      const e = (back.get('expenses')!.get(c.expenseId) as Expense | undefined) ?? (await db.expenses.get(c.expenseId));
      if (!paidOf.has(c.expenseId)) paidOf.set(c.expenseId, (await db.creditPayments.where('expenseId').equals(c.expenseId).toArray()).filter((x) => !x.voidedAt && !back.get('creditPayments')!.has(x.id)).reduce((s, x) => s + x.amountFils, 0));
      const sum = paidOf.get(c.expenseId)! + (c.voidedAt ? 0 : c.amountFils);
      if (!e || e.voidedAt || e.method !== 'credit' || sum > e.amountFils) back.get('creditPayments')!.delete(c.id);
      else paidOf.set(c.expenseId, sum);
    }
    // Children whose parent is gone for good stay gone (a payment of a debt payment deleted since, …) — until none drop.
    for (let dropped = true; dropped; ) {
      dropped = false;
      for (const k of KEPT) {
        for (const [id, rec] of back.get(k)!) {
          let keep = true;
          for (const [pt, pid] of parentOf(k, rec)) if (!(await there(pt, pid))) keep = false;
          if (k === 'payments' && !(await db.orders.get((rec as Payment).orderId))) keep = false;
          if (k === 'media') {
            const owner = (rec as Media).ownerId;
            let found = false;
            for (const o of OWNERS) if (back.get(o)!.has(owner) || (await db.table(o).get(owner))) found = true;
            keep = found;
          }
          if (!keep) {
            back.get(k)!.delete(id);
            dropped = true;
          }
        }
      }
    }
    // Where a movement goes back: into the closing that held it. That one deleted since: its movements went to the next closing (or the open
    // cash box) — so does it. Open then: a closing made since took all the open cash box — so it takes this one (as if it had stayed).
    const counts = [...(await db.cashClosings.toArray()), ...(back.get('cashClosings')!.values() as Iterable<CashClosing>)].sort((a, b) => a.closedAt.localeCompare(b.closedAt));
    const heldBy = (id: string | undefined) => (id && counts.some((c) => c.id === id) ? id : counts.find((c) => c.closedAt > (id ? (r.closedAt[id] ?? '') : r.at))?.id);
    for (const m of [...back.get('cashMovements')!.values()] as CashMovement[]) back.get('cashMovements')!.set(m.id, { ...m, closingId: heldBy(m.closingId) } as Rec);
    for (const k of KEPT) {
      const list = [...back.get(k)!.values()];
      if (list.length) await db.table(k).bulkPut(list);
    }
    for (const c of r.changed) {
      if (skip.has(c) || !left.has(c)) continue;
      const before = { ...c.before };
      if (c.table === 'cashMovements') {
        const now = (await db.cashMovements.get(c.id))!.closingId;
        if ('closingId' in before) before.closingId = heldBy(before.closingId as string | undefined);
        for (const id of [now, before.closingId as string | undefined]) if (id) closings.add(id);
      }
      // (a card payment — in the total of a count made since, too)
      const card = async () => {
        const by = c.table === 'payments' ? await closingOfPayment((await db.payments.get(c.id))!) : undefined;
        if (by) closings.add(by);
      };
      await card();
      await db.table(c.table).update(c.id, before);
      await card();
    }
    for (const [t, id] of r.added) {
      const held = ((await db.table(t).get(id)) as Partial<CashMovement> | undefined)?.closingId;
      if (held) closings.add(held);
      await db.table(t).delete(id);
    }
    for (const m of back.get('cashMovements')!.values() as Iterable<CashMovement>) if (m.closingId) closings.add(m.closingId);
    // A closing taken back then and here again: did it hold what was open without it? — by its day.
    const cameBack = counts.filter((c) => c.closedAt < r.at && !r.closingsLeft.includes(c.id) && !back.get('cashClosings')!.has(c.id));
    const mine = new Set([...back.get('cashMovements')!.keys(), ...r.changed.map((c) => c.id)]);
    if (cameBack.length) await holdSince(new Set(cameBack.map((c) => c.id)), (m) => !m.closingId && mine.has(m.id), {}, closings);
    // A closing back: cash of its days written down while it was gone — it held that too (else it is taken off the box a second time).
    const here = new Set(back.get('cashClosings')!.keys());
    const around = new Set([...here, ...r.changed.filter((c) => c.of && !skip.has(c)).map((c) => c.id)]);
    if (here.size) await holdSince(here, (m) => !m.closingId || around.has(m.closingId), r.stood ?? {}, closings);
    for (const c of r.changed) if (c.table === 'cashClosings') closings.add(c.id);
    for (const c of back.get('cashClosings')!.keys()) closings.add(c);
    for (const p of back.get('payments')!.values() as Iterable<Payment>) {
      orders.add(p.orderId);
      const day = await closingOfPayment(p);
      if (day) closings.add(day);
    }
    await followUp(closings, orders, r.cause);
  });
  if (again) return void (await updateEntry(r.edit!.ref, r.edit!.was));
  for (const id of orders) await settleIfPaid(id);
}

/**
 * These closings are back: the cash (`which`) written down, or moved to another day, while they were gone goes where it would have gone with
 * them there. What stands as it stood when they went (`stood`) is left as it was — open cash stays open: «moved to today — not counted yet» is
 * known of it only on that day, and asked again the next day it would be put into the count it came after.
 */
async function holdSince(counts: ReadonlySet<string>, which: (m: CashMovement) => boolean, stood: Record<string, string>, closings: Set<string>) {
  const days = new Set<string>();
  for (const { m, day, typedAt, key } of await cashStood(await db.cashMovements.filter(which).toArray())) {
    if (stood[m.id] === key) continue;
    days.add(day);
    const closingId = await closingFor(day, typedAt);
    if (closingId === m.closingId || (!m.closingId && !counts.has(closingId!))) continue;
    await db.cashMovements.update(m.id, { closingId });
    for (const id of [m.closingId, closingId]) if (id) closings.add(id);
  }
  for (const day of days) await settleEarly(closings, day, putInto);
}

export interface EntryPatch {
  /** YYYY-MM-DD (Dubai). */
  date?: string;
  amountFils?: number;
  /** How it was paid; "credit" only for an expense — nothing paid yet, the garage owes it. */
  method?: ExpenseMethod;
  /** With `method`, for «Отменить»: the way was the paper's guess again (`Expense.wayAsk`); a way picked takes the mark off. */
  wayAsk?: true;
  /** The note (a job payment's: its reference). */
  note?: string;
  /**
   * An expense's receipt positions (v0.77): sent with its note when an old receipt's note (positions in it) is edited —
   * they are kept by themselves from then on (domain/paperLines.ts).
   */
  lines?: PaperLine[];
}

const clean = (s?: string) => s?.trim() || undefined;

/**
 * The cash movement of an operation as the operation now is: paid in cash — one movement of its sum; any other way —
 * none. A new one is made only for an operation that has just become cash (one paid in cash before the cash box kept
 * it has none, and gets none). A new one — or one whose operation moved to another day — belongs to the closing made
 * after the operation's moment; any movement of a closed day that changes or goes moves that day's figures. `at`
 * places it in the cash box only for a job's payment (the others stand on their own date).
 */
async function syncCash(
  t: Touch,
  key: LinkKey,
  id: string,
  want: Omit<CashMovement, 'id'> | null,
  opts: { becameCash: boolean; day: string; typedAt: string; dayMoved: boolean; placeByAt?: boolean },
) {
  const had = await movementsOf(key, id);
  if (!want) {
    for (const m of had) {
      await t.dayOf(m.closingId);
      await t.drop('cashMovements', m);
    }
    return;
  }
  const m = had[0];
  if (!m) {
    if (!opts.becameCash) return;
    const closingId = await closingFor(opts.day, opts.typedAt);
    await t.add('cashMovements', { ...want, id: uid(), closingId } as CashMovement);
    await t.dayOf(closingId);
    return;
  }
  const next: Partial<CashMovement> = { amountFils: want.amountFils, direction: want.direction, note: want.note };
  if (opts.placeByAt) next.at = want.at;
  if (opts.dayMoved) {
    const closingId = await closingFor(opts.day, opts.typedAt);
    if (closingId !== m.closingId) next.closingId = closingId;
    await t.dayOf(closingId);
  }
  await t.dayOf(m.closingId);
  await t.change('cashMovements', m, next as Fields);
}

const nameOf = (c?: { type: string; companyName?: string; name: string }) => (c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) : '');

/**
 * A job payment moved to another day: the same time of day on it (today — not later than now) — and, moved to today,
 * typed now (counted by the next count); moved to an earlier day, or to the very day it was written down on — by the clock it was
 * written at, as any operation (services/cashDays.ts).
 */
function movedPayment(p: Pick<Payment, 'receivedAt' | 'typedAt' | 'writtenAt'>, day: string): Pick<Payment, 'receivedAt' | 'typedAt' | 'writtenAt'> {
  if (day === dubaiDate(p.receivedAt)) return { receivedAt: p.receivedAt, typedAt: p.typedAt };
  const now = nowIso();
  const at = onDubaiDay(p.receivedAt, day);
  const written = p.writtenAt ?? p.typedAt ?? p.receivedAt;
  // (v1.115, №136: when it was written down stays — the count's clock alone is of now)
  if (day >= dubaiDate(now)) return { receivedAt: at < now ? at : now, typedAt: dubaiDate(written) === day ? written : now, writtenAt: written };
  return { receivedAt: at, typedAt: written, writtenAt: p.writtenAt };
}

/**
 * Change an operation: its date, sum, way of payment, note — whatever it is (a job's payment, money in or out, a payment
 * of a credit, a movement of the cash box). Its cash movement follows; a job paid or owing again settles as it does
 * after a payment. A debt payment keeps its sum (its jobs were paid from it: delete it and take it again), and a
 * cancelled operation is only deleted. Returns how it all stood — for «Отменить» (`restoreEntry`) — and how the counted days moved.
 */
export async function updateEntry(ref: EntryRef, patch: EntryPatch): Promise<EntryBack & { shifts: ClosingShift[] }> {
  if (patch.amountFils !== undefined && !(patch.amountFils > 0)) throw new AppError('err.amountRequired');
  if (patch.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(patch.date)) throw new AppError('err.notFound');
  if (patch.date !== undefined && patch.date > dubaiDate()) throw new AppError('err.futureDate');
  const back = await db.transaction('rw', db.tables, async () => {
    const t = await Touch.start();
    const cause = await causeOf(ref);
    const gone = () => new AppError('err.notFound');
    /** The reverse change: each asked field as it was. */
    let was: EntryPatch = {};
    switch (ref.source) {
      case 'expense': {
        const e = await db.expenses.get(ref.id);
        if (!e || e.voidedAt) throw gone();
        const method = patch.method ?? e.method;
        const amountFils = patch.amountFils ?? e.amountFils;
        const date = patch.date ?? e.date;
        if (method !== e.method || amountFils !== e.amountFils) {
          const paid = (await db.creditPayments.where('expenseId').equals(e.id).toArray()).filter((c) => !c.voidedAt);
          if (e.method === 'credit' && method !== 'credit' && paid.length) throw new AppError('err.creditPaid');
          if (method === 'credit' && paid.reduce((s, c) => s + c.amountFils, 0) > amountFils) throw new AppError('err.belowPaid');
        }
        const note = patch.note !== undefined ? clean(patch.note) : e.note;
        const lines = patch.lines !== undefined ? cleanPaperLines(patch.lines) : e.lines;
        // The seller's VAT was a part of the sum: a new sum carries its share.
        const vatFils = amountFils === e.amountFils || !e.vatFils ? e.vatFils : Math.round((e.vatFils * amountFils) / e.amountFils);
        was = { date: e.date, amountFils: e.amountFils, method: e.method, note: e.note ?? '', lines: e.lines, ...(e.wayAsk ? { wayAsk: true as const } : {}) };
        await t.change('expenses', e, { date, amountFils, vatFils, method, note, lines, ...(patch.method !== undefined && (e.wayAsk || patch.wayAsk) ? { wayAsk: patch.wayAsk } : {}) });
        await syncCash(t, 'expenseId', e.id, method === 'cash' ? { at: e.createdAt, direction: 'out', amountFils, reason: 'expense', expenseId: e.id, note: e.vendor ?? note } : null, {
          becameCash: e.method !== 'cash',
          day: date,
          typedAt: e.createdAt,
          dayMoved: date !== e.date,
        });
        for (const s of await db.salaryPayments.filter((s) => s.expenseId === e.id).toArray()) {
          await t.change('salaryPayments', s, method === 'credit' ? { amountFils } : { amountFils, method });
        }
        // A contractor paid by it: the line's cost is what was paid.
        if (amountFils !== e.amountFils) {
          for (const it of await db.items.filter((i) => i.outsource?.expenseId === e.id).toArray()) {
            await t.change('items', it, { costPriceFils: Math.round(amountFils / (it.qty || 1)) });
          }
        }
        break;
      }
      case 'income': {
        const i = await db.incomes.get(ref.id);
        if (!i || i.voidedAt || patch.method === 'credit') throw gone();
        const debt = i.category === 'debt';
        const amountFils = patch.amountFils ?? i.amountFils;
        if (debt && amountFils !== i.amountFils) throw new AppError('err.debtPaymentAmount');
        const method = (patch.method as PayMethod | undefined) ?? i.method;
        const date = patch.date ?? i.date;
        const note = patch.note !== undefined ? clean(patch.note) : i.note;
        was = { date: i.date, amountFils: i.amountFils, method: i.method, note: i.note ?? '' };
        await t.change('incomes', i, { date, amountFils, method, note, ...(method !== i.method ? { arrived: arrivalAfter(i, { method, kind: 'in', date }) } : {}) });
        const who = debt && i.customerId ? nameOf(await db.customers.get(i.customerId)) : '';
        const reason = debt ? 'debt_payment' : 'income';
        await syncCash(
          t,
          'incomeId',
          i.id,
          method === 'cash' ? { at: i.createdAt, direction: 'in', amountFils, reason, incomeId: i.id, orderId: i.orderId, note: debt ? [who, note].filter(Boolean).join(' · ') || undefined : note } : null,
          { becameCash: i.method !== 'cash', day: date, typedAt: i.createdAt, dayMoved: date !== i.date },
        );
        // Its jobs were paid on its day and by its way (a card one — in the card total of the day that counted it).
        for (const p of debt ? await db.payments.where('incomeId').equals(i.id).toArray() : []) {
          const moved = date === i.date ? { receivedAt: p.receivedAt, typedAt: p.typedAt } : movedPayment(p, date);
          await t.dayOf(await closingOfPayment(p));
          await t.dayOf(await closingOfPayment(moved));
          await t.change('payments', p, { method, ...moved });
        }
        break;
      }
      case 'payment': {
        const p = await db.payments.get(ref.id);
        // A part of a debt payment changes with its income.
        if (!p || p.incomeId || patch.method === 'credit') throw gone();
        const method = (patch.method as PayMethod | undefined) ?? p.method;
        const amountFils = patch.amountFils ?? p.amountFils;
        const moved = patch.date ? movedPayment(p, patch.date) : { receivedAt: p.receivedAt, typedAt: p.typedAt };
        const receivedAt = moved.receivedAt;
        const reference = patch.note !== undefined ? clean(patch.note) : p.reference;
        was = { date: dubaiDate(p.receivedAt), amountFils: p.amountFils, method: p.method, note: p.reference ?? '' };
        await t.change('payments', p, { method, amountFils, ...moved, reference, ...(method !== p.method ? { arrived: arrivalAfter(p, { method, kind: p.kind === 'refund' ? 'out' : 'in', date: dubaiDate(receivedAt) }) } : {}) });
        const reason = p.kind === 'refund' ? 'refund' : p.kind === 'prepayment' ? 'prepayment' : 'order_payment';
        await syncCash(t, 'paymentId', p.id, method === 'cash' ? { at: receivedAt, direction: p.kind === 'refund' ? 'out' : 'in', amountFils, reason, orderId: p.orderId, paymentId: p.id } : null, {
          becameCash: p.method !== 'cash',
          day: dubaiDate(receivedAt),
          typedAt: moved.typedAt ?? receivedAt,
          dayMoved: receivedAt !== p.receivedAt,
          placeByAt: true,
        });
        await t.dayOf(await closingOfPayment(p));
        await t.dayOf(await closingOfPayment(moved));
        t.orders.add(p.orderId);
        break;
      }
      case 'credit': {
        const c = await db.creditPayments.get(ref.id);
        const e = c ? await db.expenses.get(c.expenseId) : undefined;
        // (paid from a voucher: no money of its own to change — it is taken off and paid again)
        if (!c || (!e && !c.voucher) || c.voidedAt || c.voucherId || patch.method === 'credit') throw gone();
        const amountFils = patch.amountFils ?? c.amountFils;
        if (c.voucher) {
          const took = (await db.creditPayments.filter((x) => x.voucherId === c.id && !x.voidedAt).toArray()).reduce((s, x) => s + x.amountFils, 0);
          if (amountFils < took) throw new AppError('err.voucherSpent');
        }
        if (e && amountFils !== c.amountFils) {
          const others = (await db.creditPayments.where('expenseId').equals(e.id).toArray()).filter((x) => !x.voidedAt && x.id !== c.id).reduce((s, x) => s + x.amountFils, 0);
          if (others + amountFils > e.amountFils) throw new AppError('err.creditOver');
        }
        const method = (patch.method as PayMethod | undefined) ?? c.method;
        const date = patch.date ?? c.date;
        const note = patch.note !== undefined ? clean(patch.note) : c.note;
        was = { date: c.date, amountFils: c.amountFils, method: c.method, note: c.note ?? '' };
        await t.change('creditPayments', c, { method, amountFils, date, note });
        await syncCash(
          t,
          'creditPaymentId',
          c.id,
          method === 'cash' ? { at: c.paidAt, direction: 'out', amountFils, reason: 'credit_payment', creditPaymentId: c.id, orderId: e?.orderId, note: [e ? e.vendor : c.voucher?.vendor, note ?? (e && expenseNoteLine(e))].filter(Boolean).join(' · ') || undefined } : null,
          { becameCash: c.method !== 'cash', day: date, typedAt: c.paidAt, dayMoved: date !== c.date },
        );
        break;
      }
      case 'movement': {
        const m = await db.cashMovements.get(ref.id);
        // A movement of an operation changes with it; a cash one stays cash.
        if (!m || linked(m) || (patch.method && patch.method !== 'cash')) throw gone();
        const amountFils = patch.amountFils ?? m.amountFils;
        const note = patch.note !== undefined ? clean(patch.note) : m.note;
        if (!note && (m.reason === 'other' || m.reason === 'adjustment' || m.reason === 'collection')) throw new AppError('err.commentRequired');
        // Moved: the same time of day (today — not later than now); counted by that day's count.
        const now = nowIso();
        const moved = patch.date && patch.date !== dubaiDate(m.at) ? onDubaiDay(m.at, patch.date) : m.at;
        const at = moved > now ? now : moved;
        const next: Partial<CashMovement> = { amountFils, at, note };
        if (at !== m.at) {
          next.writtenAt = m.writtenAt ?? m.at;
          const closingId = await closingFor(dubaiDate(at), next.writtenAt);
          if (closingId !== m.closingId) next.closingId = closingId;
          await t.dayOf(closingId);
        }
        await t.dayOf(m.closingId);
        was = { date: dubaiDate(m.at), amountFils: m.amountFils, note: m.note ?? '' };
        await t.change('cashMovements', m, next as Fields);
        break;
      }
      default:
        throw gone();
    }
    if (patch.date !== undefined || patch.amountFils !== undefined || patch.method !== undefined) await t.settle(patch.date ?? was.date);
    const shifts = await followUp(t.closings, t.orders, cause);
    const asked = Object.fromEntries(Object.entries(was).filter(([k]) => k in patch || k === 'wayAsk')) as EntryPatch;
    return { ...(await t.removed()), cause, shifts, edit: { ref, was: asked } };
  });
  // Paid in full now: the job settles as after any payment (its debt paid; a car already gone — closed).
  for (const id of back.orders) await settleIfPaid(id);
  return back;
}

/**
 * An expense recorded already may be split into parts (v1.132, note №158): one of its own — not a part of a split, not a salary, not
 * a contractor's pay (its line's cost is this sum), not a debt given back, nothing paid towards it yet.
 */
export async function canSplitExpense(id: string): Promise<boolean> {
  const e = await db.expenses.get(id);
  if (!e || e.voidedAt || e.splitId || e.amountFils < 2) return false;
  if ((await db.expenseCategories.get(e.categoryId))?.code === DEBTS_CODE) return false;
  if (await db.creditPayments.where('expenseId').equals(id).filter((c) => !c.voidedAt).count()) return false;
  if (await db.salaryPayments.filter((s) => s.expenseId === id).count()) return false;
  return !(await db.items.filter((i) => i.outsource?.expenseId === id).count());
}

/** What splitting an expense changed, for «Отменить». */
export interface SplitBack {
  id: string;
  sumFils: number;
  now: Partial<Expense>;
  added: string[];
  /** The expense, its cash and the counted days as they stood. */
  was: EntryBack;
  /** A day counted already: how its difference moved (v1.140). */
  shifts: ClosingShift[];
}

const expenseCash = (e: Expense): Omit<CashMovement, 'id'> | null =>
  e.method === 'cash' ? { at: e.createdAt, direction: 'out', amountFils: e.amountFils, reason: 'expense', expenseId: e.id, note: e.vendor ?? e.note } : null;

/**
 * An expense recorded already, paid in parts after all (v1.132, note №158, the owner: «20 дирхамов я не из кассы оплатил, а своего
 * кармана… нужно разделить как долг для оплаты»): it stays, with its photos, as the part of the way it had — less the others; each
 * other part is an expense of its own, as `addExpense` makes them (the same purchase, day, job; its share of the VAT; `splitId`).
 * The part on credit is owed to `owedTo`. The cash box and the day's count follow. All or nothing.
 */
export async function splitExpense(id: string, parts: ExpensePart[], owedTo?: OwedPick): Promise<SplitBack> {
  const back = await db.transaction('rw', db.tables, async () => {
    const t = await Touch.start();
    const e = await db.expenses.get(id);
    if (!e || !(await canSplitExpense(id))) throw new AppError('err.notFound');
    if (!partsFit(e.amountFils, parts)) throw new AppError('err.partsSum');
    const vats = shareVat(e.vatFils, parts);
    const own = Math.max(0, parts.findIndex((p) => p.method === e.method));
    const nobody = { lenderId: undefined, owedSupplierId: undefined, owedName: undefined };
    const owed = { lenderId: e.lenderId, owedSupplierId: e.owedSupplierId, owedName: e.owedName };
    const owe = parts.some((p) => p.method === 'credit') ? (owedTo ? await owedFields(owedTo, e) : e.method === 'credit' ? owed : nobody) : nobody;
    const { receiptMediaId: _photo, toBoss: _told, ...bought } = e;
    const added: string[] = [];
    let now: Partial<Expense> = {};
    for (const [i, p] of parts.entries()) {
      const mine = { amountFils: p.amountFils, vatFils: vats[i], method: p.method, splitId: e.id, ...(e.wayAsk ? { wayAsk: undefined } : {}), ...(p.method === 'credit' ? owe : nobody) };
      const x: Expense = i === own ? { ...e, ...mine } : { ...bought, ...mine, id: uid() };
      if (i === own) {
        now = mine;
        await t.change('expenses', e, mine);
      } else {
        added.push(x.id);
        await db.expenses.add(x);
      }
      await syncCash(t, 'expenseId', x.id, expenseCash(x), { becameCash: i !== own || e.method !== 'cash', day: x.date, typedAt: x.createdAt, dayMoved: false });
    }
    const cause = await causeOf({ source: 'expense', id });
    await t.settle(e.date);
    const shifts = await followUp(t.closings, t.orders, cause);
    return { id, shifts, sumFils: e.amountFils, was: { ...(await t.removed()), cause }, now, added };
  });
  // The receipt with each part, as `addExpense` keeps it: a part is an operation of its own (deleted with its photos).
  const photos = (await db.media.where('ownerId').equals(id).toArray()).filter((m) => m.kind === 'photo' && (m.slot === 'receipt' || m.slot === 'proof'));
  for (const part of back.added)
    for (const m of photos)
      await copyMedia(
        m,
        part,
        async () => !!(await db.expenses.get(part)),
        async (copy) => (m.slot === 'receipt' ? db.expenses.update(part, { receiptMediaId: copy.id }) : undefined),
      ).catch(() => undefined);
  return back;
}

/** «Отменить» right after: one expense again — unless a part was changed or paid since (then all stays as it is now). */
export async function undoSplitExpense(back: SplitBack): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    const t = await Touch.start();
    const e = await db.expenses.get(back.id);
    const others = (await db.expenses.bulkGet(back.added)).filter((x): x is Expense => !!x);
    const total = [e, ...others].reduce((s, x) => s + (x?.amountFils ?? 0), 0);
    if (await db.creditPayments.where('expenseId').anyOf([back.id, ...back.added]).filter((c) => !c.voidedAt).count()) throw new AppError('err.creditPaid');
    if (!e || e.voidedAt || others.length !== back.added.length || total !== back.sumFils || !(Object.keys(back.now) as (keyof Expense)[]).every((k) => same(e[k], back.now[k]))) throw new AppError('err.notFound');
    for (const x of others) await takeExpense(t, x);
    await restoreEntry(back.was);
    await followUp(t.closings, t.orders, back.was.cause);
  });
}

/**
 * An expense paid in parts taken back whole (v1.18.3, stress audit 30/11, Д10: «Отменить» after «Частями» took nothing —
 * each part had to be found in «Учёт» and deleted): every part of `splitId`, as each is deleted.
 */
export async function removeSplit(splitId: string): Promise<EntryBack[]> {
  const parts = (await db.expenses.toArray()).filter((e) => e.splitId === splitId || e.id === splitId);
  const out: EntryBack[] = [];
  for (const e of parts) out.push(await removeEntry({ source: 'expense', id: e.id }));
  return out;
}
