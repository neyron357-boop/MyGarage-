import type { FeedInvoice } from './types';

/*
 * The invoices as the owner looks at them (v1.112): how each stands, and the sums over them. A cancelled one is in none of the sums.
 */

/**
 * How it stands today: paid · paid in part · to be paid by a day · that day is past · not paid yet (the car is still in the garage) ·
 * closed without payment · cancelled.
 */
export type Stand = 'paid' | 'part' | 'due' | 'late' | 'open' | 'free' | 'off';
export function standOf(i: Pick<FeedInvoice, 'st' | 'by'>, today: string): Stand {
  if (i.st === 'paid' || i.st === 'free' || i.st === 'off') return i.st;
  if (i.by && i.by < today) return 'late';
  if (i.st === 'part') return 'part';
  return i.by ? 'due' : 'open';
}

export type InvoiceSide = 'all' | 'due' | 'paid' | 'free';
/** Still to pay · paid · nothing to pay, and it was not paid (closed without payment). */
export const sideOfInvoice = (i: Pick<FeedInvoice, 'st'>): Exclude<InvoiceSide, 'all'> | 'off' => (i.st === 'part' || i.st === 'open' ? 'due' : i.st);

/** All of them, the newest first. */
export const invoicesOf = (by: Record<string, FeedInvoice[]>): FeedInvoice[] =>
  Object.keys(by)
    .sort((a, b) => b.localeCompare(a))
    .flatMap((m) => [...by[m]].reverse());

/**
 * What a list came to — always what was paid (`got`: of those paid in part too) + what is left to pay (`due`) + what was let go
 * (`gone`) —, and how many of each.
 */
export interface InvoiceSums {
  n: number;
  f: number;
  got: number;
  due: number;
  gone: number;
  unpaid: number;
  paid: number;
  free: number;
}
export function invoiceSums(list: readonly FeedInvoice[]): InvoiceSums {
  const s: InvoiceSums = { n: 0, f: 0, got: 0, due: 0, gone: 0, unpaid: 0, paid: 0, free: 0 };
  for (const i of list) {
    const side = sideOfInvoice(i);
    if (side === 'off') continue;
    s.n++;
    s.f += i.f;
    s.got += i.paid;
    s.due += i.due;
    s.gone += i.f - i.paid - i.due;
    s[side === 'due' ? 'unpaid' : side]++;
  }
  return s;
}

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
/** Every word typed is in it: whose, which car, its plate, its number, what was done, its sum. */
export function findInvoices(list: readonly FeedInvoice[], q: string): FeedInvoice[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((i) => {
    const text = plain([i.n, i.who, i.car, i.plate, ...i.lines.flatMap((l) => [l.n, l.x])].filter(Boolean).join(' '));
    const sum = (i.f / 100).toFixed(2);
    return words.every((w) => {
      if (text.includes(w)) return true;
      const n = w.replace(/,/g, '');
      return /^\d{2,}(\.\d*)?$/.test(n) && (n.includes('.') ? sum.startsWith(n) : sum.startsWith(`${n}.`));
    });
  });
}
