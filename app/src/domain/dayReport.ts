import { dubaiDate } from './dates';
import { debtDueOf, debtSince, orderDue } from './debts';
import { activeInvoice, paidNet } from './invoice';
import { cashBefore, moved, type LedgerEntry } from './ledger';
import type { CashClosing, Customer, Debt, Income, Invoice, Order, OrderItem, Payment } from './types';

/*
 * The day's money for the owner (v1.90; v1.90.1, the user after the first one: «слишком много информации… владелец не будет всё
 * это читать… главная задача — показать движение денег… в хронологическом порядке: в кассе было столько, пришло столько, ушло
 * столько для этого, осталось столько… расход и доход не отдельно, а вместе… детализации — внизу»). One thing first: every money
 * of the day as it went — in and out together, the count among them, the cash in hand after each cash line (the money book's own
 * running cash, domain/ledger.ts) — and what came by each way. Below it the details: the jobs invoiced and the cars handed over,
 * who owes and whom the garage owes, what was bought on credit, what was typed today for an earlier day. No words: the PDF
 * (pdf/dayReport.tsx) and the message (services/dayReport.ts) say it.
 */

/** The ways money moves (a day's «пришло» and «ушло» by them); "credit" — taken on credit, no money moved, apart. */
export type DayWay = 'cash' | 'card' | 'transfer' | 'cheque' | 'outside';
export const DAY_WAYS: readonly DayWay[] = ['cash', 'card', 'transfer', 'cheque', 'outside'];

export interface DayInput {
  /** YYYY-MM-DD (Dubai). */
  day: string;
  /** The whole money book, oldest first, with its running balances (`buildLedger`). */
  entries: LedgerEntry[];
  /** The cash the book began with (the day's start when nothing came before it). */
  cashStartFils: number;
  closings: CashClosing[];
  orders: Order[];
  invoices: Invoice[];
  items: OrderItem[];
  payments: Payment[];
  incomes: Income[];
  debts: Debt[];
  /** Whose each job is: a customer on account owes by its month's term, not by the day signed (v1.136). */
  customers?: ReadonlyMap<string, Pick<Customer, 'type' | 'billing' | 'payDay'>>;
  /** `${source} ${id}` → when the entry was typed (ISO): its time on the day, and the earlier days' entries typed on it. */
  typedAt: ReadonlyMap<string, string>;
  /** Entries with the receiver's signature (a salary, a debt given back to a person). */
  signed: ReadonlySet<string>;
  /** What is owed as the report is made: customers to the garage, the garage on credit. */
  owed: { customersFils: number; customers: number; weFils: number; we: number };
}

/** A line of the day's book, with what the owner asks about it. */
export interface DayEntry {
  e: LedgerEntry;
  /** HH:mm it was typed at ('' — typed on another day). */
  time: string;
  signed: boolean;
  /** A job's payment or refund: its invoice, what is paid on it in all, what is left now. */
  job?: { invoiceFils?: number; invoiceNo?: string; paidFils: number; dueFils: number };
  /** A customer's debt paid at once: the jobs it paid and how much each, the old invoices' part. */
  spread?: { orderId: string; fils: number }[];
  historyFils?: number;
  /**
   * Bought on credit today (v1.93, the owner: «долги, которые появились и были погашены в один день — сохранять историю обеих
   * операций… исключить двойной учёт расходов и искажение кассового баланса»): how much of it was paid off today, what is left now.
   */
  credit?: { paidTodayFils: number; leftFils: number };
  /** A payment of a credit: it pays off one bought today (both are the day's: the purchase owed, then paid). */
  paysToday?: boolean;
}

/**
 * How a job of the day stands: paid; left on debt; let go; settled with the owner; invoiced and the car still here; its invoice
 * cancelled; refused by the customer with money taken before (a prepayment — v1.100.1).
 */
export type DayJobHow = 'paid' | 'debt' | 'waived' | 'owner' | 'waiting' | 'credited' | 'refused';

export interface DayJob {
  order: Order;
  /** The invoice in force (none — not invoiced, or cancelled by a credit note). */
  invoice?: Invoice;
  /** Its papers made today: invoices and credit notes. */
  issued: Invoice[];
  /** The car left today. */
  left: boolean;
  totalFils: number;
  paidFils: number;
  paidTodayFils: number;
  dueFils: number;
  how: DayJobHow;
  /** Left on debt with a signed promise: by when. */
  debtDue?: string;
  /** Let go: what the invoice had and will not come. */
  writtenOffFils: number;
  /** Left on credit today (a promise signed today, v1.93): its sum, what is still owed of the job now — 0, paid off the same day. */
  debtToday?: { fils: number; leftFils: number };
  /** The car left that day: still owed when the day was over, whatever was paid since (v1.171). */
  dayLeftFils: number;
}

export interface DayReport {
  day: string;
  /** Every money of the day as it went — in and out together, the cash count among them (the book's order). Not what was bought on credit: no money moved. */
  moves: DayEntry[];
  /** Taken on credit today (the garage owes it; no money moved). */
  credits: DayEntry[];
  /** Typed today for an earlier day (the report of that day did not have them; the day's opening cash does). */
  late: DayEntry[];
  money: { in: Record<DayWay, number>; out: Record<DayWay, number>; inFils: number; outFils: number; creditFils: number };
  /** The cash box: start + in − out ± the count's difference = end (the book's own running cash). */
  cash: { start: number; inFils: number; outFils: number; handedFils: number; diffFils: number; end: number; closing?: CashClosing; closings: number; /** Not counted that day, counted since: the day of that count (its money is in it — v1.146). */ countedLater?: string; /** v1.153: not counted this day, and no cash moved since the count of this day: that one stands. */ still?: string };
  jobs: DayJob[];
  /**
   * As they stand now and what today did. v1.93: what was taken on credit today and paid off today is said as both (`takenPaidFils`,
   * `takenLeftFils`; the customers' — `newPaidFils`): the purchase owed is no money, its payment is the money that went once.
   */
  debts: { customersFils: number; customers: number; newFils: number; newCount: number; newPaidFils: number; /** Of the new ones — still owed when the day was over (v1.171). */ newLeftFils: number; paidFils: number; weFils: number; we: number; takenFils: number; paidOffFils: number; takenPaidFils: number; takenLeftFils: number };
}

const ref = (e: Pick<LedgerEntry, 'source' | 'id'>) => `${e.source} ${e.id}`;
const zero = (): Record<DayWay, number> => ({ cash: 0, card: 0, transfer: 0, cheque: 0, outside: 0 });
const sum = (list: { e: LedgerEntry }[]) => list.reduce((s, x) => s + x.e.amountFils, 0);

/** The way a line of the book moved its money (a count — the cash box's). */
export const wayOf = (e: Pick<LedgerEntry, 'method'>): DayWay => (e.method && e.method !== 'credit' ? e.method : 'cash');

function group<T>(list: T[], key: (x: T) => string | undefined): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!k) continue;
    const had = by.get(k);
    if (had) had.push(x);
    else by.set(k, [x]);
  }
  return by;
}

export function dayReport(input: DayInput): DayReport {
  const { day } = input;
  const ordersBy = new Map(input.orders.map((o) => [o.id, o]));
  const invoicesOf = group(input.invoices, (i) => i.orderId);
  const itemsOf = group(input.items, (i) => i.orderId);
  const paymentsOf = group(input.payments, (p) => p.orderId);
  const incomes = new Map(input.incomes.map((i) => [i.id, i]));
  const spreadOf = group(
    input.payments.filter((p) => p.incomeId),
    (p) => p.incomeId,
  );
  const dueOf = (o: Order) => orderDue(o, itemsOf.get(o.id) ?? [], invoicesOf.get(o.id) ?? [], paymentsOf.get(o.id) ?? []);

  const typedDay = (e: LedgerEntry) => {
    const at = input.typedAt.get(ref(e));
    return at ? dubaiDate(at) : e.date;
  };
  const enrich = (e: LedgerEntry): DayEntry => {
    const x: DayEntry = { e, time: typedDay(e) === e.date ? e.at.slice(11, 16) : '', signed: input.signed.has(e.id) };
    if (e.source === 'payment' && e.orderId) {
      const o = ordersBy.get(e.orderId);
      const inv = activeInvoice(invoicesOf.get(e.orderId) ?? []);
      if (o) x.job = { invoiceFils: inv?.totalFils, invoiceNo: inv?.number, paidFils: paidNet(paymentsOf.get(o.id) ?? []), dueFils: Math.max(0, dueOf(o)) };
    }
    if (e.source === 'income' && e.category === 'debt') {
      x.spread = (spreadOf.get(e.id) ?? []).map((p) => ({ orderId: p.orderId, fils: p.kind === 'refund' ? -p.amountFils : p.amountFils }));
      const hist = (incomes.get(e.id)?.historyParts ?? []).reduce((s, h) => s + h.amountFils, 0);
      if (hist) x.historyFils = hist;
    }
    return x;
  };

  // ---- the day's money as it went (the book's order: the moment each was typed, the count after what came before it) ----
  const today = input.entries.filter((e) => e.date === day);
  const moves = today.filter(moved).map(enrich);
  const credits = today.filter((e) => e.purse === 'credit').map(enrich);
  // v1.93: a credit bought today and the payments of it today — each its own line, and they know of each other.
  const boughtToday = new Map(credits.map((x) => [x.e.id, x]));
  for (const x of moves) {
    const of = x.e.source === 'credit' ? x.e.credit?.expenseId : undefined;
    const c = of ? boughtToday.get(of) : undefined;
    if (!c) continue;
    x.paysToday = true;
    c.credit = { paidTodayFils: (c.credit?.paidTodayFils ?? 0) + x.e.amountFils, leftFils: 0 };
  }
  for (const c of credits) c.credit = { paidTodayFils: (c.credit?.paidTodayFils ?? 0) + (c.e.vouchers ?? []).reduce((s, v) => s + (v.date === day ? v.fils : 0), 0), leftFils: c.e.leftFils ?? c.e.amountFils };
  const late = input.entries.filter((e) => e.date < day && e.source !== 'closing' && typedDay(e) === day).map(enrich);

  const ins = moves.filter((x) => x.e.source !== 'closing' && x.e.kind === 'in');
  const outs = moves.filter((x) => x.e.source !== 'closing' && x.e.kind === 'out');
  const money = { in: zero(), out: zero(), inFils: sum(ins), outFils: sum(outs), creditFils: sum(credits) };
  for (const x of ins) money.in[wayOf(x.e)] += x.e.amountFils;
  for (const x of outs) money.out[wayOf(x.e)] += x.e.amountFils;

  // ---- the cash box: the book's running cash before the day and after it ----
  const start = cashBefore(input.entries, input.cashStartFils, day);
  let end: number | undefined;
  for (const e of input.entries) if (e.purse === 'cash' && e.date === day) end = e.cashAfter;
  const dayCash = today.filter((e) => e.purse === 'cash');
  const closings = input.closings.filter((c) => c.date === day).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  const box = input.entries.filter((e) => e.purse === 'cash' && e.date <= day);
  const still = !closings.length && box.at(-1)?.source === 'closing' ? box.at(-1)!.date : undefined;
  const cash = {
    start,
    inFils: dayCash.filter((e) => e.source !== 'closing' && e.kind === 'in').reduce((s, e) => s + e.amountFils, 0),
    outFils: dayCash.filter((e) => e.source !== 'closing' && e.kind === 'out').reduce((s, e) => s + e.amountFils, 0),
    handedFils: dayCash.filter((e) => e.source === 'movement' && e.kind === 'out' && e.category === 'collection').reduce((s, e) => s + e.amountFils, 0),
    diffFils: dayCash.filter((e) => e.source === 'closing').reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : -e.amountFils), 0),
    end: end ?? start,
    closing: closings.at(-1),
    closings: closings.length,
    ...(closings.length ? {} : { countedLater: input.closings.map((c) => c.date).filter((d) => d > day).sort()[0] }),
    ...(still ? { still } : {}),
  };

  // ---- the jobs of the day: invoiced (or a credit note), the car left, or let go today ----
  const on = (iso?: string) => !!iso && dubaiDate(iso) === day;
  const jobIds = new Set<string>();
  for (const i of input.invoices) if (on(i.issuedAt)) jobIds.add(i.orderId);
  for (const o of input.orders) if (on(o.deliveredAt) || on(o.waived?.at)) jobIds.add(o.id);
  const jobs: DayJob[] = [];
  for (const id of jobIds) {
    const o = ordersBy.get(id);
    if (!o) continue;
    const invoices = invoicesOf.get(id) ?? [];
    const payments = paymentsOf.get(id) ?? [];
    const invoice = activeInvoice(invoices);
    const issued = invoices.filter((i) => on(i.issuedAt)).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
    // v1.100.1 (the owner's note #97 on the report of 19/12: «это откуда взялось, я этот заказ закрыл как отказ» — №513 as «Paid»,
    // invoice «—», 0.00): a car that left with no invoice, no money and nothing let go (refused, a check for nothing) is no money of
    // the day — not in the owner's report.
    if (!invoice && !issued.length && !payments.length && !o.waived) continue;
    const due = dueOf(o);
    const gone = o.stage === 'delivered' || o.stage === 'closed';
    const how: DayJobHow =
      o.waived?.via === 'owner'
        ? 'owner'
        : o.waived
          ? 'waived'
          : !invoice && issued.some((i) => i.type === 'credit_note')
            ? 'credited'
            : !invoice && o.outcome === 'repair_declined'
              ? 'refused'
              : due <= 0
              ? 'paid'
              : gone
                ? 'debt'
                : 'waiting';
    const promise = input.debts.filter((d) => d.orderId === id && d.status === 'open').sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const debtDue = how === 'debt' ? debtDueOf({ since: debtSince(o, invoice), dueDate: promise?.dueDate }, input.customers?.get(o.customerId)) : undefined;
    // v1.93: left on credit today — said even when it was paid off before the day was out.
    const signedToday = input.debts.filter((d) => d.orderId === id && on(d.signedAt) && d.status !== 'written_off');
    const debtFils = signedToday.reduce((s, d) => s + d.amountFils, 0);
    jobs.push({
      order: o,
      invoice,
      issued,
      left: on(o.deliveredAt),
      totalFils: invoice?.totalFils ?? 0,
      paidFils: paidNet(payments),
      paidTodayFils: paidNet(payments.filter((p) => on(p.receivedAt))),
      dueFils: Math.max(0, due),
      how,
      dayLeftFils: !on(o.deliveredAt) || o.imported?.history || (o.waived && dubaiDate(o.waived.at) <= day) ? 0 : Math.max(0, (invoice?.totalFils ?? paidNet(payments) + due) - paidNet(payments.filter((p) => dubaiDate(p.receivedAt) <= day))),
      ...(debtDue ? { debtDue } : {}),
      writtenOffFils: how === 'waived' && o.waived ? Math.min(o.waived.fils, invoice?.totalFils ?? o.waived.fils) : 0,
      ...(debtFils > 0 && on(o.deliveredAt) ? { debtToday: { fils: debtFils, leftFils: how === 'debt' ? Math.max(0, due) : 0 } } : {}),
    });
  }
  // As the day went: by the paper made today (or the car leaving), the job's number to keep it steady.
  const momentOf = (j: DayJob) => j.issued[0]?.issuedAt ?? j.order.deliveredAt ?? j.order.waived?.at ?? '';
  jobs.sort((a, b) => momentOf(a).localeCompare(momentOf(b)) || a.order.number - b.order.number);

  // ---- debts: as they stand now, and what today did to them ----
  // Left on credit today: a promise signed today, or (one made before v0.20 without it) the car gone owing.
  const leftOnDebt = jobs.filter((j) => j.left && (j.debtToday || j.how === 'debt'));
  const debtIncomes = ins.filter((x) => x.e.source === 'income' && x.e.category === 'debt');
  // A job's payment after its car left (on an earlier day) — a debt paid, as «Платежи» counts it.
  const paidLater = ins.filter((x) => {
    if (x.e.source !== 'payment' || !x.e.orderId || x.e.category !== 'order') return false;
    const o = ordersBy.get(x.e.orderId);
    return !!o?.deliveredAt && dubaiDate(o.deliveredAt) < day;
  });
  const debts = {
    customersFils: input.owed.customersFils,
    customers: input.owed.customers,
    newFils: leftOnDebt.reduce((s, j) => s + (j.debtToday?.fils ?? j.dueFils), 0),
    newCount: leftOnDebt.length,
    newPaidFils: leftOnDebt.reduce((s, j) => s + (j.debtToday ? Math.max(0, j.debtToday.fils - j.debtToday.leftFils) : 0), 0),
    newLeftFils: jobs.reduce((s, j) => s + j.dayLeftFils, 0),
    paidFils: sum(debtIncomes) + sum(paidLater),
    weFils: input.owed.weFils,
    we: input.owed.we,
    takenFils: money.creditFils,
    paidOffFils: outs.filter((x) => x.e.source === 'credit').reduce((s, x) => s + x.e.amountFils, 0),
    takenPaidFils: credits.reduce((s, x) => s + (x.credit?.paidTodayFils ?? 0), 0),
    takenLeftFils: credits.reduce((s, x) => s + (x.credit?.leftFils ?? 0), 0),
  };

  return { day, moves, credits, late, money, cash, jobs, debts };
}

/* ---------- The sheet (v1.146, the owner: «Номер 11 вариант 2», «Номер 12 вариант 1») ---------- */

/** By how much the cash box grew since the morning (went down — minus): the count's difference is in it, as in what is left. */
export const cashSince = (cash: Pick<DayReport['cash'], 'start' | 'end'>): number => cash.end - cash.start;

/**
 * Does today's report still wait to be sent (v1.164, №38: the dot on its sign)? Something of today is in it — money that moved, a purchase on
 * credit, a count that was out — and it did not go yet. `sent` — the days whose report went, as WhatsApp had it, never what was only
 * prepared. Yesterday's is not asked about, nor a morning with nothing yet.
 */
export function reportWaits(entries: readonly Pick<LedgerEntry, 'date' | 'source' | 'amountFils'>[], today: string, sent: readonly (string | undefined)[]): boolean {
  return !sent.includes(today) && entries.some((e) => e.date === today && (e.source !== 'closing' || e.amountFils !== 0));
}

/** What the owner would ask about: a receipt's photo, a signature, the count, the difference's reason, a job let go. */
export type DayCheckKind = 'receipt' | 'sign' | 'count' | 'reason' | 'free';

/** The remarks by kind, in the order they come: «чек, 2 подписи, касса». */
export function tallyChecks(kinds: readonly DayCheckKind[]): { kind: DayCheckKind; n: number }[] {
  const n = new Map<DayCheckKind, number>();
  for (const k of kinds) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n].map(([kind, n]) => ({ kind, n }));
}

/**
 * The message of a day read again (a receipt added, the cash counted) keeps what the manager wrote into it: `was` — the app's own words
 * before, `mine` — as they stand in the field, `now` — the app's words now. Untouched — the new ones; words added at the end stay at the
 * end; changed in the middle — the lines he took out stay out, the lines he wrote come after the new ones.
 */
export function carryWords(was: string, mine: string, now: string): string {
  if (mine === was) return now;
  if (now === was) return mine;
  if (mine.startsWith(was)) return now + mine.slice(was.length);
  const a = was.split('\n');
  const b = mine.split('\n');
  const gone = new Set(a.filter((l) => l.trim() && !b.includes(l)));
  const added = b.filter((l) => l.trim() && !a.includes(l));
  return [...now.split('\n').filter((l) => !gone.has(l)), ...added].join('\n');
}

/** A line of the message begun with `lead` says something after it (the reason the job was let go). */
export function saidAfter(text: string, lead: string): boolean {
  const l = lead.trim();
  return text.split('\n').some((x) => x.trim().startsWith(l) && x.trim().slice(l.length).trim().length > 1);
}
