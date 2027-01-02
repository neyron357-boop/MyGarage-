import { dubaiDate, shiftDay } from './dates';
import { advanceNumbers, IN_LINES, isAdvance, mayBeAdvance, OUT_LINES, type FinOp, type FlowLine, type MoneyTagLike } from './finance';

/*
 * What the owner reads (v1.96): from the operations of the book (domain/finance.ts) —
 * - the owner's advances: each with its number, what was paid from it by confirmed links, what went back to him, what is
 *   left, day by day; next to it — and only next to it, under its own name — a FIFO estimate of what the unlinked spending
 *   of the box may have used of it (an estimate, never proof);
 * - the cash box day by day: opening, money in by line, money out by line, corrections, closing; the counts of the day and
 *   their difference; every operation with the balance after it; days without cash merged into one row;
 * - the counts (reconciliation): expected, counted, difference, status — a difference is never dropped;
 * - the credit: what was bought on credit, what was repaid, what is still owed at the end of the period (never the total
 *   bought);
 * - the summary of a period: the cash equation (opening + in − out ± corrections = closing), the owner's money, the money
 *   the owner took or paid himself, the bank, the spending by category (credit counted once, when bought), what is not
 *   confirmed, what has no receipt — and «fully reconciled» only when the cash was counted after the last operation, every
 *   difference is explained and nothing waits for confirmation.
 * Money is integer fils. Pure.
 */

export interface Period {
  from: string;
  to: string;
}

/* ---------------- Advances ---------------- */

export interface AdvanceLink {
  op: FinOp;
  fils: number;
  kind: 'spent' | 'returned';
}

export interface AdvanceDay {
  date: string;
  inFils: number;
  spentFils: number;
  returnedFils: number;
  /** What is left of the advance at the end of the day. */
  afterFils: number;
}

export interface Advance {
  op: FinOp;
  key: string;
  /** ADV-YYMMDD-XXXX */
  no: string;
  amountFils: number;
  /** Confirmed as the owner's money (else only proposed: an income of the owner's category before he confirmed it). */
  confirmed: boolean;
  from?: string;
  to?: string;
  purpose?: string;
  links: AdvanceLink[];
  spentFils: number;
  returnedFils: number;
  balanceFils: number;
  /** (spent + returned) / amount, basis points. */
  usedBp: number;
  status: 'open' | 'used' | 'over' | 'unconfirmed';
  days: AdvanceDay[];
  /** FIFO — an estimate of what unlinked money out may have used of it: never proof, always named so. */
  estimate: { fils: number; items: { op: FinOp; fils: number }[] };
  /** Linked spending without a receipt. */
  noReceipt: number;
}

type Lot = { key: string; left: number; advance: boolean };

/**
 * FIFO estimate: money in a purse goes out in the order it came in. Explicit links come first — the linked part of an
 * advance is set aside and never estimated; the rest of each advance is a lot like any other money that came in (the
 * opening, customers, other), and the unlinked part of each money out takes the oldest lots first.
 */
export function fifoEstimate(ops: FinOp[], start: { cash: number; bank: number }): Map<string, Advance['estimate']> {
  const out = new Map<string, Advance['estimate']>();
  const reserved = new Map<string, number>();
  for (const o of ops) for (const f of o.funds) reserved.set(f.adv, (reserved.get(f.adv) ?? 0) + f.fils);
  for (const purse of ['cash', 'bank'] as const) {
    const lots: Lot[] = [{ key: '', left: Math.max(0, start[purse]), advance: false }];
    let first = 0;
    for (const o of ops) {
      const e = purse === 'cash' ? o.cash : o.bank;
      if (e > 0) {
        const adv = isAdvance(o);
        lots.push({ key: o.key, left: adv ? Math.max(0, e - (reserved.get(o.key) ?? 0)) : e, advance: adv });
        continue;
      }
      if (e >= 0) continue;
      let need = -e - o.funds.reduce((s, f) => s + f.fils, 0);
      while (need > 0 && first < lots.length) {
        const lot = lots[first];
        if (lot.left <= 0) {
          first++;
          continue;
        }
        const take = Math.min(need, lot.left);
        lot.left -= take;
        need -= take;
        if (lot.advance) {
          let est = out.get(lot.key);
          if (!est) out.set(lot.key, (est = { fils: 0, items: [] }));
          est.fils += take;
          est.items.push({ op: o, fils: take });
        }
      }
    }
  }
  return out;
}

export function advancesOf(ops: FinOp[], tags: Map<string, MoneyTagLike>, start: { cash: number; bank: number }): Advance[] {
  const list = ops.filter((o) => isAdvance(o) || mayBeAdvance(o));
  const numbers = advanceNumbers(list);
  const byKey = new Map(list.map((o) => [o.key, o]));
  const links = new Map<string, AdvanceLink[]>();
  for (const o of ops) {
    for (const f of o.funds) {
      if (!byKey.has(f.adv)) continue;
      const l = links.get(f.adv) ?? [];
      l.push({ op: o, fils: f.fils, kind: o.type === 'cash_returned_to_owner' ? 'returned' : 'spent' });
      links.set(f.adv, l);
    }
  }
  const estimates = fifoEstimate(ops, start);
  return list.map((o) => {
    const ls = links.get(o.key) ?? [];
    const spent = ls.filter((l) => l.kind === 'spent').reduce((s, l) => s + l.fils, 0);
    const returned = ls.filter((l) => l.kind === 'returned').reduce((s, l) => s + l.fils, 0);
    const balance = o.amountFils - spent - returned;
    const confirmed = isAdvance(o);
    const days: AdvanceDay[] = [{ date: o.date, inFils: o.amountFils, spentFils: 0, returnedFils: 0, afterFils: o.amountFils }];
    let left = o.amountFils;
    for (const l of ls) {
      let d = days[days.length - 1];
      if (d.date !== l.op.date) days.push((d = { date: l.op.date, inFils: 0, spentFils: 0, returnedFils: 0, afterFils: left }));
      if (l.kind === 'spent') d.spentFils += l.fils;
      else d.returnedFils += l.fils;
      left -= l.fils;
      d.afterFils = left;
    }
    const tag = tags.get(o.key)?.advance;
    return {
      op: o,
      key: o.key,
      no: numbers.get(o.key) ?? '',
      amountFils: o.amountFils,
      confirmed,
      from: tag?.from || o.counterparty,
      to: tag?.to || undefined,
      purpose: tag?.purpose || undefined,
      links: ls,
      spentFils: spent,
      returnedFils: returned,
      balanceFils: balance,
      usedBp: o.amountFils > 0 ? Math.round(((spent + returned) * 10000) / o.amountFils) : 0,
      status: !confirmed ? 'unconfirmed' : balance < 0 ? 'over' : balance === 0 ? 'used' : 'open',
      days,
      estimate: estimates.get(o.key) ?? { fils: 0, items: [] },
      noReceipt: ls.filter((l) => l.kind === 'spent' && needsReceipt(l.op) && !l.op.receipt).length,
    };
  });
}

/** What of an operation is not yet linked to an advance (only money out an advance may pay). */
export const unlinkedFils = (o: FinOp) => Math.max(0, o.amountFils - o.funds.reduce((s, f) => s + f.fils, 0));

/* ---------------- Receipts ---------------- */

/** Money out that should have a paper: an expense, a purchase on credit, what the owner paid himself (not a salary — it is signed). */
export const needsReceipt = (o: FinOp) => (o.type === 'operating_expense' || o.type === 'credit_purchase' || o.type === 'owner_direct_payment') && !o.entry?.salary && o.amountFils > 0;

/* ---------------- The cash box, day by day ---------------- */

/**
 * v1.169 (№16, the owner: «это откуда взялось непонятно»): what the cash was put right by in a period, by day — each count that found a
 * difference and each correction by hand. Together — `adjustFils` + `countDiffFils` of the summary.
 */
export function cashFixes(flow: { days: DayFlow[] }): { op: FinOp; date: string; fils: number }[] {
  return flow.days.flatMap((d) => d.ops.filter((x) => x.op.cash && ['adjust', 'count'].includes(x.op.line ?? (x.op.count ? 'count' : 'adjust'))).map((x) => ({ op: x.op, date: d.date, fils: x.op.cash })));
}

export type CountStatus = 'reconciled' | 'shortage' | 'surplus' | 'explain' | 'not_counted';

export interface CountRow {
  op: FinOp;
  expectedFils: number;
  actualFils: number;
  diffFils: number;
  status: Exclude<CountStatus, 'not_counted'>;
  why?: string;
  /** Cash operations recorded after the count on its day. */
  later: number;
}

export interface FlowOp {
  op: FinOp;
  /** The cash after it. */
  afterFils: number;
}

export interface DayFlow {
  date: string;
  openingFils: number;
  /** Positive amounts by line; `adjust` and `count` — signed. */
  lines: Record<FlowLine, number>;
  receivedFils: number;
  spentFils: number;
  /**
   * Corrections of the cash: a person's (`lines.adjust`) and the differences of counts made before the day's last count (the box
   * was recounted the same day — the first difference is already in the cash). Signed.
   */
  adjustFils: number;
  /** The count after the day's last cash operation — the day's «Actual» and «Difference». */
  final?: CountRow;
  /** Its difference (0 with no such count). */
  diffFils: number;
  /**
   * The day's «Closing»: what the records say should be in the box at the end — opening + received − spent + corrections,
   * before the final count's difference.
   */
  expectedFils: number;
  /** The cash the next day opens with: `expectedFils` + `diffFils` (the actual count, when counted at the end). */
  closingFils: number;
  counts: CountRow[];
  status: CountStatus;
  ops: FlowOp[];
  /** The lowest the cash went that day, when below zero. */
  lowFils?: number;
  /** Operations whose time of day is not known (recorded on another day). */
  untimed: number;
}

export type FlowRow = { kind: 'day'; day: DayFlow } | { kind: 'quiet'; from: string; to: string; days: number; balanceFils: number };

export interface CashFlow {
  openingFils: number;
  closingFils: number;
  days: DayFlow[];
  rows: FlowRow[];
  lines: Record<FlowLine, number>;
  receivedFils: number;
  spentFils: number;
  /** Corrections of the days (see `DayFlow.adjustFils`). */
  adjustFils: number;
  /** The days' final counts' differences. */
  diffFils: number;
}

const zeroLines = (): Record<FlowLine, number> => ({
  owner: 0,
  customers: 0,
  other_in: 0,
  transfer_in: 0,
  parts: 0,
  staff: 0,
  workshop: 0,
  credit_repay: 0,
  returned: 0,
  refunds: 0,
  transfer_out: 0,
  adjust: 0,
  count: 0,
});

/** The count status of a day count: a difference without words is never «reconciled». */
export function countStatusOf(diffFils: number, why?: string): CountRow['status'] {
  if (diffFils === 0) return 'reconciled';
  if (!why?.trim()) return 'explain';
  return diffFils < 0 ? 'shortage' : 'surplus';
}

/** The cash after every operation of the book, in its order (from the cash the book started with). */
export function cashAfter(ops: FinOp[], startFils: number): Map<string, number> {
  const out = new Map<string, number>();
  let cash = startFils;
  for (const o of ops) {
    cash += o.cash;
    out.set(o.key, cash);
  }
  return out;
}

export function cashFlow(ops: FinOp[], startFils: number, period: Period, today: string): CashFlow {
  let cash = startFils;
  const byDay = new Map<string, FinOp[]>();
  for (const o of ops) {
    if (o.holder !== 'cash_box') continue;
    if (o.date < period.from) {
      cash += o.cash;
      continue;
    }
    if (o.date > period.to) continue;
    byDay.set(o.date, [...(byDay.get(o.date) ?? []), o]);
  }
  const openingFils = cash;
  const last = [...byDay.keys()].sort().pop() ?? period.from;
  const end = [period.to < today ? period.to : today, last].sort().pop()!;
  const days: DayFlow[] = [];
  const rows: FlowRow[] = [];
  const total = zeroLines();
  for (let d = period.from; d <= end; d = shiftDay(d, 1)) {
    const list = byDay.get(d);
    if (!list?.length) {
      const prev = rows[rows.length - 1];
      if (prev?.kind === 'quiet' && prev.to === shiftDay(d, -1)) {
        prev.to = d;
        prev.days++;
      } else rows.push({ kind: 'quiet', from: d, to: d, days: 1, balanceFils: cash });
      continue;
    }
    const lines = zeroLines();
    const opening = cash;
    let low = Infinity;
    const flowOps: FlowOp[] = list.map((o) => {
      cash += o.cash;
      low = Math.min(low, cash);
      const line = o.line ?? (o.count ? 'count' : 'adjust');
      if (line === 'adjust' || line === 'count') lines[line] += o.cash;
      else if (IN_LINES.includes(line)) lines[line] += o.cash;
      else lines[line] -= o.cash;
      return { op: o, afterFils: cash };
    });
    const counts: CountRow[] = [];
    flowOps.forEach((f, i) => {
      const c = f.op.count;
      if (!c) return;
      counts.push({ op: f.op, expectedFils: c.expectedFils, actualFils: c.actualFils, diffFils: c.diffFils, status: countStatusOf(c.diffFils, c.why), why: c.why, later: flowOps.slice(i + 1).filter((x) => !x.op.count).length });
    });
    const receivedFils = IN_LINES.reduce((s, l) => s + lines[l], 0);
    const spentFils = OUT_LINES.reduce((s, l) => s + lines[l], 0);
    for (const l of Object.keys(lines) as FlowLine[]) total[l] += lines[l];
    const status: CountStatus = !counts.length ? 'not_counted' : counts.some((c) => c.status === 'explain') ? 'explain' : counts[counts.length - 1].status;
    const lastCount = counts[counts.length - 1];
    const final = lastCount && lastCount.later === 0 ? lastCount : undefined;
    const diffFils = final?.diffFils ?? 0;
    const day: DayFlow = {
      date: d,
      openingFils: opening,
      lines,
      receivedFils,
      spentFils,
      adjustFils: lines.adjust + lines.count - diffFils,
      final,
      diffFils,
      expectedFils: cash - diffFils,
      closingFils: cash,
      counts,
      status,
      ops: flowOps,
      lowFils: low < 0 ? low : undefined,
      untimed: list.filter((o) => !o.time && !o.count).length,
    };
    days.push(day);
    rows.push({ kind: 'day', day });
  }
  return {
    openingFils,
    closingFils: cash,
    days,
    rows,
    lines: total,
    receivedFils: IN_LINES.reduce((s, l) => s + total[l], 0),
    spentFils: OUT_LINES.reduce((s, l) => s + total[l], 0),
    adjustFils: days.reduce((s, d) => s + d.adjustFils, 0),
    diffFils: days.reduce((s, d) => s + d.diffFils, 0),
  };
}

/* ---------------- Credit ---------------- */

export interface Creditor {
  name: string;
  /** Bought on credit up to the end of the period. */
  takenFils: number;
  /** Repaid up to the end of the period. */
  repaidFils: number;
  /** Owed at the end of the period. */
  leftFils: number;
  /** In the period. */
  ops: FinOp[];
}

export interface CreditView {
  /** Bought on credit in the period / repaid in it. */
  takenFils: number;
  repaidFils: number;
  /** Still owed at the end of the period — what was bought up to then minus what was repaid on it up to then. */
  outstandingFils: number;
  /** Debts paid back that the app never held as credit («Долги» to a person). */
  unheldFils: number;
  creditors: Creditor[];
  ops: FinOp[];
}

/** A payment whose purchase is counted apart — a repayment of one in the list; our money left at a shop (v1.127): counted when it is spent. */
export const countedApart = (o: FinOp, bought: ReadonlySet<string>): boolean => !!o.entry?.voucher || (o.type === 'credit_repayment' && !!o.entry?.credit && bought.has(o.entry.credit.expenseId));

export function creditView(ops: FinOp[], period: Period): CreditView {
  const purchases = new Map<string, FinOp>();
  for (const o of ops) if (o.type === 'credit_purchase' && o.date <= period.to) purchases.set(o.id, o);
  const repaid = new Map<string, number>();
  const creditors = new Map<string, Creditor>();
  const creditor = (name: string) => {
    let c = creditors.get(name);
    if (!c) creditors.set(name, (c = { name, takenFils: 0, repaidFils: 0, leftFils: 0, ops: [] }));
    return c;
  };
  const view: CreditView = { takenFils: 0, repaidFils: 0, outstandingFils: 0, unheldFils: 0, creditors: [], ops: [] };
  const inPeriod = (o: FinOp) => o.date >= period.from && o.date <= period.to;
  for (const o of ops) {
    if (o.date > period.to) continue;
    if (o.type === 'credit_purchase') {
      const c = creditor(o.counterparty || '');
      c.takenFils += o.amountFils;
      // (from a voucher: the money was said when it went — here only that nothing more is owed for it)
      const used = (o.entry?.vouchers ?? []).reduce((s, x) => s + (x.date <= period.to ? x.fils : 0), 0);
      if (used) repaid.set(o.id, (repaid.get(o.id) ?? 0) + used);
      if (inPeriod(o)) {
        view.takenFils += o.amountFils;
        c.ops.push(o);
        view.ops.push(o);
      }
    } else if (o.type === 'credit_repayment') {
      const expenseId = o.entry?.credit?.expenseId;
      const p = expenseId ? purchases.get(expenseId) : undefined;
      const c = creditor(p?.counterparty || o.counterparty || '');
      c.repaidFils += o.amountFils;
      if (p) repaid.set(p.id, (repaid.get(p.id) ?? 0) + o.amountFils);
      if (inPeriod(o)) {
        view.repaidFils += o.amountFils;
        if (!p && !o.entry?.voucher) view.unheldFils += o.amountFils;
        c.ops.push(o);
        view.ops.push(o);
      }
    }
  }
  for (const p of purchases.values()) {
    const left = Math.max(0, p.amountFils - (repaid.get(p.id) ?? 0));
    view.outstandingFils += left;
    creditor(p.counterparty || '').leftFils += left;
  }
  view.creditors = [...creditors.values()].filter((c) => c.leftFils > 0 || c.ops.length).sort((a, b) => b.leftFils - a.leftFils || b.takenFils - a.takenFils || a.name.localeCompare(b.name));
  return view;
}

/* ---------------- The summary ---------------- */

export type Fact =
  | { k: 'start'; openingFils: number }
  | { k: 'owner'; cashFils: number; bankFils: number; count: number }
  | { k: 'ownerUnconfirmed'; fils: number; count: number }
  | { k: 'customers'; cashFils: number; bankFils: number }
  | { k: 'otherIn'; fils: number }
  | { k: 'spent'; fils: number; count: number }
  | { k: 'returned'; fils: number }
  | { k: 'toBank'; fils: number }
  | { k: 'adjust'; fils: number }
  /** Differences found at counts before the period's final one (already in the cash). */
  | { k: 'earlierCounts'; fils: number }
  /** What the records say should be in the box before the final count — said when the count found a difference. */
  | { k: 'expected'; fils: number }
  | { k: 'left'; fils: number }
  | { k: 'counted'; date: string; time?: string; diffFils: number; status: CountRow['status']; later: number; why?: string }
  | { k: 'notCounted' }
  | { k: 'unexplained'; fils: number; count: number }
  | { k: 'negative'; date: string; lowFils: number }
  | { k: 'noReceipt'; count: number; fils: number }
  | { k: 'credit'; outstandingFils: number; takenFils: number; repaidFils: number }
  | { k: 'ownerDirect'; collectedFils: number; paidFils: number }
  | { k: 'proposals'; count: number }
  | { k: 'reconciled' }
  | { k: 'notReconciled'; why: NotReconciled[] };

/** Why a period is not fully reconciled — each said in the report. */
export type NotReconciled = 'not_counted' | 'counted_before_end' | 'unexplained' | 'proposals';

/**
 * What the owner reads of the summary (v1.97, the manager: «в отчётах есть места, слова, блоки, которые могут вызвать вопросы…
 * максимально прозрачно и легко для понимания»): the money — where it came from, where it went, what is left, the count and its
 * reason, credit, the owner's own money. What waits for the manager (a type to confirm, a receipt to attach, a reason to give, the
 * book cash below zero) is his to fix before he sends — said on his screen, not in the owner's documents.
 */
export const OWNER_FACTS: ReadonlySet<Fact['k']> = new Set(['start', 'owner', 'customers', 'otherIn', 'spent', 'returned', 'toBank', 'adjust', 'earlierCounts', 'expected', 'counted', 'notCounted', 'left', 'credit', 'ownerDirect']);

export interface Summary {
  openingFils: number;
  ownerCashFils: number;
  ownerBankFils: number;
  customerCashFils: number;
  otherCashFils: number;
  /** Money out of the cash box but what was handed back to the owner or moved to the bank (neither is spending). */
  spentFils: number;
  returnedFils: number;
  /** Cash moved to the garage's bank (an internal transfer). */
  toBankFils: number;
  /** Corrections of the cash (a person's, and differences of counts made before a day's last count). */
  adjustFils: number;
  /** The cash at the end of the period (after every count): what the next period opens with. */
  closingFils: number;
  outstandingCreditFils: number;
  /** The differences the days' last counts found (+ more cash than the book, − less): `DayFlow.diffFils` added up. */
  countDiffFils: number;
  /** The count after the period's last cash operation: «Actual cash» and «Difference». */
  finalCount?: CountRow;
  /** Differences of the days' counts before the final one (the WhatsApp text's «Earlier count differences»). */
  earlierCountFils: number;
  /**
   * «Closing cash» of the report: what the records say should be in the box at the end, before the final count's difference —
   * opening + received − spent − returned − to the bank + corrections + earlier counts' differences.
   */
  expectedFils: number;
  /** Differences no one explained (their sizes added up). */
  unexplainedFils: number;
  lastCount?: CountRow;
  /** Counted after the last cash operation of the period. */
  countedAtEnd: boolean;
  /**
   * Fully reconciled — and only then: the cash was counted after the last cash operation, every difference is explained,
   * and no operation waits for its type (v1.97: the owner's advances no longer ask what paid each payment).
   */
  fullyReconciled: boolean;
  notReconciled: NotReconciled[];
  /** Customers' money of the period by where it went: the cash box, the bank, the owner's hands. */
  customers: { cashFils: number; bankFils: number; ownerFils: number };
  ownerDirect: { collectedFils: number; paidFils: number };
  bank: { inFils: number; outFils: number };
  /** Waiting for a person: a proposed type. */
  proposals: FinOp[];
  noReceipt: FinOp[];
  negative: { date: string; lowFils: number }[];
  /** Money out of the cash box or bank that an open owner advance of the same holder could have paid, not linked to one. */
  unlinked: FinOp[];
  facts: Fact[];
}

export interface CategorySpend {
  /** An expense category id; '' — money out without one (an old cash movement). */
  id: string;
  code?: string;
  fils: number;
  count: number;
}

/**
 * An expense of the report's lists (the screen, the PDF's «Detailed expenses», the workbook's «Expense Details»): money spent,
 * whoever paid it — from the cash box, the bank or the owner's own pocket, bought on credit, credit repaid, refunds. Not
 * cash handed back to the owner, money moved to the bank, corrections and counts: none of them is spending.
 */
export const isExpenseOp = (o: FinOp) => o.kind === 'out' && o.type !== 'cash_adjustment' && o.type !== 'internal_transfer' && o.type !== 'cash_returned_to_owner';

/**
 * The total of a list of expenses with credit counted once: a repayment of a purchase on credit that is in the list too is not
 * added again (`repeatFils` — how much was left out). With purchases on credit out of the list (the cash only) the repayments
 * count: they are the cash that went.
 */
export function expenseTotal(list: FinOp[]): { fils: number; repeatFils: number } {
  const bought = new Set(list.filter((o) => o.type === 'credit_purchase').map((o) => o.id));
  let fils = 0;
  let repeatFils = 0;
  for (const o of list) {
    if (countedApart(o, bought)) repeatFils += o.amountFils;
    else fils += o.amountFils;
  }
  return { fils, repeatFils };
}

/**
 * The list's total by who paid (v1.97 — «Total expenses 2,080» beside «Total cash spent 1,080» and «not added twice: 400» read as
 * three different sums): from the cash box, by card or bank, by the owner himself, bought on credit — they add up to
 * `expenseTotal().fils`; `repaidFils` — what of the credit bought here was already paid back (in none of the four again).
 */
export function expenseSplit(list: FinOp[]): { boxFils: number; bankFils: number; ownerFils: number; creditFils: number; repaidFils: number } {
  const bought = new Set(list.filter((o) => o.type === 'credit_purchase').map((o) => o.id));
  const out = { boxFils: 0, bankFils: 0, ownerFils: 0, creditFils: 0, repaidFils: 0 };
  for (const o of list) {
    if (countedApart(o, bought)) out.repaidFils += o.amountFils;
    else if (o.holder === 'cash_box') out.boxFils += o.amountFils;
    else if (o.holder === 'bank') out.bankFils += o.amountFils;
    else if (o.holder === 'owner') out.ownerFils += o.amountFils;
    else out.creditFils += o.amountFils;
  }
  return out;
}

/** What the garage spent on, whoever paid — bought on credit counted once (when bought), repaid not again. */
export function spendByCategory(ops: FinOp[], period: Period): CategorySpend[] {
  const map = new Map<string, CategorySpend>();
  for (const o of ops) {
    if (o.date < period.from || o.date > period.to) continue;
    if (o.type !== 'operating_expense' && o.type !== 'credit_purchase' && !(o.type === 'owner_direct_payment' && o.source !== 'payment')) continue;
    const id = o.categoryId ?? '';
    const c = map.get(id) ?? { id, code: o.categoryCode, fils: 0, count: 0 };
    c.fils += o.amountFils;
    c.count++;
    map.set(id, c);
  }
  return [...map.values()].sort((a, b) => b.fils - a.fils || a.id.localeCompare(b.id));
}

export interface FinanceReport {
  period: Period;
  /** The period's operations, oldest first. */
  ops: FinOp[];
  /** The cash after each operation of the book (by key). */
  after: Map<string, number>;
  flow: CashFlow;
  /** Advances of the period, and older ones still open or linked to in it. */
  advances: Advance[];
  credit: CreditView;
  counts: CountRow[];
  spend: CategorySpend[];
  summary: Summary;
  /** The one advance the report is about, when asked so. */
  advance?: Advance;
}

export interface FinanceReportInput {
  /** Every operation of the book, oldest first (domain/finance.ts `financeOps`). */
  ops: FinOp[];
  tags: Map<string, MoneyTagLike>;
  cashStartFils: number;
  cardStartFils: number;
  today: string;
}

export function financeReport(input: FinanceReportInput, asked: Period & { advance?: string }): FinanceReport {
  const all = input.ops;
  const allAdvances = advancesOf(all, input.tags, { cash: input.cashStartFils, bank: input.cardStartFils });
  const advance = asked.advance ? allAdvances.find((a) => a.key === asked.advance) : undefined;
  // About one advance: from its day to the last money linked to it (or today).
  const period: Period = advance
    ? { from: advance.op.date, to: [advance.op.date, ...advance.links.map((l) => l.op.date), ...advance.estimate.items.map((i) => i.op.date)].sort().pop()! }
    : { from: asked.from, to: asked.to };
  const inPeriod = (o: FinOp) => o.date >= period.from && o.date <= period.to;
  const ops = all.filter(inPeriod);
  const after = cashAfter(all, input.cashStartFils);
  const flow = cashFlow(all, input.cashStartFils, period, input.today);
  const credit = creditView(all, period);
  const counts = flow.days.flatMap((d) => d.counts);
  const advances = advance
    ? [advance]
    : allAdvances.filter((a) => inPeriod(a.op) || (a.op.date < period.from && (a.status === 'open' || a.status === 'over' || a.links.some((l) => inPeriod(l.op)) || a.estimate.items.some((i) => inPeriod(i.op)))));

  const sum = (list: FinOp[], f: (o: FinOp) => number) => list.reduce((s, o) => s + f(o), 0);
  const customerOps = ops.filter((o) => o.type === 'customer_payment' || o.type === 'customer_deposit' || (o.type === 'owner_direct_collection' && (o.source === 'owner_took' || !!o.orderId || !!o.customerId)));
  const proposals = ops.filter((o) => !!o.proposal);
  const noReceipt = ops.filter((o) => needsReceipt(o) && !o.receipt);
  // Money out that an owner advance could have paid and no one said which: a confirmed advance of the same holder, received
  // by then, with money left in it. Money out where no advance could have paid it (a card expense when only cash was given,
  // after the advances were used up) is not asked about.
  const openAdvances = allAdvances.filter((a) => a.confirmed && a.balanceFils > 0);
  const couldPay = (o: FinOp) => openAdvances.some((a) => a.op.holder === o.holder && a.op.date <= o.date);
  const unlinked = ops.filter((o) => o.kind === 'out' && (o.holder === 'cash_box' || o.holder === 'bank') && o.type !== 'cash_adjustment' && o.type !== 'internal_transfer' && unlinkedFils(o) > 0 && couldPay(o));
  const lastCashOp = [...ops].reverse().find((o) => o.holder === 'cash_box');
  const lastCount = counts[counts.length - 1];
  const countedAtEnd = !!lastCount && !!lastCashOp && lastCashOp.key === lastCount.op.key;
  const explain = counts.filter((c) => c.status === 'explain');
  const negative = flow.days.filter((d) => d.lowFils !== undefined).map((d) => ({ date: d.date, lowFils: d.lowFils! }));
  const unconfirmedOwner = ops.filter(mayBeAdvance);
  const notReconciled: NotReconciled[] = [];
  if (!lastCount) notReconciled.push('not_counted');
  else if (!countedAtEnd) notReconciled.push('counted_before_end');
  if (explain.length) notReconciled.push('unexplained');
  if (proposals.length) notReconciled.push('proposals');
  const fullyReconciled = !notReconciled.length;

  const summary: Summary = {
    openingFils: flow.openingFils,
    ownerCashFils: flow.lines.owner,
    ownerBankFils: sum(ops.filter((o) => o.type === 'owner_bank_advance'), (o) => o.amountFils),
    customerCashFils: flow.lines.customers,
    otherCashFils: flow.lines.other_in + flow.lines.transfer_in,
    spentFils: flow.spentFils - flow.lines.returned - flow.lines.transfer_out,
    returnedFils: flow.lines.returned,
    toBankFils: flow.lines.transfer_out,
    adjustFils: flow.adjustFils,
    closingFils: flow.closingFils,
    outstandingCreditFils: credit.outstandingFils,
    countDiffFils: flow.diffFils,
    finalCount: countedAtEnd ? lastCount : undefined,
    earlierCountFils: flow.diffFils - (countedAtEnd ? lastCount.diffFils : 0),
    expectedFils: flow.closingFils - (countedAtEnd ? lastCount.diffFils : 0),
    unexplainedFils: explain.reduce((s, c) => s + Math.abs(c.diffFils), 0),
    lastCount,
    countedAtEnd,
    fullyReconciled,
    notReconciled,
    customers: {
      cashFils: sum(customerOps.filter((o) => o.holder === 'cash_box'), (o) => o.amountFils),
      bankFils: sum(customerOps.filter((o) => o.holder === 'bank'), (o) => o.amountFils),
      ownerFils: sum(customerOps.filter((o) => o.holder === 'owner'), (o) => o.amountFils),
    },
    ownerDirect: {
      collectedFils: sum(ops.filter((o) => o.type === 'owner_direct_collection'), (o) => o.amountFils),
      paidFils: sum(ops.filter((o) => o.type === 'owner_direct_payment' || (o.type === 'credit_repayment' && o.holder === 'owner')), (o) => o.amountFils),
    },
    bank: { inFils: sum(ops.filter((o) => o.bank > 0), (o) => o.bank), outFils: sum(ops.filter((o) => o.bank < 0), (o) => -o.bank) },
    proposals,
    noReceipt,
    negative,
    unlinked,
    facts: [],
  };
  const f = summary.facts;
  f.push({ k: 'start', openingFils: summary.openingFils });
  if (summary.ownerCashFils || summary.ownerBankFils) f.push({ k: 'owner', cashFils: summary.ownerCashFils, bankFils: summary.ownerBankFils, count: ops.filter(isAdvance).length });
  if (unconfirmedOwner.length) f.push({ k: 'ownerUnconfirmed', fils: sum(unconfirmedOwner, (o) => o.amountFils), count: unconfirmedOwner.length });
  f.push({ k: 'customers', cashFils: summary.customerCashFils, bankFils: summary.customers.bankFils });
  if (summary.otherCashFils) f.push({ k: 'otherIn', fils: summary.otherCashFils });
  f.push({ k: 'spent', fils: summary.spentFils, count: flow.days.reduce((n, d) => n + d.ops.filter((x) => x.op.cash < 0 && x.op.line !== 'returned' && x.op.line !== 'transfer_out' && x.op.line !== 'adjust' && x.op.line !== 'count').length, 0) });
  if (summary.returnedFils) f.push({ k: 'returned', fils: summary.returnedFils });
  if (summary.toBankFils) f.push({ k: 'toBank', fils: summary.toBankFils });
  if (summary.adjustFils) f.push({ k: 'adjust', fils: summary.adjustFils });
  if (summary.earlierCountFils) f.push({ k: 'earlierCounts', fils: summary.earlierCountFils });
  if (summary.finalCount?.diffFils) f.push({ k: 'expected', fils: summary.expectedFils });
  if (lastCount) f.push({ k: 'counted', date: lastCount.op.date, time: lastCount.op.time, diffFils: lastCount.diffFils, status: lastCount.status, later: countedAtEnd ? 0 : ops.filter((o) => o.holder === 'cash_box' && o.at > lastCount.op.at).length, why: lastCount.why });
  else f.push({ k: 'notCounted' });
  f.push({ k: 'left', fils: summary.closingFils });
  if (explain.length) f.push({ k: 'unexplained', fils: summary.unexplainedFils, count: explain.length });
  for (const n of negative) f.push({ k: 'negative', date: n.date, lowFils: n.lowFils });
  if (noReceipt.length) f.push({ k: 'noReceipt', count: noReceipt.length, fils: sum(noReceipt, (o) => o.amountFils) });
  if (credit.outstandingFils || credit.takenFils || credit.repaidFils) f.push({ k: 'credit', outstandingFils: credit.outstandingFils, takenFils: credit.takenFils, repaidFils: credit.repaidFils });
  if (summary.ownerDirect.collectedFils || summary.ownerDirect.paidFils) f.push({ k: 'ownerDirect', ...summary.ownerDirect });
  if (proposals.length) f.push({ k: 'proposals', count: proposals.length });
  f.push(fullyReconciled ? { k: 'reconciled' } : { k: 'notReconciled', why: notReconciled });

  return { period, ops, after, flow, advances, credit, counts, spend: spendByCategory(all, period), summary, advance };
}

/** Today in Dubai, for the screens that ask for a period ending today. */
export const financeToday = () => dubaiDate();
