import { db } from '../db/db';
import { expenseEntry, incomeEntry, type LedgerEntry } from '../domain/ledger';
import { moneyByVisit, type VisitMoney } from '../domain/jobMoney';
import type { ExpenseCategory, Media } from '../domain/types';
import { paperKindOf, type PaperKind } from './paperScan';
import { moneyOf } from './ledger';
import { proofsByEntry } from './proofs';

/*
 * What a job's «Расходы» tab shows (v1.100, note #96): the money of its car — the same list as the car's page
 * («Расходы и приходы», LinkedMoney) — and of the job itself, by visit (domain/jobMoney.ts), with every photo of every receipt and
 * proof, the job number and day of each visit.
 */

/** A receipt's or a proof's photo, with whose it is. */
export interface MoneyPhoto {
  id: string;
  kind?: PaperKind;
  entryId: string;
}

export interface JobMoney {
  visits: VisitMoney[];
  cats: ExpenseCategory[];
  /** Each entry's photos: the receipt first, then the proofs. */
  photos: Map<string, MoneyPhoto[]>;
  /** The other visits' jobs: their numbers and days. */
  jobs: Map<string, { number: number; at: string }>;
  /** Whom an expense on credit is owed to (a person who paid for the garage). */
  owedTo: Map<string, string>;
}

const ENTRY_AFTER = { cashAfter: 0, cardAfter: 0 };

export async function loadJobMoney(orderId: string, vehicleId?: string): Promise<JobMoney> {
  const [byJob, byCar, cats] = await Promise.all([moneyOf({ orderId }), vehicleId ? moneyOf({ vehicleId }) : Promise.resolve({ incomes: [], expenses: [] }), db.expenseCategories.toArray()]);
  const incomes = new Map([...byCar.incomes, ...byJob.incomes].map((i) => [i.id, i]));
  const expenses = new Map([...byCar.expenses, ...byJob.expenses].map((e) => [e.id, e]));
  const entries: LedgerEntry[] = [...[...incomes.values()].map(incomeEntry), ...[...expenses.values()].map(expenseEntry)].map((e) => ({ ...e, ...ENTRY_AFTER }));
  const visits = moneyByVisit(entries, orderId);
  const ids = visits.flatMap((v) => (v.orderId && !v.here ? [v.orderId] : []));
  const lenderIds = [...new Set([...expenses.values()].flatMap((e) => (e.lenderId ? [e.lenderId] : [])))];
  const [orders, proofs, lenders] = await Promise.all([db.orders.bulkGet(ids), proofsByEntry(entries.map((e) => e.id)), db.lenders.bulkGet(lenderIds)]);
  const jobs = new Map(orders.flatMap((o) => (o ? [[o.id, { number: o.number, at: o.arrivedAt ?? o.createdAt }] as const] : [])));
  const photos = new Map([...proofs].map(([entryId, list]) => [entryId, list.map((m: Media) => ({ id: m.id, kind: paperKindOf(m), entryId }))] as const));
  const names = new Map(lenders.flatMap((l) => (l ? [[l.id, l.name] as const] : [])));
  const owedTo = new Map([...expenses.values()].flatMap((e) => (e.lenderId && names.get(e.lenderId) ? [[e.id, names.get(e.lenderId)!] as const] : [])));
  return { visits, cats, photos, jobs, owedTo };
}
