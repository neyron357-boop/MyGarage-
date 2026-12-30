import type { CashClosing, ClosingMove } from './types';

/*
 * v1.140 (the audit of 30/12, №28): an operation changed, deleted or typed into a day already counted moves that day's difference —
 * the count stays, as it did (v0.23). Which one and by how much is said at once and kept with the count.
 */

/** A count's difference moved: of which day, what it was and is. */
export interface ClosingShift {
  id: string;
  date: string;
  was: number;
  now: number;
}

/** One more change of the count's difference: one line an operation; brought back to where it was («Отменить») — no line. */
export function noteMove(list: ClosingMove[] | undefined, m: ClosingMove): ClosingMove[] | undefined {
  const had = list?.find((x) => x.key === m.key);
  const byFils = (had?.byFils ?? 0) + m.byFils;
  const rest = (list ?? []).filter((x) => x.key !== m.key);
  const next = byFils ? [...rest, { ...m, what: m.what ?? had?.what, byFils }] : rest;
  return next.length ? next : undefined;
}

/** The operations changed since the count are the whole of its difference. */
export const movesExplain = (c: Pick<CashClosing, 'diffFils' | 'moved'>): boolean => c.diffFils !== 0 && (c.moved ?? []).reduce((s, m) => s + m.byFils, 0) === c.diffFils;
