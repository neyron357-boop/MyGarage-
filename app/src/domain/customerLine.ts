import { debtorLateDays, type Debtor } from './debts';
import type { JobStatus } from './jobStatus';
import type { Plate } from './types';

/*
 * The customer in one line (v1.54, the status audit of 05/12, С6 — https://claude.ai/artifact/2ApDGtwo4Zsh9acDs7zSVc; the owner:
 * «сколько должен и за что, его машина у нас и чего ждём»): what they owe and for which months — red once past the term, by the same
 * rule as «Долги» (`debtorLateDays`) — and each of their cars in the garage with its job's one status (domain/jobStatus.ts). The same
 * line on the customer's card, in the search, in the head of their chat and in its «＋». Pure.
 */

export interface LineCar {
  orderId: string;
  vehicleId: string;
  /** The car in words (make and model, else the job's number). */
  name: string;
  status: JobStatus;
  /** Its number (v1.140) — on the customer's page, where each opens its job. */
  plate?: Plate;
  /** A booking: when the car is due. */
  bookedFor?: string;
}

export interface CustomerLine {
  /** All they owe now: the jobs gone with money due and the invoices from before the app. */
  owesFils: number;
  /** The months still owing, the oldest first. */
  months: string[];
  /** Days past the furthest term (0 — nothing overdue). */
  lateDays: number;
  /** Their cars on the board (here or to come), the late ones first, then the longest waiting. */
  cars: LineCar[];
}

export function customerLineOf(debtor: Pick<Debtor, 'customer' | 'months' | 'cars' | 'totalFils'> | undefined, cars: LineCar[], today: string): CustomerLine {
  const owesFils = Math.max(0, debtor?.totalFils ?? 0);
  return {
    owesFils,
    months: owesFils && debtor ? debtor.months.filter((m) => m.dueFils > 0).map((m) => m.month) : [],
    lateDays: owesFils && debtor ? debtorLateDays(debtor, today) : 0,
    cars: cars.filter((c) => !!c.status.tab).sort((a, b) => Number(b.status.late) - Number(a.status.late) || a.status.since.localeCompare(b.status.since)),
  };
}

/** Nothing to say: owes nothing, no car of theirs on the board. */
export const lineIsEmpty = (l: CustomerLine): boolean => !l.owesFils && !l.cars.length;
