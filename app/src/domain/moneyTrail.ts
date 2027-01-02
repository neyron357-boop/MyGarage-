import { voucherAtOnce, type LedgerEntry, type LedgerSource } from './ledger';

/*
 * Where one money that came in went (v1.141, the owner's question on every receipt — the manager: «пришёл приход от клиента… через
 * 3 дня в кассе почти ничего… куда эти деньги ушли… плюс, внизу минус столько-то, потрачено на это, осталось вот столько… после каждого
 * минуса — остаток… до сегодняшнего дня»): the money, then every movement of the same purse after it, in the book's own order, with what
 * was left after each.
 *
 * Cash is the cash box itself: what was in it before is said, other money that came in meanwhile is a line of its own, so the last
 * figure is the cash that is there — nothing is guessed about which note paid for what. Card, transfer and cheque have no balance in
 * the app (v0.17): there the figure is counted from this money on, and what was paid over it came from money received earlier
 * (`earlierFils`) — it never goes below zero. Money the owner took himself never came to the garage: no trail. Pure.
 */

/** What a money out was for, as the owner asks it: this very car, other cars, a debt, the staff, the garage, himself. */
export type TrailTo = 'car' | 'cars' | 'debts' | 'staff' | 'garage' | 'owner' | 'refunds';
export const TRAIL_TO: readonly TrailTo[] = ['car', 'cars', 'debts', 'staff', 'garage', 'owner', 'refunds'];

export interface TrailRow {
  e: LedgerEntry;
  /** What was left after it. */
  leftFils: number;
  /** Money out: what for. */
  to?: TrailTo;
  /** Card, bank: how much of it this money did not cover — paid from money received earlier. */
  earlierFils?: number;
}

export interface MoneyTrail {
  entry: LedgerEntry;
  purse: 'cash' | 'bank';
  /** The last day it is of (YYYY-MM-DD). */
  till: string;
  /** In the cash box before it came (cash only); below zero — the book is wrong there (the manager is told). */
  beforeFils: number;
  /** After it came. */
  startFils: number;
  rows: TrailRow[];
  /** Other money that came in meanwhile. */
  otherInFils: number;
  outFils: number;
  /** What the day counts found (signed). */
  countFils: number;
  earlierFils: number;
  leftFils: number;
  /** What went out, by what it was for — as `TRAIL_TO` has them, only those there are. */
  groups: { to: TrailTo; fils: number; n: number }[];
  /** Bought on credit for this very car and not paid by that day (oldest first), what was left of each then. */
  unpaid: { e: LedgerEntry; leftFils: number }[];
  unpaidFils: number;
  /**
   * Taken on credit, paid since or not (v1.171, the owner's video): everything of these days, and of before — what is still owed for this very car.
   * No money moved: not in the sums above.
   */
  credits: { e: LedgerEntry; leftFils: number; own: boolean }[];
}

export interface TrailInput {
  /** The book, oldest first (`buildLedger`). */
  entries: readonly LedgerEntry[];
  ref: { source: LedgerSource; id: string };
  till: string;
  /** The jobs and the cars the money was paid for. */
  mine: { orders: ReadonlySet<string>; vehicles: ReadonlySet<string> };
  /** An expense category's code by its id («salaries», «debts»). */
  codes: ReadonlyMap<string, string>;
}

/** Money in that has a trail: it came to the garage's cash box or bank. */
export const hasTrail = (e: Pick<LedgerEntry, 'kind' | 'source' | 'purse' | 'cancelled'>): boolean => e.kind === 'in' && e.source !== 'closing' && !e.cancelled && (e.purse === 'cash' || e.purse === 'card');

const signed = (e: LedgerEntry) => (e.kind === 'in' ? e.amountFils : -e.amountFils);

export function moneyTrail({ entries, ref, till, mine, codes }: TrailInput): MoneyTrail | undefined {
  const at = entries.findIndex((e) => e.id === ref.id && e.source === ref.source);
  const entry = entries[at];
  if (!entry || !hasTrail(entry)) return undefined;
  const purse = entry.purse === 'cash' ? 'cash' : 'bank';
  const ofPurse = (e: LedgerEntry) => e.purse === entry.purse;
  const own = (e: LedgerEntry) => (!!e.orderId && mine.orders.has(e.orderId)) || (!!e.vehicleId && mine.vehicles.has(e.vehicleId));

  // The money written down in the evening, what was bought with it — by day: the box cannot pay what it does not have, so what was
  // paid that same day out of an empty box is after the money, not before it.
  let from = at;
  let beforeFils = purse === 'cash' ? entry.cashAfter - signed(entry) : 0;
  if (beforeFils < 0) {
    let before = beforeFils;
    for (let i = at - 1; i >= 0 && entries[i].date === entry.date && entries[i].source !== 'closing'; i--) {
      if (!ofPurse(entries[i])) continue;
      before -= signed(entries[i]);
      if (before >= 0) {
        from = i;
        beforeFils = before;
        break;
      }
    }
  }

  const toOf = (e: LedgerEntry): TrailTo => {
    if (e.category === 'refund') return 'refunds';
    if (e.source === 'movement' && e.category === 'collection') return 'owner';
    if (own(e)) return 'car';
    if (e.source === 'credit') return e.voucher ? 'garage' : 'debts';
    const code = e.source === 'expense' ? codes.get(e.category) : undefined;
    if (code === 'debts') return 'debts';
    if (e.salary || code === 'salaries') return 'staff';
    return e.orderId || e.vehicleId ? 'cars' : 'garage';
  };

  const startFils = beforeFils + entry.amountFils;
  const t: MoneyTrail = { entry, purse, till, beforeFils, startFils, rows: [], otherInFils: 0, outFils: 0, countFils: 0, earlierFils: 0, leftFils: startFils, groups: [], unpaid: [], unpaidFils: 0, credits: [] };
  const sums = new Map<TrailTo, { fils: number; n: number }>();
  for (let i = from; i < entries.length; i++) {
    const e = entries[i];
    if (i === at || !ofPurse(e) || e.date > till) continue;
    // A count that found nothing changes nothing; its difference is a line — the figures would not add up without it.
    if (e.source === 'closing' && !e.amountFils) continue;
    let left = t.leftFils + signed(e);
    let earlier = 0;
    if (purse === 'bank' && left < 0) {
      earlier = -left;
      left = 0;
    }
    t.leftFils = left;
    t.earlierFils += earlier;
    const row: TrailRow = { e, leftFils: left, ...(earlier ? { earlierFils: earlier } : {}) };
    if (e.source === 'closing') t.countFils += signed(e);
    else if (e.kind === 'in') t.otherInFils += e.amountFils;
    else {
      row.to = toOf(e);
      t.outFils += e.amountFils;
      const s = sums.get(row.to) ?? { fils: 0, n: 0 };
      sums.set(row.to, { fils: s.fils + e.amountFils, n: s.n + 1 });
    }
    t.rows.push(row);
  }
  t.groups = TRAIL_TO.flatMap((to) => (sums.has(to) ? [{ to, ...sums.get(to)! }] : []));
  // What is owed now, and what was paid of it after that day — owed still on that day.
  const later = new Map<string, number>();
  for (const e of entries) if (e.source === 'credit' && e.credit && e.date > till) later.set(e.credit.expenseId, (later.get(e.credit.expenseId) ?? 0) + e.amountFils);
  const taken = entries.flatMap((e) => {
    if (e.source !== 'expense' || e.purse !== 'credit' || e.date > till) return [];
    const leftFils = (e.leftFils ?? 0) + (later.get(e.id) ?? 0) + (e.vouchers ?? []).reduce((s, v) => s + (v.date > till ? v.fils : 0), 0);
    return [{ e, leftFils, own: own(e) }];
  });
  t.unpaid = taken.flatMap((x) => (x.own && x.leftFils > 0 ? [{ e: x.e, leftFils: x.leftFils }] : []));
  t.credits = taken.filter((x) => !voucherAtOnce(x.e) && (x.e.date >= entry.date || (x.own && x.leftFils > 0)));
  t.unpaidFils = t.unpaid.reduce((s, x) => s + x.leftFils, 0);
  return t;
}
