import type { LedgerEntry } from './ledger';

/*
 * A job's «Расходы» tab (v1.100, the owner's note #96: «создать справа от истории ещё одну вкладку расходы… такой список уже есть по
 * кнопке авто, нужно оттуда перенести в эту вкладку, с инвойсами и т. д. И с удобным просмотром»): the car's money outside its
 * invoices — parts bought, sublet work, other income — by visit: this job first, then the car's other visits, newest first, then
 * what is the car's without a job. Sums of each, and of them all.
 */

export interface VisitMoney {
  /** The job the money is for; none — the car's own (no job). */
  orderId?: string;
  /** This job (the one on the screen). */
  here: boolean;
  /** Newest first. */
  entries: LedgerEntry[];
  outFils: number;
  inFils: number;
}

const newestFirst = (a: LedgerEntry, b: LedgerEntry) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

/** The money by visit: this job's first (always there, even empty), the other jobs by their newest entry, the car's own last. */
export function moneyByVisit(entries: readonly LedgerEntry[], orderId: string): VisitMoney[] {
  const by = new Map<string, LedgerEntry[]>();
  const seen = new Set<string>();
  for (const e of entries) {
    // one entry once, whichever way it was read (by the car, by the job)
    const key = `${e.source}:${e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = e.orderId ?? '';
    const list = by.get(k);
    if (list) list.push(e);
    else by.set(k, [e]);
  }
  const visit = (k: string): VisitMoney => {
    const list = (by.get(k) ?? []).slice().sort(newestFirst);
    return {
      ...(k ? { orderId: k } : {}),
      here: k === orderId,
      entries: list,
      outFils: list.reduce((s, e) => s + (e.kind === 'out' ? e.amountFils : 0), 0),
      inFils: list.reduce((s, e) => s + (e.kind === 'in' ? e.amountFils : 0), 0),
    };
  };
  const others = [...by.keys()]
    .filter((k) => k && k !== orderId)
    .map(visit)
    .sort((a, b) => newestFirst(a.entries[0], b.entries[0]));
  return [visit(orderId), ...others, ...(by.has('') ? [visit('')] : [])];
}

/** All of them together. */
export function moneyTotals(visits: readonly VisitMoney[]): { outFils: number; inFils: number; count: number } {
  return visits.reduce((s, v) => ({ outFils: s.outFils + v.outFils, inFils: s.inFils + v.inFils, count: s.count + v.entries.length }), { outFils: 0, inFils: 0, count: 0 });
}
