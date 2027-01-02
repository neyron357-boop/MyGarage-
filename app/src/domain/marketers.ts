import { dubaiDate, inRange } from './dates';
import { firstOf } from './jobCopy';
import { reportOf, type JobResult, type ProfitBook } from './reports';
import type { Customer, Marketer, MarketerStep, Order } from './types';

/*
 * Who brought a customer (v1.172, the owner, 02/01/2027: «если этого клиента я привел, он должен закрепиться за мной и все его последующие
 * заказы, и в финансах чтобы мог посмотреть, сколько мои клиенты принесли прибыли»). A customer is a marketer's for good; changed — the jobs
 * before stay with the one of then (`MarketerStep.from`), or all of them go over when it was a mistake. Nobody — the garage's own («Гараж»).
 * The money is the cars' own profit as «Инвойсы» counts it (domain/reports.ts): only what was paid, on the day it was paid, less what the
 * car cost — the rows add up to that list's sum to the fils.
 */

/** The steps in order; none — the garage's own since ever. */
const inOrder = (steps: readonly MarketerStep[] | undefined) => [...(steps ?? [])].sort((a, b) => a.from.localeCompare(b.from));

/** Whose the customer was at that moment (none — the garage's). */
export function marketerAt(steps: readonly MarketerStep[] | undefined, at: string): string | undefined {
  return inOrder(steps).filter((s) => s.from <= at).at(-1)?.id;
}

/** Whose the customer is now. */
export const marketerNow = (c: Pick<Customer, 'marketer'> | undefined): string | undefined => inOrder(c?.marketer).at(-1)?.id;

/** The steps with this one put: `always` — every job of theirs, those before too; else from that moment on. */
export function withMarketer(steps: readonly MarketerStep[] | undefined, id: string | undefined, from: string | 'always'): MarketerStep[] | undefined {
  if (from === 'always') return id ? [{ id, from: '' }] : undefined;
  const before = inOrder(steps).filter((s) => s.from < from);
  if (before.at(-1)?.id === id) return before.length ? before : undefined;
  return [...before, id ? { id, from } : { from }];
}

/**
 * Brought by this one from that visit on — carried to a customer of the base from one nobody had written down. One who is somebody's stays
 * theirs; the same one's already, by a later visit — from this earlier one.
 */
export function carriedTo(steps: readonly MarketerStep[] | undefined, id: string, from: string): MarketerStep[] | undefined {
  const [first, ...rest] = inOrder(steps);
  if (first?.id === id && from < first.from) return [{ id, from }, ...rest];
  const last = rest.at(-1) ?? first;
  return last && (last.id || from < last.from) ? [first, ...rest] : withMarketer(steps, id, from);
}

/** A job put on an earlier day (`was` → `at`): the step that began with it begins there too — else the very job that made them the marketer's falls out. */
export function stepsMoved(steps: readonly MarketerStep[] | undefined, was: string, at: string): MarketerStep[] | undefined {
  const list = inOrder(steps);
  const i = list.findIndex((s) => s.id && s.from === was);
  if (i < 0 || at >= was || (i > 0 && at <= list[i - 1].from)) return undefined;
  return list.map((s, k) => (k === i ? { ...s, from: at } : s));
}

/** When a job counts as come: its own beginning; a copy («Дублировать») — its original's, it is the same visit. */
export function jobBegan(o: Order, orders: ReadonlyMap<string, Order>): string {
  return (o.copyOf ? orders.get(firstOf(o, orders)) : undefined)?.createdAt ?? o.createdAt;
}

/** A change is asked about («все заказы» or «с новых») only when somebody was written down and jobs are there to stay with them. */
export const marketerAsks = (c: Pick<Customer, 'marketer'>, jobs: number): boolean => jobs > 0 && !!c.marketer?.length;

/** A customer of a marketer's, in the period. */
export interface BroughtCustomer {
  customerId: string;
  /** Paid in the period, the last paid first. */
  jobs: JobResult[];
  received: number;
  spent: number;
  profit: number;
  /** Still to pay on invoices in force (as of now — asked only of a period that goes to today). */
  due: number;
  /** Their first job ever is in the period. */
  fresh: boolean;
}

export interface Brought {
  /** None — the garage's own customers. */
  id?: string;
  customers: BroughtCustomer[];
  received: number;
  spent: number;
  profit: number;
  due: number;
  fresh: number;
}

const sum = <T>(list: readonly T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);

/**
 * Every marketer's customers and what they brought in these days; those who came, paid or owe are in it. `marketers` — shown with nothing
 * too, unless hidden. The most profitable first, the garage's own last.
 */
export function broughtBy(book: ProfitBook, customers: readonly Pick<Customer, 'id' | 'marketer'>[], marketers: readonly Marketer[], from: string, to: string, today: string): Brought[] {
  const orders = new Map(book.input.orders.map((o) => [o.id, o]));
  const steps = new Map(customers.map((c) => [c.id, c.marketer]));
  const firstJob = new Map<string, Order>();
  for (const o of book.input.orders) {
    const was = firstJob.get(o.customerId);
    if (!was || o.createdAt < was.createdAt) firstJob.set(o.customerId, o);
  }
  const known = new Set(marketers.map((m) => m.id));
  const all = new Map<string, Map<string, BroughtCustomer>>();
  const rowOf = (o: Order): BroughtCustomer => {
    const id = marketerAt(steps.get(o.customerId), jobBegan(o, orders));
    // (one not here — not come from the server yet: nobody's name to show, the garage's till then)
    const whose = id && known.has(id) ? id : '';
    const mine = all.get(whose) ?? all.set(whose, new Map()).get(whose)!;
    let row = mine.get(o.customerId);
    if (!row) mine.set(o.customerId, (row = { customerId: o.customerId, jobs: [], received: 0, spent: 0, profit: 0, due: 0, fresh: false }));
    return row;
  };
  for (const j of reportOf(book, from, to).jobs) {
    const o = orders.get(j.orderId);
    if (!o) continue;
    const row = rowOf(o);
    row.jobs.push(j);
    row.received += j.received;
    row.spent += j.spent;
    row.profit += j.profit;
  }
  if (to >= today)
    for (const j of book.jobs) {
      const o = orders.get(j.orderId);
      const left = j.free ? 0 : j.invoiced - sum(j.steps, (s) => s.received);
      if (o && left > 0) rowOf(o).due += left;
    }
  for (const o of book.input.orders) {
    if (!inRange(dubaiDate(o.createdAt), from, to)) continue;
    const row = rowOf(o);
    if (firstJob.get(o.customerId) === o) row.fresh = true;
  }
  const brought = (id: string): Brought => {
    const list = [...(all.get(id)?.values() ?? [])].sort((a, b) => b.profit - a.profit || b.due - a.due || a.customerId.localeCompare(b.customerId));
    return { ...(id ? { id } : {}), customers: list, received: sum(list, (c) => c.received), spent: sum(list, (c) => c.spent), profit: sum(list, (c) => c.profit), due: sum(list, (c) => c.due), fresh: list.filter((c) => c.fresh).length };
  };
  const names = new Map(marketers.map((m) => [m.id, m.name]));
  const rows = marketers
    .filter((m) => !m.hiddenAt || all.has(m.id))
    .map((m) => brought(m.id))
    .sort((a, b) => b.profit - a.profit || names.get(a.id!)!.localeCompare(names.get(b.id!)!));
  return [...rows, brought('')];
}
