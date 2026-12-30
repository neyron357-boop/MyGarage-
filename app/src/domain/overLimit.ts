import type { Expense } from './types';

/** What the app itself wrote there to get past the limit — a receipt in hand is spent already (nothing of the kind is written since v1.140). */
const BY_APP = new Set(['receipt', 'Money Tracker']);

/** Why an expense went over its category's limit — in a person's own words only (v1.140, the audit of 30/12, №42: «⚠ receipt» on every scan). */
export function limitWords(e: Pick<Expense, 'overLimitComment' | 'note'>): string | undefined {
  const w = e.overLimitComment?.trim();
  return !w || BY_APP.has(w) || w === e.note?.trim() ? undefined : w;
}
