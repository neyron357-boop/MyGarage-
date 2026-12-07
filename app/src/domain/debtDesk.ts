import { daysBetween, dubaiDate } from './dates';
import { accountDue, billingOf, debtorLateDays, historySince, historyKey, overdue, payDayOf, spread, type Billing, type Debtor } from './debts';
import type { Customer, Plate, Vehicle } from './types';

/*
 * «Долги» as a PC's workplace (v1.56, the debts audit 05/12 — https://claude.ai/artifact/L7hYHzCovAQEc1GB4s8gZc; the owner: «хочется
 * лёгкости анализа данных, финансов, редактирования, формирования отчётов… особенно на ПК»; «Делай все»): what each debtor owes,
 * by how long past its term (the aging of a debt: not yet due · 1–30 · 31–60 · 61+ days), its months and invoices one under
 * another, what a payment would close before it is written, the customers by month as a grid, the debt month by month.
 *
 * Nothing here counts a debt anew: what is owed is `Debtor` (domain/debts.ts — the same sums as «Долги» always showed), its terms
 * and «overdue» — `debtDueOf`'s rule (on account — its month's pay day; at once — the day signed on its paper), the order a sum
 * pays in — `spread` over the same queue as `addDebtPayment` (`debtQueue`: the keys picked first, then the oldest).
 */

/** How long past its term: 0 — not past (or no term), 1 — 1–30 days, 2 — 31–60, 3 — 61 and more. */
export type AgeBucket = 0 | 1 | 2 | 3;
export const AGE_BUCKETS: AgeBucket[] = [0, 1, 2, 3];
export const ageBucket = (lateDays: number): AgeBucket => (lateDays <= 0 ? 0 : lateDays <= 30 ? 1 : lateDays <= 60 ? 2 : 3);

/** One invoice a customer owes on: a job of this app (its order's id) or an invoice from before the app (`h:`). */
export interface DebtItem {
  key: string;
  orderId?: string;
  /** The job's number (this app's). */
  jobNo?: number;
  /** When its debt began — the same moment as in `debtQueue` (the oldest is paid first). */
  since: string;
  /** Its day in Dubai (YYYY-MM-DD) and month. */
  date: string;
  month: string;
  /** The invoice's number (its job's «№…» when none is in force). */
  number?: string;
  vehicle?: Pick<Vehicle, 'make' | 'model'> & { plate: Plate };
  /** An invoice from before the app: its plate as written. */
  plateText?: string;
  totalFils: number;
  dueFils: number;
  /** When it is due (YYYY-MM-DD) — none: a person's debt with no day signed. */
  term?: string;
  lateDays: number;
  bucket: AgeBucket;
}

export interface DebtMonthView {
  /** YYYY-MM */
  month: string;
  /** On account: the month's term; at once — none (each invoice has its own). */
  term?: string;
  lateDays: number;
  dueFils: number;
  /** What its invoices came to (the ones still owing). */
  totalFils: number;
  items: DebtItem[];
}

/** A debtor as a row of the table and its panel. */
export interface DebtorView {
  id: string;
  customer: Customer;
  company: boolean;
  billing: Billing;
  payDay: number;
  totalFils: number;
  /** What is owed by how long past its term (`AgeBucket`). */
  ages: [number, number, number, number];
  /** Past its term (buckets 1–3). */
  lateFils: number;
  /** Days past the furthest term (`debtorLateDays` — one rule with «Долги» and the customer's line). */
  lateDays: number;
  /** Its invoices still owing. */
  count: number;
  /** The oldest first; a month's invoices the oldest first. */
  months: DebtMonthView[];
  items: DebtItem[];
}

/** A debtor's invoices with their terms and how late each is (`today` — YYYY-MM-DD). */
export function debtorView(d: Debtor, today: string): DebtorView {
  const billing = billingOf(d.customer);
  const payDay = payDayOf(d.customer);
  const late = (term: string | undefined) => (term && overdue(term, today) ? daysBetween(term, today) : 0);
  const months: DebtMonthView[] = d.months.map((m) => {
    const term = billing === 'month' ? accountDue(m.month, payDay) : undefined;
    const items: DebtItem[] = [
      ...m.jobs.map((j): DebtItem => {
        const date = dubaiDate(j.since);
        const t = billing === 'month' ? term : j.dueDate;
        const l = late(t);
        return {
          key: j.order.id,
          orderId: j.order.id,
          jobNo: j.order.number,
          since: j.since,
          date,
          month: m.month,
          number: j.number,
          vehicle: { make: j.vehicle.make, model: j.vehicle.model, plate: j.vehicle.plate },
          totalFils: Math.max(j.totalFils ?? j.dueFils, j.dueFils),
          dueFils: j.dueFils,
          ...(t ? { term: t } : {}),
          lateDays: l,
          bucket: ageBucket(l),
        };
      }),
      ...m.history.map((h): DebtItem => {
        // A person's invoice from before the app has no day signed: not past a term (as `debtorLateDays` counts it).
        const l = late(term);
        return {
          key: historyKey(h.invoiceId),
          since: historySince(h.date),
          date: h.date,
          month: m.month,
          number: h.number,
          plateText: h.plate,
          totalFils: Math.max(h.totalFils, h.dueFils),
          dueFils: h.dueFils,
          ...(term ? { term } : {}),
          lateDays: l,
          bucket: ageBucket(l),
        };
      }),
    ].sort((a, b) => a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
    return { month: m.month, term, lateDays: Math.max(0, ...items.map((i) => i.lateDays)), dueFils: m.dueFils, totalFils: items.reduce((a, i) => a + i.totalFils, 0), items };
  });
  const items = months.flatMap((m) => m.items);
  const ages: [number, number, number, number] = [0, 0, 0, 0];
  for (const i of items) ages[i.bucket] += i.dueFils;
  return {
    id: d.customer.id,
    customer: d.customer,
    company: d.customer.type === 'company',
    billing,
    payDay,
    totalFils: d.totalFils,
    ages,
    lateFils: ages[1] + ages[2] + ages[3],
    lateDays: debtorLateDays(d, today),
    count: items.length,
    months,
    items,
  };
}

/** The debts of everyone by how late (the table's foot, the bar above it). */
export function agesOf(views: Pick<DebtorView, 'ages'>[]): [number, number, number, number] {
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (const v of views) for (const b of AGE_BUCKETS) out[b] += v.ages[b];
  return out;
}

/** A month picked, partly picked, or not: by its invoices picked. */
export function monthPick(m: { items: readonly { key: string }[] }, picked: ReadonlySet<string>): 'all' | 'some' | 'none' {
  const n = m.items.filter((i) => picked.has(i.key)).length;
  return n === 0 ? 'none' : n === m.items.length ? 'all' : 'some';
}

/** A month's invoices picked or let go together: all picked — all let go; else all picked. */
export function toggleMonth(m: { items: readonly { key: string }[] }, picked: ReadonlySet<string>): Set<string> {
  const next = new Set(picked);
  const all = monthPick(m, picked) === 'all';
  for (const i of m.items) (all ? next.delete(i.key) : next.add(i.key));
  return next;
}

/** What the invoices picked owe together. */
export const pickedDue = (v: Pick<DebtorView, 'items'>, picked: ReadonlySet<string>): number => v.items.reduce((a, i) => a + (picked.has(i.key) ? i.dueFils : 0), 0);

export interface PayPart {
  item: DebtItem;
  amountFils: number;
  /** It closes the invoice (pays what is left of it). */
  whole: boolean;
}

/** What a sum would do before it is written: each invoice it goes to, what is left after, the months it closes. */
export interface PayPlan {
  parts: PayPart[];
  /** Over what is owed — money in with no debt to it. */
  restFils: number;
  /** What the customer still owes after it. */
  leftFils: number;
  /** The months it closes (every invoice of them paid off). */
  closes: string[];
}

/**
 * A sum spread as `addDebtPayment` spreads it (v1.56): the invoices picked first, then the oldest — the same queue (`debtQueue`
 * keys and moments) and the same `spread`, so what the panel says is what is written.
 */
export function payPlan(v: Pick<DebtorView, 'items' | 'months' | 'totalFils'>, amountFils: number, picked: readonly string[] = []): PayPlan {
  const byKey = new Map(v.items.map((i) => [i.key, i]));
  const s = spread(
    amountFils,
    v.items.map((i) => ({ key: i.key, dueFils: i.dueFils, since: i.since })),
    picked,
  );
  const parts = s.parts.map((p) => {
    const item = byKey.get(p.key)!;
    return { item, amountFils: p.amountFils, whole: p.amountFils >= item.dueFils };
  });
  const whole = new Set(parts.filter((p) => p.whole).map((p) => p.item.key));
  const closes = v.months.filter((m) => m.items.length && m.items.every((i) => whole.has(i.key))).map((m) => m.month);
  const paid = parts.reduce((a, p) => a + p.amountFils, 0);
  return { parts, restFils: s.restFils, leftFils: Math.max(0, v.totalFils - paid), closes };
}

/** The table's quick filters. */
export type DebtFilter = 'all' | 'late' | 'company' | 'person' | 'promised' | `age${AgeBucket}`;

/** Does a debtor pass a filter (`promised` — a day it promised to pay is set). */
export function passes(v: Pick<DebtorView, 'lateFils' | 'company' | 'ages' | 'customer'>, f: DebtFilter): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'late':
      return v.lateFils > 0;
    case 'company':
      return v.company;
    case 'person':
      return !v.company;
    case 'promised':
      return !!v.customer.debtPromise;
    default:
      return v.ages[Number(f.slice(3)) as AgeBucket] > 0;
  }
}

/** Does a debtor answer a search: its name, company, phone, TRN, a plate or an invoice's number among its debts. */
export function debtorMatches(v: Pick<DebtorView, 'customer' | 'items'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  // A phone as it is said here (050…) — its number without the leading 0 is in +97150….
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  const c = v.customer;
  const words = [c.name, c.companyName, c.trn].filter(Boolean).join(' ').toLowerCase();
  if (words.includes(q)) return true;
  if (digits.length >= 3 && [c.phone, c.whatsapp].some((p) => p && p.replace(/\D/g, '').includes(digits))) return true;
  const flat = q.replace(/[\s-]+/g, '');
  return v.items.some((i) => {
    const plate = i.vehicle ? `${i.vehicle.plate.code ?? ''}${i.vehicle.plate.number}` : (i.plateText ?? '');
    return (!!flat && plate.toLowerCase().replace(/[\s-]+/g, '').includes(flat)) || (i.number ?? '').toLowerCase().includes(q) || (i.jobNo !== undefined && String(i.jobNo) === q.replace(/^№/, ''));
  });
}

/** The grid's columns: the latest `keep` months with a debt in them, the older ones in one («Раньше» — `earlier`). */
export const EARLIER = 'earlier';
export function gridColumns(views: Pick<DebtorView, 'months'>[], keep = 6): string[] {
  const months = [...new Set(views.flatMap((v) => v.months.map((m) => m.month)))].sort();
  return months.length > keep ? [EARLIER, ...months.slice(-keep)] : months;
}

/** What a debtor owes in a column of the grid, and whether any of it is past its term. */
export function gridCell(v: Pick<DebtorView, 'months'>, column: string, columns: readonly string[]): { dueFils: number; late: boolean; months: string[] } {
  const first = columns.find((c) => c !== EARLIER);
  const ms = v.months.filter((m) => (column === EARLIER ? !!first && m.month < first : m.month === column));
  return { dueFils: ms.reduce((a, m) => a + m.dueFils, 0), late: ms.some((m) => m.lateDays > 0), months: ms.map((m) => m.month) };
}

/* ---------- The debt month by month (v1.56, Д5) ---------- */

/** One account's invoice: what was billed and what was paid towards it, each on its day (YYYY-MM-DD). */
export interface DebtFlow {
  billed: { date: string; fils: number }[];
  paid: { date: string; fils: number }[];
}

export interface DebtMonthFlow {
  /** YYYY-MM */
  month: string;
  /** Invoiced in the month. */
  billedFils: number;
  /** Paid in the month (towards any invoice). */
  paidFils: number;
  /** Owed at its end: each invoice's own balance (an invoice paid over is not money owed). */
  endFils: number;
}

/** The months (oldest first): what was invoiced, what was paid, what was owed at the end of each. */
export function debtDynamics(flows: DebtFlow[], months: string[]): DebtMonthFlow[] {
  const ends = months.map((m) => `${m}-31`);
  const out = months.map((month) => ({ month, billedFils: 0, paidFils: 0, endFils: 0 }));
  for (const f of flows) {
    for (const b of f.billed) {
      const i = months.indexOf(b.date.slice(0, 7));
      if (i >= 0) out[i].billedFils += b.fils;
    }
    for (const p of f.paid) {
      const i = months.indexOf(p.date.slice(0, 7));
      if (i >= 0) out[i].paidFils += p.fils;
    }
    ends.forEach((end, i) => {
      const billed = f.billed.reduce((a, b) => a + (b.date <= end ? b.fils : 0), 0);
      if (!billed) return;
      const paid = f.paid.reduce((a, p) => a + (p.date <= end ? p.fils : 0), 0);
      out[i].endFils += Math.max(0, billed - paid);
    });
  }
  return out;
}
