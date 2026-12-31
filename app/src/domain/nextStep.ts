import { quoteOut } from './autopilot';
import { newLines, unpriced, type Phase } from './flow';
import type { JobStatus } from './jobStatus';
import type { Order, OrderItem } from './types';

/*
 * The next step of a job, as one black button outside the job (v1.149, the customer's card — the owner, 31/12: «Номер 16 вариант 1»,
 * «чёрная кнопка знает следующий шаг, как в заказе: напомнить, взять оплату, позвать забрать»). There is one rule for where a job
 * stands — `jobPhase` (domain/flow.ts), the one the job's own bar is made by; here only what is done about it from outside. Pure.
 */

export type NextStep =
  /** A booked car has come. */
  | 'arrived'
  /** The car is looked at: its first line. */
  | 'add'
  /** A line without a price. */
  | 'price'
  /** Every line priced: the quote to the customer. */
  | 'toClient'
  /** The quote went: a reminder of it. */
  | 'remind'
  /** The work is done: the invoice. */
  | 'finish'
  | 'pay'
  /** Nothing to pay, the car here, the customer not told: to come for it. */
  | 'collect'
  | 'handOver'
  /** What comes next is chosen on the job itself. */
  | 'open';

export interface NextFacts {
  phase: Phase;
  /** Lines that go with the next quote and have no price. */
  unpriced: number;
  /** Options or groups are with the customer: which one he chose is said on the job. */
  chosenThere?: boolean;
  locked?: boolean;
  /** The invoice is open for changes: «Готово» saves them. */
  amending?: boolean;
  /** The customer can be written to. */
  reach: boolean;
  /** Lines he has not been told of (`newLines`): while a quote waits for his answer they come first (v1.154.1). */
  fresh?: number;
  /** There is a quote he has not answered, to remind him of (`quoteToRemind`). */
  quote?: boolean;
  /** An invoice is out (a car that goes back refused has none). */
  invoiced?: boolean;
  /** He was told the car is ready since that invoice. */
  told?: boolean;
  /** The car is not here: it left with the original of this copy, or it is said by hand — nobody is called to come for it (v1.154.1). */
  away?: boolean;
}

/** Lines to tell him of: their prices, then the quote. */
function toTell(f: NextFacts): NextStep {
  if (f.chosenThere || f.locked) return 'open';
  return f.unpriced ? 'price' : 'toClient';
}

export function nextStep(f: NextFacts): NextStep | undefined {
  switch (f.phase) {
    case 'booked':
      return 'arrived';
    case 'look':
      return f.locked ? 'open' : 'add';
    case 'price':
      return toTell(f) === 'toClient' && f.amending ? 'finish' : toTell(f);
    case 'wait':
      if (f.fresh) return toTell(f);
      return f.reach && f.quote ? 'remind' : 'open';
    case 'work':
      return 'finish';
    case 'pay':
    case 'debt':
      return 'pay';
    case 'out':
      return f.invoiced && f.reach && !f.told && !f.away ? 'collect' : 'handOver';
    default:
      return undefined;
  }
}

/** The lines whose price stops the quote — as the job counts them. */
export const pricesMissing = (items: OrderItem[]): number => newLines(items).filter(unpriced).length;
export const chosenOnJob = (order: Order, items: OrderItem[]): boolean => quoteOut(order, items);

/** What was sent to him that said «ready» (the message log's names, services/messages.ts). */
export const READY_WORDS = ['carReady', 'pickUp', 'storageReminder', 'report'];

/** The customer's cars in the garage: the manager's move first, then the cars here before those to come, the late ones, the longest waiting. */
export function nowOrder<T extends { status: JobStatus }>(list: T[]): T[] {
  const mine = (x: T) => Number(x.status.tab === 'me');
  const here = (x: T) => Number(x.status.where === 'here');
  return [...list].sort((a, b) => mine(b) - mine(a) || here(b) - here(a) || Number(b.status.late) - Number(a.status.late) || a.status.since.localeCompare(b.status.since));
}
