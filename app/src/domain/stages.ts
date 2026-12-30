import type { Order, OrderItem, Stage, Payment } from './types';
import { nothingToBill } from './flow';
import { isAwaitingClient } from './items';

export const STAGES: Stage[] = [
  'booked',
  'intake',
  'diagnostics',
  'awaiting_approval',
  'awaiting_parts',
  'in_progress',
  'quality_check',
  'ready',
  'delivered',
  'closed',
];

/** Stages that appear as columns on the board. */
export const BOARD_STAGES: Stage[] = [
  'booked',
  'intake',
  'diagnostics',
  'awaiting_approval',
  'awaiting_parts',
  'in_progress',
  'quality_check',
  'ready',
  'delivered',
];

export interface StageContext {
  order: Order;
  items: OrderItem[];
  /** The intake act is saved (signed by the customer or not). */
  intakeDone: boolean;
  sentVersions: number;
  amountDueFils: number;
  debtSigned: boolean;
  qcComplete: boolean;
  /** An active (not credited) invoice exists. */
  invoiced: boolean;
  /** An invoice was cancelled by a credit note and the new one is not out yet (`reissueDue`). */
  reissue?: boolean;
}

export type TransitionCheck = { ok: true } | { ok: false; reason: string };

/**
 * Forward moves. Besides the detailed path, every working stage may go straight to "closed" once the
 * invoice is issued and paid (or a debt signed): the quick path "check-in → invoice → payment".
 */
const FORWARD: Record<Stage, Stage[]> = {
  booked: ['intake', 'cancelled'],
  intake: ['diagnostics', 'ready', 'closed'],
  diagnostics: ['awaiting_approval', 'ready', 'closed'],
  awaiting_approval: ['awaiting_parts', 'in_progress', 'ready', 'closed'],
  awaiting_parts: ['in_progress', 'ready', 'closed'],
  in_progress: ['awaiting_parts', 'quality_check', 'ready', 'closed'],
  quality_check: ['ready', 'closed'],
  ready: ['delivered', 'closed'],
  delivered: ['closed'],
  closed: [],
  cancelled: [],
};

export function stageIndex(s: Stage): number {
  return STAGES.indexOf(s);
}

/** Going back is allowed (with a reason) between diagnostics and ready. */
export function isBackward(from: Stage, to: Stage): boolean {
  const fi = stageIndex(from);
  const ti = stageIndex(to);
  return (
    fi > ti &&
    ti >= stageIndex('diagnostics') &&
    fi <= stageIndex('ready') &&
    from !== 'cancelled' &&
    to !== 'cancelled'
  );
}

function approvedParts(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => i.kind === 'part' && i.approvalState === 'approved' && !i.customerSupplied);
}

/**
 * Nothing holds the work for its parts (v1.52.1, the status audit 05/12, С4 — the owner: «привозим в тот же день»; «Заказано» was
 * marked 12 times in three weeks): only a part said to be ordered and on its way (by «Заказать», or by hand) holds it — a part
 * nobody marked is not «missing».
 */
export function partsReady(items: OrderItem[]): boolean {
  return !approvedParts(items).some((i) => i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit');
}

export function checkTransition(from: Stage, to: Stage, ctx: StageContext): TransitionCheck {
  if (from === to) return { ok: false, reason: 'stageErr.same' };
  if (isBackward(from, to)) return { ok: true };
  if (!FORWARD[from].includes(to)) return { ok: false, reason: 'stageErr.notAllowed' };
  const approved = ctx.items.filter((i) => i.approvalState === 'approved');
  switch (to) {
    case 'cancelled':
      return { ok: true };
    case 'intake':
      return { ok: true };
    case 'diagnostics':
      // The intake act is optional: the mechanic may look at the car right after check-in.
      return { ok: true };
    case 'awaiting_approval':
      return ctx.sentVersions > 0 ? { ok: true } : { ok: false, reason: 'stageErr.noVersionSent' };
    case 'awaiting_parts':
      return approved.length > 0 ? { ok: true } : { ok: false, reason: 'stageErr.nothingApproved' };
    case 'in_progress':
      if (approved.length === 0) return { ok: false, reason: 'stageErr.nothingApproved' };
      return partsReady(ctx.items) ? { ok: true } : { ok: false, reason: 'stageErr.partsMissing' };
    case 'quality_check':
      if (ctx.items.some(isAwaitingClient)) return { ok: false, reason: 'stageErr.awaitingClient' };
      return approved.every((i) => i.done) ? { ok: true } : { ok: false, reason: 'stageErr.workNotDone' };
    case 'ready':
      // Quick path: an issued invoice means the work is done and the car waits for payment / pickup.
      if (ctx.invoiced) return { ok: true };
      if (from === 'awaiting_approval') {
        return ctx.order.outcome === 'repair_declined' ? { ok: true } : { ok: false, reason: 'stageErr.notAllowed' };
      }
      return ctx.qcComplete ? { ok: true } : { ok: false, reason: 'stageErr.qcIncomplete' };
    case 'delivered':
      // Gone: paid, or with a signed debt (no hand-over act — it is optional, as the intake one).
      return ctx.amountDueFils <= 0 || ctx.debtSigned ? { ok: true } : { ok: false, reason: 'stageErr.unpaid' };
    case 'closed':
      // Closed without payment and without a debt: whatever was due is let go (services/flow.ts closeUnpaid).
      if (ctx.order.waived) return { ok: true };
      // The invoice changed and the new one not issued: «Готово» first, whatever was paid (audit 25/11).
      if (ctx.reissue && !nothingToBill(ctx.items)) return { ok: false, reason: 'stageErr.noInvoice' };
      if (from === 'delivered') return ctx.amountDueFils <= 0 ? { ok: true } : { ok: false, reason: 'stageErr.unpaid' };
      // Quick path: the car leaves with an issued invoice that is paid, or with a signed debt.
      // Nothing to charge for (the customer refused the repair, a free look): the car just leaves.
      if (!ctx.invoiced) return nothingToBill(ctx.items) ? { ok: true } : { ok: false, reason: 'stageErr.noInvoice' };
      return ctx.amountDueFils <= 0 || ctx.debtSigned ? { ok: true } : { ok: false, reason: 'stageErr.unpaid' };
    default:
      return { ok: false, reason: 'stageErr.notAllowed' };
  }
}

/** Where a car can leave from with an invoice: the workshop's stages (the invoice makes "ready" reachable from each). */
export const LEAVES_FROM: readonly Stage[] = ['intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check', 'ready'];

/**
 * v1.138 (the owner's «Принять и выдать»; the audit of 30/12, №8: 45 of 59 cars left within two minutes of the payment, by a second
 * tap): this payment settles the invoice of a car still here — it can be handed over with it. A part of the sum, an advance, a refund,
 * a booking, a car gone on credit already (its payment closes it by itself), an invoice open for changes — not.
 */
export function leavesPaid(x: { kind: Payment['kind']; stage: Stage; invoiced: boolean; reissue: boolean; dueFils: number; recordedFils: number }): boolean {
  return x.kind === 'payment' && x.invoiced && !x.reissue && LEAVES_FROM.includes(x.stage) && x.dueFils > 0 && x.recordedFils >= x.dueFils;
}

/**
 * A job in the workshop (or gone with a debt) can be closed without payment and without a debt when
 * money is due on it: the car leaves, nothing is owed.
 */
export function canCloseUnpaid(stage: Stage, dueFils: number): boolean {
  return dueFils > 0 && !['booked', 'closed', 'cancelled'].includes(stage);
}

/**
 * A closed or cancelled job can be brought back (closed by mistake, the car came back) — history carried
 * over from the old system too: it then goes on as a job of the app (services/flow.ts reopenJob).
 */
export function canReopen(order: Pick<Order, 'stage'>): boolean {
  return order.stage === 'closed' || order.stage === 'cancelled';
}

/**
 * A car gone with money owed, back in the workshop (v1.104.1, замечание №104: «добавить возможность обратно вставить в работу»):
 * it came back for more work, or went by mistake. The job goes back to work as a reopened one (services/flow.ts reopenJob); its
 * invoice, payments and the debt signed stay as they are — the signed debt lets it go again with what it owes then.
 */
export function canBackToWork(order: Pick<Order, 'stage'>): boolean {
  return order.stage === 'delivered';
}

/**
 * Where a reopened job stands: invoiced — "ready" (to pay or to hand over); an appointment cancelled
 * before the car came — an appointment again; otherwise back in the workshop (its lines move it on).
 */
export function reopenStage(order: Pick<Order, 'stage' | 'arrivedAt'>, invoiced: boolean): Stage {
  if (invoiced) return 'ready';
  if (order.stage === 'cancelled' && !order.arrivedAt) return 'booked';
  return 'diagnostics';
}
