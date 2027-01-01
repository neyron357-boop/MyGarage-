import { discountOutgrows } from './discount';
import { activeInvoice } from './invoice';
import { isAwaitingClient, itemAmounts } from './items';
import type { Invoice, Order, OrderItem, Stage } from './types';

/**
 * Where a job stands for the manager — the one thing to do with it now. It is read from the job's
 * facts (lines, answers, invoice, money), not typed in: the app moves the job along by itself.
 *
 * booked — an appointment · look — the car is here, the mechanic looks · price — lines the customer
 * has not heard yet · wait — sent, waiting for the answer · work — agreed, being done · pay — invoice
 * out, money due · out — nothing due, hand the car over · debt — gone with money due.
 */
export type Phase = 'booked' | 'look' | 'price' | 'wait' | 'work' | 'pay' | 'out' | 'debt' | 'closed' | 'cancelled';

export interface FlowFacts {
  order: Pick<Order, 'stage' | 'outcome'>;
  items: OrderItem[];
  invoices: Invoice[];
  /** Money still due (invoice or agreed total minus payments). */
  dueFils: number;
  /**
   * v1.52: whether the customer is asked before the work (domain/jobStatus.ts `consentOf`) — not asked (a company), priced lines
   * are work at once: no «Клиенту», «Готово» invoices them. None — asked, as before.
   */
  consent?: 'ask' | 'none';
}

const billable = (i: OrderItem) => i.kind !== 'discount';
/** A line that costs the customer nothing on purpose: the customer's own part, or 0 typed by hand (v1.100.3). */
export const freeLine = (i: Pick<OrderItem, 'customerSupplied' | 'zeroByHand'>): boolean => !!i.customerSupplied || !!i.zeroByHand;

/** A line with no price yet (not the customer's own part, not 0 typed by hand). */
export const unpriced = (i: OrderItem): boolean => !freeLine(i) && itemAmounts(i).gross === 0;

/**
 * A draft the garage has not confirmed yet (v0.88): shown on the job, out of the quote, the invoice and every total.
 */
export const isUnconfirmed = (i: Pick<OrderItem, 'approvalState' | 'unconfirmed'>): boolean => i.approvalState === 'draft' && i.unconfirmed === true;
/**
 * A draft of a group that is not the job's (v1.45, domain/lineGroups.ts): out of every total like an unconfirmed line, shown on its
 * own group's tab — not marked «?» there.
 */
export const isAside = (i: Pick<OrderItem, 'approvalState' | 'unconfirmed'>): boolean => i.approvalState === 'draft' && i.unconfirmed === 'group';
/** A draft that goes to the customer with the next quote (not an unconfirmed one). */
export const isToSend = (i: Pick<OrderItem, 'approvalState' | 'unconfirmed'>): boolean => i.approvalState === 'draft' && !i.unconfirmed;

/**
 * Lines that still count: not declined and not cancelled — and not unconfirmed (v0.88). Every line gone — none: the discount kept for
 * them (v1.154.1, it is back with the first of them) is off nothing, no «−50.00» of an empty job — nor a «0.00» one of lines gone.
 */
export function liveLines(items: OrderItem[]): OrderItem[] {
  const live = items.filter((i) => isToSend(i) || i.approvalState === 'pending' || i.approvalState === 'approved');
  return live.some(billable) ? live.filter((i) => billable(i) || itemAmounts(i).gross !== 0) : [];
}

/** The lines the customer has not been told of: those that go with the next quote (the discount goes with any). */
export const newLines = (items: OrderItem[]): OrderItem[] => liveLines(items).filter((i) => billable(i) && isToSend(i));

/**
 * The quote he can be reminded of (v1.154.1): the last one with lines that wait for his answer — none while the job has something new, or
 * a line priced anew: the reminder asks for a «yes» to the old sum (v1.152 on the job; the customer's card and «Зам» ask here too) — nor
 * while an amount off is more than what is left of it: there is no sum to say until the discount is put right.
 */
export function quoteToRemind<V extends { id: string }>(items: OrderItem[], versions: V[]): V | undefined {
  if (newLines(items).length || discountOutgrows(items)) return undefined;
  const waiting = new Set(items.filter(isAwaitingClient).map((i) => i.lastVersionId));
  return versions.filter((v) => waiting.has(v.id)).at(-1);
}

/** The lines a job's screen lists (v0.88): those that count, and the unconfirmed ones among them, in their order. */
export function jobLines(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => i.approvalState === 'draft' || i.approvalState === 'pending' || i.approvalState === 'approved');
}

export function jobPhase(f: FlowFacts): Phase {
  const { stage } = f.order;
  if (stage === 'cancelled') return 'cancelled';
  if (stage === 'closed') return 'closed';
  if (stage === 'booked') return 'booked';
  if (stage === 'delivered') return f.dueFils > 0 ? 'debt' : 'out';
  if (activeInvoice(f.invoices)) return f.dueFils > 0 ? 'pay' : 'out';
  if (f.items.some(isAwaitingClient)) return 'wait';
  // Not asked (v1.52): only a line without a price waits for the manager — the priced ones are being done.
  const asked = f.consent !== 'none';
  if (f.items.some((i) => isToSend(i) && billable(i) && (asked || unpriced(i)))) return 'price';
  if (f.items.some((i) => (i.approvalState === 'approved' || isToSend(i)) && billable(i))) return 'work';
  // The customer refused the repair: nothing left to do but hand the car back.
  if (f.order.outcome === 'repair_declined') return 'out';
  return 'look';
}

/** Nothing to charge for: no line that still counts has an amount (a discount is of the lines, none by itself). */
export function nothingToBill(items: OrderItem[]): boolean {
  return !liveLines(items).some((i) => billable(i) && itemAmounts(i).gross !== 0);
}

const WALK: Stage[] = ['intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress'];

/**
 * The stage a job should stand on for its phase (null — leave it). Jobs only move forward by
 * themselves: agreed work waits for its parts, then is "in progress".
 */
export function flowStage(stage: Stage, phase: Phase, partsOk: boolean): Stage | null {
  const at = WALK.indexOf(stage);
  if (at < 0) return null;
  const ahead = (s: Stage) => (at < WALK.indexOf(s) ? s : null);
  switch (phase) {
    case 'look':
    case 'price':
      return ahead('diagnostics');
    case 'wait':
      return ahead('awaiting_approval');
    case 'work': {
      // Once the work has started it stays "in progress": a part still on its way does not pull it back.
      if (stage === 'in_progress') return null;
      const want: Stage = partsOk ? 'in_progress' : 'awaiting_parts';
      return want === stage ? null : want;
    }
    default:
      return null;
  }
}

/** The next stage to try on the way from `stage` to `want` when the direct move is not allowed. */
export function stepToward(stage: Stage, want: Stage): Stage | null {
  const at = WALK.indexOf(stage);
  const to = WALK.indexOf(want);
  return at >= 0 && to > at + 1 ? WALK[at + 1] : null;
}

/** When anything last happened on a job (its stage, a line, a payment, a photo, the journal): the board puts the freshest first. */
export function lastChange(j: {
  order: { createdAt: string; updatedAt?: string; stageChangedAt?: string };
  events?: { at: string }[];
  items?: { createdAt: string; doneAt?: string; orderedAt?: string; receivedAt?: string }[];
  payments?: { receivedAt: string }[];
  media?: { createdAt: string }[];
  notes?: { createdAt: string }[];
}): string {
  let last = j.order.createdAt;
  const see = (at?: string) => {
    if (at && at > last) last = at;
  };
  see(j.order.updatedAt);
  see(j.order.stageChangedAt);
  j.events?.forEach((e) => see(e.at));
  j.items?.forEach((i) => [i.createdAt, i.doneAt, i.orderedAt, i.receivedAt].forEach(see));
  j.payments?.forEach((p) => see(p.receivedAt));
  j.media?.forEach((m) => see(m.createdAt));
  j.notes?.forEach((n) => see(n.createdAt));
  return last;
}

/**
 * The day a job left the board — the archive's date: a closed one — the day the car was handed over (one that
 * left on credit keeps that day, not the day it was paid off), a cancelled one — the day it was cancelled, one
 * still open — the day it was taken off by hand.
 */
export function leftBoardAt(o: Pick<Order, 'stage' | 'deliveredAt' | 'closedAt' | 'archivedAt' | 'stageChangedAt'>): string {
  if (o.stage === 'closed') return o.deliveredAt ?? o.closedAt ?? o.stageChangedAt;
  if (o.stage === 'cancelled') return o.stageChangedAt;
  return o.archivedAt ?? o.stageChangedAt;
}
