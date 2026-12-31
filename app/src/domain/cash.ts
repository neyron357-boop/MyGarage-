import type { CashMovement, Payment } from './types';

export function cashTotals(movements: CashMovement[]): { inFils: number; outFils: number } {
  let inFils = 0;
  let outFils = 0;
  for (const m of movements) {
    if (m.direction === 'in') inFils += m.amountFils;
    else outFils += m.amountFils;
  }
  return { inFils, outFils };
}

export function expectedCash(openingFils: number, movements: CashMovement[]): number {
  const t = cashTotals(movements);
  return openingFils + t.inFils - t.outFils;
}

/**
 * Card and transfer payments (refunds subtract); cash is in the cash box, money the owner took (`outside`) is in neither; a
 * cheque (v1.71) is not money the terminal or the bank shows that day — in neither either.
 */
export function nonCashTotals(payments: Payment[]): { card: number; transfer: number } {
  const out = { card: 0, transfer: 0 };
  for (const p of payments) {
    if (p.method === 'cash' || p.method === 'outside' || p.method === 'cheque') continue;
    out[p.method] += p.kind === 'refund' ? -p.amountFils : p.amountFils;
  }
  return out;
}

/** What an entry about to be written leaves in the cash box (v1.147): never below zero — what is not there is said as short. */
export function cashLeft(boxFils: number, takesFils: number): { leftFils: number; shortFils: number } {
  const left = boxFils - takesFils;
  return left < 0 ? { leftFils: 0, shortFils: -left } : { leftFils: left, shortFils: 0 };
}
