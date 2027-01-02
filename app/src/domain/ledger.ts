import type { Arrived } from './arrival';
import { dubaiDate, inRange } from './dates';
import { owedToOf, type OwedIndex, shopBeside } from './debts';
import { expenseNoteLine, paperOf } from './paperLines';
import { machineNote } from './payroll';
import type { ByOwner, CashClosing, CashMovement, ClosingMove, CreditPayment, Expense, ExpenseMethod, Income, Order, PaperLine, Payment, SalaryPayment } from './types';

/*
 * The money book, kept the way the garage keeps its money sheet:
 * - two purses: cash and card (a bank transfer and a cheque — v1.71 — go with the card); money that went past both (`outside`, v0.27: paid
 *   with the owner's own money, taken by the owner himself) is a line of its own purse — in no balance;
 * - cash balance = cash start + cash in − cash out (+ the difference found at a day closing);
 * - card balance = card start + card in; money spent by card is tracked ("Card Out") but does NOT
 *   reduce the card balance (it is paid from elsewhere and settled separately).
 *
 * What is paid towards an expense taken on credit is a line ("credit"), on the day and by the way it is paid. The
 * expense itself (v0.58, the user: «расходы в кредит также отображались как и другие расходы») is a line too — of the
 * purse "credit": no money moved, so it is in no balance, in no day's sum and not in the money sheet; it says what is
 * still owed on it (`leftFils`). A customer's debt paid at once for several jobs is one line, the income; the jobs'
 * payments it was spread into are not lines of their own.
 */

export type Purse = 'cash' | 'card' | 'outside' | 'credit';
export const purseOf = (m: ExpenseMethod): Purse => (m === 'cash' ? 'cash' : m === 'outside' ? 'outside' : m === 'credit' ? 'credit' : 'card');
/** A line money moved by (not an expense taken on credit): the one a day's sum counts. */
export const moved = (e: Pick<LedgerEntry, 'purse'>): boolean => e.purse !== 'credit';

export type LedgerSource = 'payment' | 'income' | 'expense' | 'credit' | 'movement' | 'closing';

export interface LedgerEntry {
  /** Source record id (payment, income, expense, payment of a credit, cash movement or closing). */
  id: string;
  source: LedgerSource;
  /** Sort key: the entry's day, then the moment it was recorded. */
  at: string;
  date: string; // YYYY-MM-DD (Dubai)
  kind: 'in' | 'out';
  purse: Purse;
  /** How it was paid; "credit" — an expense taken on credit (purse "credit": no money moved). */
  method?: ExpenseMethod;
  /** v1.168: paid to the owner straight and written down by himself (`byOwner`) — how he was paid. */
  ownerWay?: ByOwner['way'];
  /** Positive; a refund to a customer is an "out" of its purse. */
  amountFils: number;
  /** "order", "refund", income category, expense category id, "credit_payment", or a cash reason ("collection"…). */
  category: string;
  /** A payment of a credit: the expense it pays off. */
  credit?: { expenseId: string; categoryId: string };
  /** An expense taken on credit: what is still owed on it (v0.58). */
  leftFils?: number;
  /** On credit and paid from the shop's vouchers (v1.127, domain/voucher.ts): when and how much — no money moved, no line of its own. */
  vouchers?: { date: string; fils: number; /** The voucher it was taken from (its payment). */ of?: string }[];
  /** Our money left at a shop, of no purchase yet (v1.127): this payment is a voucher. */
  voucher?: true;
  /** An expense paid in parts: the id its parts share (v0.58). */
  splitId?: string;
  /**
   * On credit and what is paid towards it (v0.61, the user: «тот, кто заплатил в долг, должен отображаться в учёте и в
   * таблице при экспорте»): whom the garage owes — the person who paid for it, else the seller (`owedToOf`).
   */
  owedTo?: string;
  /** The shop it was bought at, when the one owed is another (v1.111, №127 — `shopBeside`). */
  shop?: string;
  /** v1.138: how it was paid is a guess (`Expense.wayAsk`). */
  wayAsk?: true;
  /** v1.163: a transfer in — whether it came to the account (domain/arrival.ts); a word on the line, in no sum. */
  arrived?: Arrived;
  note?: string;
  /** Expenses: where it was bought and the note as typed (`note` shows both, and the positions after them). */
  vendor?: string;
  expenseNote?: string;
  /** An expense's receipt positions (v0.77, domain/paperLines.ts): a list of their own in its sheet and when it is shared. */
  lines?: PaperLine[];
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  receiptMediaId?: string;
  /**
   * Money given to an employee (v1.25): which kind, for which month, whose — the line says it in the screen's language;
   * whether he signed for it (cash without his signature — orange).
   */
  salary?: { paymentId: string; employeeId: string; kind: SalaryPayment['kind']; month: string; signed: boolean };
  /** Day closing: counted cash and the difference. */
  closing?: { actualFils: number; diffFils: number; moved?: ClosingMove[] };
  /**
   * A cash movement of a cancelled operation (its own, or the reversal the old «Отменить запись» left): the book leaves
   * it out, the cash box shows it; it is only deleted — with its operation, the pair at once (services/entries.ts).
   */
  cancelled?: boolean;
  /** Balances after this entry. */
  cashAfter: number;
  cardAfter: number;
}

export interface LedgerInput {
  cashStartFils: number;
  cardStartFils: number;
  payments: Payment[];
  incomes: Income[];
  expenses: Expense[];
  movements: CashMovement[];
  closings: CashClosing[];
  /** What was paid towards expenses taken on credit. */
  creditPayments?: CreditPayment[];
  /** The people and suppliers the credits are owed to (v0.61): the lines name them. */
  owed?: OwedIndex;
  /** The salary payments (v1.25): a salary's expense line says whose and for which month. */
  salaries?: SalaryPayment[];
  orders: Pick<Order, 'id' | 'vehicleId' | 'customerId'>[];
}

export interface PurseTotals {
  inFils: number;
  outFils: number;
}

export interface LedgerResult {
  /** Oldest first, with running balances. */
  entries: LedgerEntry[];
  cash: number;
  card: number;
}

/**
 * The cash the book begins with: once a day was closed, the cash box counts from what was counted — the opening cash is the one that
 * closing started from (changing "Cash Start" later would no longer match the cash in the box); before that — "Cash Start".
 */
export function openingCash(closings: readonly Pick<CashClosing, 'closedAt' | 'openingFils'>[], cashStartFils = 0): { fils: number; locked: boolean } {
  let first: Pick<CashClosing, 'closedAt' | 'openingFils'> | undefined;
  for (const c of closings) if (!first || c.closedAt.localeCompare(first.closedAt) < 0) first = c;
  return first ? { fils: first.openingFils, locked: true } : { fils: cashStartFils, locked: false };
}

/** Day + time of recording: an entry dated earlier than it was typed sorts on its own day. */
const sortKey = (date: string, recordedAt: string) => `${date}T${dubaiTime(recordedAt)}`;
const dubaiTime = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 4 * 3600_000);
  return d.toISOString().slice(11, 23);
};

type Raw = Omit<LedgerEntry, 'cashAfter' | 'cardAfter'>;

/** A moment of the book (`sortKey`) moved by milliseconds — within its day. */
const nudge = (at: string, ms: number) => {
  const next = new Date(Date.parse(`${at}Z`) + ms).toISOString().slice(0, 23);
  return next.slice(0, 10) === at.slice(0, 10) ? next : at;
};

/**
 * A day's cash stands by its count (v1.154.1): what the count held — before it, what it did not — after it, whatever clock it was typed at.
 * So the cash after a count is the cash counted, and a count with nothing after it is the last word of the box — for the book, the day's
 * report, the Excel and the owner's app alike. Until then an expense forgotten yesterday and typed tonight stood after yesterday's count:
 * the day was «not counted», though its count had it. (Cash with no movement of its own — from before the box kept them — stays by its clock.)
 */
function standByCounts(raw: Raw[], movements: readonly CashMovement[], closings: readonly CashClosing[]) {
  if (!closings.length) return;
  const made = new Map([...closings].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).map((c, i) => [c.id, i]));
  const counts = new Map<string, { i: number; line: Raw; before: Raw[]; after: Raw[] }[]>();
  for (const line of raw) if (line.source === 'closing') counts.set(line.date, [...(counts.get(line.date) ?? []), { i: made.get(line.id)!, line, before: [], after: [] }]);
  for (const list of counts.values()) list.sort((a, b) => a.i - b.i);
  // Which count held each line; the box still open — none did.
  const holder = new Map<string, number>();
  for (const m of movements) {
    const at = m.closingId ? made.get(m.closingId) : Infinity;
    const r = entryRefOf(m);
    if (at !== undefined) holder.set(`${r.source} ${r.id}`, at);
  }
  for (const e of raw) {
    const day = e.source !== 'closing' && e.purse === 'cash' ? counts.get(e.date) : undefined;
    const h = day && holder.get(`${e.source} ${e.id}`);
    if (!day || h === undefined) continue;
    const held = day.find((c) => c.i >= h);
    const gone = day.filter((c) => c.i < h).at(-1);
    if (held && e.at > held.line.at) held.before.push(e);
    else if (gone && e.at <= gone.line.at) gone.after.push(e);
  }
  const byAt = (a: Raw, b: Raw) => a.at.localeCompare(b.at);
  for (const c of [...counts.values()].flat()) {
    c.before.sort(byAt).forEach((e, i) => (e.at = nudge(c.line.at, i - c.before.length)));
    c.after.sort(byAt).forEach((e, i) => (e.at = nudge(c.line.at, i + 1)));
  }
}

/** An expense as a line of the book (without the balances after it). */
export function expenseEntry(e: Expense): Omit<LedgerEntry, 'cashAfter' | 'cardAfter'> {
  // The receipt's positions (v0.77): a list in its sheet; the row and the money sheet still read them after the note.
  const paper = paperOf(e);
  return {
    id: e.id,
    source: 'expense',
    at: sortKey(e.date, e.createdAt),
    date: e.date,
    kind: 'out',
    purse: purseOf(e.method),
    method: e.method,
    amountFils: e.amountFils,
    category: e.categoryId,
    note: [e.vendor, expenseNoteLine(e)].filter(Boolean).join(' · ') || undefined,
    vendor: e.vendor || undefined,
    expenseNote: paper.note,
    lines: paper.lines.length ? paper.lines : undefined,
    receiptMediaId: e.receiptMediaId,
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId,
    splitId: e.splitId,
    ...(e.wayAsk ? { wayAsk: true as const } : {}),
  };
}

/** How the owner was paid, by his own word (v1.168) — while the money is still past the cash box. */
export const ownerWayOf = (r: Pick<Payment, 'method' | 'byOwner'>): { ownerWay?: ByOwner['way'] } => (r.byOwner && r.method === 'outside' ? { ownerWay: r.byOwner.way } : {});

/** An income as a line of the book (without the balances after it). */
export function incomeEntry(i: Income): Omit<LedgerEntry, 'cashAfter' | 'cardAfter'> {
  return {
    id: i.id,
    source: 'income',
    at: sortKey(i.date, i.createdAt),
    date: i.date,
    kind: 'in',
    purse: purseOf(i.method),
    method: i.method,
    amountFils: i.amountFils,
    category: i.category,
    note: i.note,
    orderId: i.orderId,
    vehicleId: i.vehicleId,
    customerId: i.customerId,
    ...(i.arrived !== undefined ? { arrived: i.arrived } : {}),
    ...ownerWayOf(i),
  };
}

/** The same, at once: no credit was ever taken (set off by a voucher days later — it was). */
export const voucherAtOnce = (e: LedgerEntry) => !!e.vouchers && e.vouchers.reduce((s, v) => s + (v.date <= e.date ? v.fils : 0), 0) >= e.amountFils;

/** Bought and paid whole from the shop's voucher (v1.127): nothing on credit about it. */
export const fullyFromVoucher = (e: LedgerEntry) => !!e.vouchers && e.vouchers.reduce((s, v) => s + v.fils, 0) >= e.amountFils;

/**
 * A line's note beside whom it is owed to (v0.61): the seller owed is named once — «Al Noor · pads» owed to Al Noor is
 * «pads» under the name; v1.111: also when the seller is called another way now than on the purchase (his old name — no second one).
 */
export function noteBesides(e: Pick<LedgerEntry, 'note' | 'owedTo'> & Partial<Pick<LedgerEntry, 'vendor' | 'shop'>>): string | undefined {
  if (!e.owedTo?.trim() || !e.note) return e.note;
  for (const name of [e.owedTo.trim(), e.shop ? undefined : e.vendor?.trim()]) {
    if (!name) continue;
    if (e.note === name) return undefined;
    if (e.note.startsWith(`${name} · `)) return e.note.slice(name.length + 3) || undefined;
  }
  return e.note;
}

/** A cash movement as a line of the book (without the links of its job and the balances after it). */
export function movementEntry(m: CashMovement): Omit<LedgerEntry, 'cashAfter' | 'cardAfter'> {
  const date = dubaiDate(m.at);
  return {
    id: m.id,
    source: 'movement',
    at: sortKey(date, m.at),
    date,
    kind: m.direction,
    purse: 'cash',
    method: 'cash',
    amountFils: m.amountFils,
    category: m.reason,
    note: m.note,
    orderId: m.orderId,
  };
}

/** What was paid towards an expense taken on credit, as a line of the book (without the balances after it). */
export function creditEntry(c: CreditPayment, e: Expense): Omit<LedgerEntry, 'cashAfter' | 'cardAfter'> {
  return {
    id: c.id,
    source: 'credit',
    at: sortKey(c.date, c.paidAt),
    date: c.date,
    kind: 'out',
    purse: purseOf(c.method),
    method: c.method,
    amountFils: c.amountFils,
    category: 'credit_payment',
    note: [e.vendor, c.note ?? expenseNoteLine(e)].filter(Boolean).join(' · ') || undefined,
    credit: { expenseId: e.id, categoryId: e.categoryId },
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId,
  };
}

/** Our money left at a shop — a voucher (v1.127) — as a line of the book: the money went, by the way it was paid; no purchase yet. */
export function voucherEntry(c: CreditPayment): Omit<LedgerEntry, 'cashAfter' | 'cardAfter'> {
  return { id: c.id, source: 'credit', at: sortKey(c.date, c.paidAt), date: c.date, kind: 'out', purse: purseOf(c.method), method: c.method, amountFils: c.amountFils, category: 'credit_payment', voucher: true, note: c.note };
}

/**
 * The line of the book a cash movement is: the job's payment, the income, the expense or the payment of a credit
 * it came with, else the movement itself (parts bought for cash, cash handed over, a correction).
 */
export function entryRefOf(m: Pick<CashMovement, 'id' | 'paymentId' | 'incomeId' | 'expenseId' | 'creditPaymentId'>): { source: LedgerSource; id: string } {
  if (m.paymentId) return { source: 'payment', id: m.paymentId };
  if (m.incomeId) return { source: 'income', id: m.incomeId };
  if (m.expenseId) return { source: 'expense', id: m.expenseId };
  if (m.creditPaymentId) return { source: 'credit', id: m.creditPaymentId };
  return { source: 'movement', id: m.id };
}

/**
 * The cash box's lines, each with the line of the book it opens as (`entryRefOf`); a movement of a cancelled
 * entry — which the book leaves out — opens as the movement itself.
 */
export function withEntries<T extends { m: CashMovement; after: number }>(lines: T[], entries: LedgerEntry[]): (T & { entry: LedgerEntry })[] {
  const byRef = new Map(entries.map((e) => [`${e.source} ${e.id}`, e]));
  return lines.map((l) => {
    const r = entryRefOf(l.m);
    return { ...l, entry: byRef.get(`${r.source} ${r.id}`) ?? { ...movementEntry(l.m), cancelled: r.source !== 'movement' || undefined, cashAfter: l.after, cardAfter: 0 } };
  });
}

/** Money given to an employee, as its line says it (v1.25). */
export const salaryOf = (p: SalaryPayment): NonNullable<LedgerEntry['salary']> => ({ paymentId: p.id, employeeId: p.employeeId, kind: p.kind, month: p.month, signed: !!p.signatureMediaId });

export function buildLedger(input: LedgerInput): LedgerResult {
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const linkOf = (orderId?: string, vehicleId?: string, customerId?: string) => {
    const o = orderId ? orders.get(orderId) : undefined;
    return { orderId, vehicleId: vehicleId ?? o?.vehicleId, customerId: customerId ?? o?.customerId };
  };
  const raw: Raw[] = [];

  for (const p of input.payments) {
    // Received within a "debt payment": that income is the line (one movement of money, however many jobs).
    if (p.incomeId) continue;
    const date = dubaiDate(p.receivedAt);
    raw.push({
      id: p.id,
      source: 'payment',
      at: sortKey(date, p.receivedAt),
      date,
      kind: p.kind === 'refund' ? 'out' : 'in',
      purse: purseOf(p.method),
      method: p.method,
      amountFils: p.amountFils,
      category: p.kind === 'refund' ? 'refund' : p.kind === 'prepayment' ? 'prepayment' : 'order',
      note: p.reference,
      ...linkOf(p.orderId, undefined, p.customerId),
      ...(p.arrived !== undefined ? { arrived: p.arrived } : {}),
      ...ownerWayOf(p),
    });
  }
  for (const i of input.incomes) {
    if (i.voidedAt) continue;
    raw.push({ ...incomeEntry(i), ...linkOf(i.orderId, i.vehicleId, i.customerId) });
  }
  const expenses = new Map(input.expenses.map((e) => [e.id, e]));
  // What is paid towards each expense taken on credit (its line says what is left).
  const paid = new Map<string, number>();
  const owed = (e: Expense): Pick<LedgerEntry, 'owedTo' | 'shop'> => {
    const to = input.owed ? owedToOf(e, input.owed) : undefined;
    const shop = shopBeside(e, to);
    return { owedTo: to?.name, ...(shop ? { shop } : {}) };
  };
  for (const c of input.creditPayments ?? []) if (!c.voidedAt) paid.set(c.expenseId, (paid.get(c.expenseId) ?? 0) + c.amountFils);
  const taken = new Map<string, { date: string; fils: number; of: string }[]>();
  for (const c of input.creditPayments ?? []) if (c.voucherId && !c.voidedAt) taken.set(c.expenseId, [...(taken.get(c.expenseId) ?? []), { date: c.date, fils: c.amountFils, of: c.voucherId }]);
  const salaries = new Map((input.salaries ?? []).filter((p) => p.expenseId).map((p) => [p.expenseId!, p]));
  for (const e of input.expenses) {
    if (e.voidedAt) continue;
    // On credit (v0.58): a line of its own purse — no money moved; its payments are lines of the money that did.
    // A debt given back to a person (v1.61, «Долги»): the line names him, as it names whom a credit is owed to.
    const left = e.method === 'credit' ? { leftFils: Math.max(0, e.amountFils - (paid.get(e.id) ?? 0)), ...(taken.has(e.id) ? { vouchers: taken.get(e.id) } : {}), ...owed(e) } : e.lenderId ? owed(e) : {};
    // A salary (v1.25): the line says whose and for which month; the note written before («advance 2026-11») is not the manager's.
    const sp = salaries.get(e.id);
    const shown = sp && e.note === machineNote(sp) ? { ...e, note: undefined } : e;
    raw.push({ ...expenseEntry(shown), ...left, ...linkOf(e.orderId, e.vehicleId, e.customerId), ...(sp ? { salary: salaryOf(sp) } : {}) });
  }
  for (const c of input.creditPayments ?? []) {
    if (c.voidedAt) continue;
    if (c.voucher) {
      raw.push({ ...voucherEntry(c), owedTo: (input.owed && owedToOf(c.voucher, input.owed)?.name) || c.voucher.vendor });
      continue;
    }
    const e = expenses.get(c.expenseId);
    // (from a voucher: the money went when the voucher was paid — said on the purchase's line)
    if (!e || c.voucherId) continue;
    raw.push({ ...creditEntry(c, e), ...owed(e), ...linkOf(e.orderId, e.vehicleId, e.customerId) });
  }
  // Cash movements not shown through their payment, income, expense or payment of a credit: parts bought for
  // cash, supplier refunds, handing cash to the owner, corrections. Reversals of cancelled entries are
  // left out together with the entry itself.
  for (const m of input.movements) {
    if (m.paymentId || m.expenseId || m.incomeId || m.creditPaymentId) continue;
    raw.push({ ...movementEntry(m), ...linkOf(m.orderId) });
  }
  for (const c of input.closings) {
    raw.push({
      id: c.id,
      source: 'closing',
      // (yesterday's box counted this morning — v1.153: the last thing of its own day)
      at: dubaiDate(c.closedAt) === c.date ? sortKey(c.date, c.closedAt) : `${c.date}T23:59:59.999`,
      date: c.date,
      kind: c.diffFils < 0 ? 'out' : 'in',
      purse: 'cash',
      amountFils: Math.abs(c.diffFils),
      category: 'closing',
      note: c.comment,
      closing: { actualFils: c.actualFils, diffFils: c.diffFils, ...(c.moved ? { moved: c.moved } : {}) },
    });
  }

  standByCounts(raw, input.movements, input.closings);
  raw.sort((a, b) => a.at.localeCompare(b.at) || (a.source === 'closing' ? 1 : 0) - (b.source === 'closing' ? 1 : 0));
  let cash = input.cashStartFils;
  let card = input.cardStartFils;
  const entries: LedgerEntry[] = raw.map((r) => {
    // A day closing adds its difference, so the balance follows the counted cash. (Not a reset to the
    // counted amount: an entry typed later with an earlier date must still count.)
    if (r.purse === 'cash') cash += r.kind === 'in' ? r.amountFils : -r.amountFils;
    else if (r.purse === 'outside' || r.purse === 'credit') {
      // past the cash box and the card, or no money moved at all: no balance moves
    } else if (r.kind === 'in') card += r.amountFils;
    else if (r.category === 'refund') card -= r.amountFils; // money given back to a customer leaves the card account
    // other card spending: tracked, the card balance stays
    return { ...r, cashAfter: cash, cardAfter: card };
  });
  return { entries, cash, card };
}

/**
 * In / out of each purse over a period (YYYY-MM-DD, inclusive); a closing difference counts as in or out. "credit" —
 * what was taken on credit in it (no money moved).
 */
export function periodTotals(entries: LedgerEntry[], from: string, to: string): Record<Purse, PurseTotals> {
  const t: Record<Purse, PurseTotals> = { cash: { inFils: 0, outFils: 0 }, card: { inFils: 0, outFils: 0 }, outside: { inFils: 0, outFils: 0 }, credit: { inFils: 0, outFils: 0 } };
  for (const e of entries) {
    if (!inRange(e.date, from, to)) continue;
    if (e.kind === 'in') t[e.purse].inFils += e.amountFils;
    else t[e.purse].outFils += e.amountFils;
  }
  return t;
}

/** The cash in the box when the day began (YYYY-MM-DD): after the last cash line before it, the count's difference in it; none — what the book began with. */
export function cashBefore(entries: readonly Pick<LedgerEntry, 'date' | 'purse' | 'cashAfter'>[], cashStartFils: number, day: string): number {
  let start = cashStartFils;
  for (const e of entries) if (e.purse === 'cash' && e.date < day) start = e.cashAfter;
  return start;
}

/**
 * The cash box now and by how much it changed since the day began (v1.164, №38 «Касса в заголовке»): what came and went in cash today, put in
 * and taken out, a count's difference. Cash of an earlier day written down today moved that day, not this one; a card moves nothing.
 */
export function cashToday(book: Pick<LedgerResult, 'entries' | 'cash'> & { cashStartFils: number }, today: string): { nowFils: number; sinceFils: number } {
  return { nowFils: book.cash, sinceFils: book.cash - cashBefore(book.entries, book.cashStartFils, today) };
}

/** A month of the book: what came and went by each way, the cash box at its start and at its end (now — for the month not over). */
export interface BookMonth {
  month: string;
  totals: Record<Purse, PurseTotals>;
  startFils: number;
  endFils: number;
}

/** The months that have operations, the newest first (v1.164); `also` — months to be there with none (this one, the one asked for). */
export function bookMonths(book: Pick<LedgerResult, 'entries'> & { cashStartFils: number }, also: readonly string[] = []): BookMonth[] {
  const lines = new Map<string, LedgerEntry[]>(also.map((m) => [m, []]));
  for (const e of book.entries) {
    const m = e.date.slice(0, 7);
    const had = lines.get(m);
    if (had) had.push(e);
    else lines.set(m, [e]);
  }
  let box = book.cashStartFils;
  return [...lines.keys()]
    .sort()
    .map((month) => {
      const list = lines.get(month)!;
      const startFils = box;
      for (const e of list) if (e.purse === 'cash') box = e.cashAfter;
      return { month, totals: periodTotals(list, `${month}-01`, `${month}-31`), startFils, endFils: box };
    })
    .reverse();
}
