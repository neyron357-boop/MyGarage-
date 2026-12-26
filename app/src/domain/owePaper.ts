import { creditMonths } from './debts';
import { paperLineText, paperOf } from './paperLines';
import type { CreditPayment, Expense, PayMethod } from './types';

/*
 * What the garage owes one of its creditors, laid out for the owner who pays it (v1.119, the owner's notes №141–№142: «один файл пдф с
 * инвойсами и информациями за что… чтобы понимал, за что была задолженность»; «частичная оплата кредита, нужно также понятный пдф»):
 * each purchase on credit still owed — what was bought, the paper's number, what it came to, what was paid towards it and when, what is
 * left. The sums are «Мы должны»' own (services/debts.ts); the file — services/owePaper.ts, pdf/owePaper.tsx. Pure.
 */

export interface OwePaid {
  id: string;
  /** Written as more than one: the same sum over two parts of this purchase (`onePaperOnce`). */
  also?: string[];
  /** YYYY-MM-DD */
  date: string;
  method: PayMethod;
  /** From the shop's voucher (v1.127) — no money that day. */
  voucher?: true;
  fils: number;
  /** The whole sum handed over then, when it went to more than this purchase (`paySupplier` spreads one sum over several). */
  wholeFils?: number;
  /** Paid at the shop, the rest left on credit (an expense paid in parts, v0.58): the invoice's photo says the whole sum. */
  atPurchase?: boolean;
}

export interface OweRow {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  categoryId: string;
  /** The paper's number, «#5550101». */
  number?: string;
  /** What was bought: the paper's positions, «PADS ×2». */
  items: string[];
  /** Positions left out of `items` (they are on the invoice itself). */
  more: number;
  /** What each of `items` came to, without VAT, and the VAT — only when they add up to the invoice's sum (v1.128). */
  prices?: { fils: number[]; vatFils: number };
  /** What the manager typed beside the number. */
  note?: string;
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  /** The invoice's whole sum: what was left on credit and what was paid at the shop. */
  totalFils: number;
  /** Another part of the same invoice is owed apart (to somebody else): `totalFils` is this part's, the invoice's — with it. */
  apartFils?: number;
  paidFils: number;
  leftFils: number;
  paid: OwePaid[];
}

export interface OwePaper {
  /** The oldest first. */
  rows: OweRow[];
  /** By month — only when there are two or more (a supplier's monthly account); else none. */
  months: { month: string; leftFils: number; ids: string[] }[];
  totalFils: number;
  paidFils: number;
  leftFils: number;
}

/** A purchase with more positions than this names the first ones and says how many more there are. */
export const MOST_ITEMS = 10;
/** Parts of one sum are written one right after another (`payCreditsNow`); two sums typed by hand are never this close. */
const AT_ONCE_MS = 5_000;

type Paid = Pick<CreditPayment, 'id' | 'date' | 'method' | 'amountFils' | 'paidAt' | 'voidedAt' | 'voucherId'>;
type Bought = Pick<Expense, 'id' | 'date' | 'createdAt' | 'categoryId' | 'amountFils' | 'note' | 'lines' | 'receiptMediaId' | 'orderId' | 'vehicleId' | 'customerId'> & Partial<Pick<Expense, 'vatFils'>>;

/**
 * The days of «Платежи» (v1.128, the owner's note №149): `invoice` — what was bought on credit in them, whenever it was paid;
 * `payment` — what was paid towards in them, whenever it was bought.
 */
export interface OwePeriod {
  from: string;
  to: string;
  by: 'invoice' | 'payment';
}

/** A purchase on credit is of these days — the screen and its PDF pick by this one rule. */
export const ofPeriod = (c: { expense: Pick<Expense, 'date'>; paid: readonly Pick<CreditPayment, 'date'>[] }, p: OwePeriod): boolean =>
  (p.by === 'invoice' ? [c.expense.date] : c.paid.map((x) => x.date)).some((d) => d >= p.from && d <= p.to);

/** The prices on a paper are without VAT, a piece's price rounded: off by more than this from its sum — a discount, a price misread. */
const PRICES_OFF = 5;

/**
 * What each position came to, when all of them have a price and with the VAT they are the invoice's sum. A piece's price is rounded (three
 * for 100.00 — 33.33 each): what it lost goes back to the line of several, never into the VAT.
 */
export function pricesOf(e: Pick<Expense, 'amountFils' | 'lines'> & { vatFils?: number }, totalFils = e.amountFils): OweRow['prices'] {
  const lines = e.lines ?? [];
  if (!lines.length || lines.some((l) => !l.unitFils)) return undefined;
  const fils = lines.map((l) => Math.round(l.qty * l.unitFils!));
  const vatFils = e.vatFils ?? 0;
  const off = totalFils - vatFils - fils.reduce((s, x) => s + x, 0);
  if (off) {
    const many = lines.map((_, i) => i).filter((i) => lines[i].qty !== 1).sort((a, b) => fils[b] - fils[a])[0];
    if (many === undefined || Math.abs(off) > PRICES_OFF) return undefined;
    fils[many] += off;
  }
  return { fils, vatFils };
}

/**
 * The purchases to lay out: two parts of one paper both on credit (an expense paid in parts, one of them put on credit later) are one
 * purchase — its invoice's sum is said once; the other part paid off already counts as paid. `owed` — those picked, `all` — every
 * credit of the same creditor. `ids` — the parts of each.
 */
export function onePaperOnce<E extends { id: string; amountFils: number; splitId?: string }, P>(owed: readonly { expense: E; paid: readonly P[]; leftFils: number }[], all: readonly { expense: E; paid: readonly P[]; leftFils: number }[] = owed): { expense: E; paid: P[]; leftFils: number; ids: string[] }[] {
  const done = new Set<string>();
  return owed.flatMap((c) => {
    if (done.has(c.expense.id)) return [];
    const { splitId } = c.expense;
    const parts = [c, ...(splitId ? all.filter((x) => x.expense.splitId === splitId && x.expense.id !== c.expense.id) : [])];
    for (const x of parts) done.add(x.expense.id);
    return [{ expense: { ...c.expense, amountFils: parts.reduce((s, x) => s + x.expense.amountFils, 0) }, paid: parts.flatMap((x) => x.paid), leftFils: parts.reduce((s, x) => s + x.leftFils, 0), ids: parts.map((x) => x.expense.id) }];
  });
}

/**
 * What was taken on credit of these purchases, what was given back, what is left — without what was paid at the shop itself. One paid
 * twice over (two devices at once) owes nothing: the rest of its money does not pay for another one.
 */
export function onCredit(rows: readonly OweRow[]): { boughtFils: number; paidFils: number; leftFils: number } {
  const there = rows.reduce((s, r) => s + thereFils(r), 0);
  const sum = (of: (r: OweRow) => number) => rows.reduce((s, r) => s + of(r), 0);
  const boughtFils = sum((r) => r.totalFils) - there;
  const leftFils = sum((r) => Math.max(0, r.leftFils));
  return { boughtFils, paidFils: boughtFils - leftFils, leftFils };
}

/** Of what was given back for these purchases — that given in the days themselves («Платежи · По оплатам»). */
export const paidInDays = (rows: readonly OweRow[], p: OwePeriod): number =>
  rows.reduce((s, r) => s + r.paid.reduce((a, x) => a + (!x.atPurchase && x.date >= p.from && x.date <= p.to ? x.fils : 0), 0), 0);

/** Paid at the shop, of a purchase whose rest is on credit. */
export const thereFils = (r: Pick<OweRow, 'paid'>): number => r.paid.reduce((s, p) => s + (p.atPurchase ? p.fils : 0), 0);

/** The part of a purchase paid at the shop itself (the credit is the rest of it). */
export type PaidThere = Pick<Expense, 'id' | 'date' | 'amountFils'> & { method: PayMethod };

/** The payments as they were handed over: the same day and way, written one right after another — one sum. By day, then as written. */
function handedOver(payments: readonly Paid[]): Paid[][] {
  const runs: Paid[][] = [];
  for (const p of payments.filter((x) => !x.voidedAt).sort((a, b) => a.paidAt.localeCompare(b.paidAt) || a.id.localeCompare(b.id))) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (last && last.date === p.date && last.method === p.method && !last.voucherId === !p.voucherId && Date.parse(p.paidAt) - Date.parse(last.paidAt) <= AT_ONCE_MS) run.push(p);
    else runs.push([p]);
  }
  return runs.sort((a, b) => a[0].date.localeCompare(b[0].date) || a[0].paidAt.localeCompare(b[0].paidAt));
}

/** The whole sum each payment was a part of. */
export function paidAtOnce(payments: readonly Paid[]): Map<string, number> {
  return new Map(
    handedOver(payments).flatMap((run) => {
      const sum = run.reduce((s, p) => s + p.amountFils, 0);
      return run.map((p) => [p.id, sum] as const);
    }),
  );
}

/** «#5550101», «# 90344», and a number read with its letters before it, «#CR 10254» — not «#90317 by taxi». */
const NUMBER = /^#\s*(?:\p{L}{1,8}\.?\s+(?=\S*\d))?\S{1,24}$/u;

/** The paper's number and the words beside it, out of an expense's note: «#5550101 · by taxi» → «#5550101», «by taxi». */
export function numberAndNote(note: string | undefined): { number?: string; note?: string } {
  const pieces = (note ?? '').split(' · ').map((p) => p.trim()).filter(Boolean);
  const number = NUMBER.test(pieces[0] ?? '') ? pieces.shift()!.replace(/^#\s+/, '#') : undefined;
  return { ...(number ? { number } : {}), ...(pieces.length ? { note: pieces.join(' · ') } : {}) };
}

/**
 * `credits` — the purchases to lay out (one creditor's, still owed); `payments` — every payment made to him, those of the purchases paid
 * off already too: one sum over several purchases is said whole. `there` — the parts of a purchase paid at the shop; `apartFils` — its
 * parts owed to somebody else.
 */
export function owePaper(credits: readonly { expense: Bought; paid: readonly Paid[]; leftFils: number; there?: readonly PaidThere[]; apartFils?: number }[], payments: readonly Paid[] = []): OwePaper {
  const known = new Map([...payments, ...credits.flatMap((c) => c.paid)].map((p) => [p.id, p]));
  const whole = paidAtOnce([...known.values()]);
  const sorted = [...credits].sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.createdAt.localeCompare(b.expense.createdAt) || a.expense.id.localeCompare(b.expense.id));
  const rows = sorted.map(({ expense: e, paid, leftFils, there = [], apartFils }): OweRow => {
    const totalFils = e.amountFils + there.reduce((s, p) => s + p.amountFils, 0);
    const paper = paperOf(e);
    const items = paper.lines.map(paperLineText);
    // (one position over the limit is said, not «+1»)
    const shown = items.length > MOST_ITEMS + 1 ? items.slice(0, MOST_ITEMS) : items;
    // (an invoice of parts: its VAT is of this part only — not added up)
    const prices = shown.length === items.length && !there.length && !apartFils ? pricesOf(e) : undefined;
    return {
      id: e.id,
      date: e.date,
      categoryId: e.categoryId,
      ...numberAndNote(paper.note),
      items: shown,
      more: items.length - shown.length,
      ...(prices ? { prices } : {}),
      ...(e.orderId ? { orderId: e.orderId } : {}),
      ...(e.vehicleId ? { vehicleId: e.vehicleId } : {}),
      ...(e.customerId ? { customerId: e.customerId } : {}),
      totalFils,
      ...(apartFils ? { apartFils } : {}),
      paidFils: totalFils - leftFils,
      leftFils,
      paid: [
        ...there.map((p) => ({ id: p.id, date: p.date, method: p.method, fils: p.amountFils, atPurchase: true })),
        ...handedOver(paid).map(([p, ...also]) => {
          const fils = [p, ...also].reduce((s, x) => s + x.amountFils, 0);
          return { id: p.id, ...(also.length ? { also: also.map((x) => x.id) } : {}), date: p.date, method: p.method, ...(p.voucherId ? { voucher: true as const } : {}), fils, ...((whole.get(p.id) ?? 0) > fils ? { wholeFils: whole.get(p.id) } : {}) };
        }),
      ],
    };
  });
  const months = creditMonths(sorted);
  const sum = (of: (r: OweRow) => number) => rows.reduce((s, r) => s + of(r), 0);
  return {
    rows,
    months: months.length > 1 ? months.map((m) => ({ month: m.month, leftFils: m.leftFils, ids: m.credits.map((c) => c.expense.id) })) : [],
    totalFils: sum((r) => r.totalFils),
    paidFils: sum((r) => r.paidFils),
    leftFils: sum((r) => r.leftFils),
  };
}

/** A line of the account with one creditor: something bought on credit (+), or money given back to him (−), and what was owed after it. */
export interface OweEntry {
  id: string;
  kind: 'bought' | 'paid';
  /** YYYY-MM-DD */
  date: string;
  fils: number;
  /** Owed to him after this. */
  leftFils: number;
  /** What was bought — its positions, its number, what is written of it. */
  items: string[];
  number?: string;
  note?: string;
  categoryId?: string;
  /** Paid: the way, and for how many purchases at once. */
  method?: PayMethod;
  voucher?: true;
  purchases?: number;
}

export interface OweLedger {
  /** The oldest first. */
  entries: OweEntry[];
  /** Older ones left out (a long account): how many, and what was owed after them. */
  before?: { count: number; leftFils: number };
  boughtFils: number;
  paidFils: number;
  leftFils: number;
  /** How many times money was given back (one sum for several purchases — once), those left out too. */
  payments: number;
}

/** As many lines of the account as the paper says — the latest; what was before them is one sum. */
export const MOST_ENTRIES = 60;

/**
 * The whole account with one creditor in the order it happened (v1.126, the owner's note №148: «история оплат тоже должна отображаться —
 * сколько было, что оплатили, сколько осталось, в хронологическом порядке»): every purchase on credit, those paid off too, and every
 * payment — one sum handed over for several purchases is one line. A payment written with a day before its purchase's stands after it:
 * what is owed is never less than nothing. None — nothing was paid to him yet, or there is one purchase only (its own box says it all);
 * none too when it does not come to what is owed (a purchase paid over) — a wrong account is worse than none.
 */
export function oweLedger(credits: readonly { expense: Bought; paid: readonly Paid[]; leftFils: number }[], most = MOST_ENTRIES): OweLedger | undefined {
  if (credits.length < 2 || credits.some((c) => c.leftFils < 0)) return undefined;
  const of = new Map(credits.flatMap((c) => c.paid.map((p) => [p.id, c.expense] as const)));
  const runs = handedOver(credits.flatMap((c) => c.paid));
  if (!runs.length) return undefined;
  const all = [
    ...credits.map(({ expense: e }) => {
      const paper = paperOf(e);
      return {
        day: e.date,
        order: 0,
        at: e.createdAt,
        entry: { id: e.id, kind: 'bought', date: e.date, fils: e.amountFils, leftFils: 0, items: paper.lines.map(paperLineText), ...numberAndNote(paper.note), categoryId: e.categoryId } as OweEntry,
      };
    }),
    ...runs.map((run) => {
      const bought = [...new Set(run.map((p) => of.get(p.id)!))];
      const last = bought.reduce((d, e) => (e.date > d ? e.date : d), '');
      const p = run[0];
      return {
        day: p.date < last ? last : p.date,
        order: 1,
        at: p.paidAt,
        entry: { id: p.id, kind: 'paid', date: p.date, fils: run.reduce((s, x) => s + x.amountFils, 0), leftFils: 0, items: [], method: p.method, ...(p.voucherId ? { voucher: true as const } : {}), purchases: bought.length } as OweEntry,
      };
    }),
  ].sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order || a.at.localeCompare(b.at) || a.entry.id.localeCompare(b.entry.id));
  let left = 0;
  const entries = all.map(({ entry }) => ({ ...entry, leftFils: (left += entry.kind === 'bought' ? entry.fils : -entry.fils) }));
  if (left !== credits.reduce((s, c) => s + c.leftFils, 0)) return undefined;
  const cut = entries.length > most ? entries.length - most : 0;
  const sum = (kind: OweEntry['kind']) => entries.reduce((s, e) => s + (e.kind === kind ? e.fils : 0), 0);
  return { entries: entries.slice(cut), ...(cut ? { before: { count: cut, leftFils: entries[cut - 1].leftFils } } : {}), boughtFils: sum('bought'), paidFils: sum('paid'), leftFils: left, payments: runs.length };
}
