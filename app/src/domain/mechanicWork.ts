import { canMarkDone } from './items';
import type { JobStatus } from './jobStatus';
import type { Order, OrderItem, Stage } from './types';

/*
 * What a mechanic moves of a job on his own device (features/mechanic): the steps of the work itself, one after another. An agreement, a
 * handover, a closing are not his — the server takes none of them from him (server/src/cloud/mechanic.mjs, `WORK`).
 */
const NEXT: Partial<Record<Stage, Stage>> = { intake: 'diagnostics', diagnostics: 'in_progress', awaiting_parts: 'in_progress', in_progress: 'quality_check', quality_check: 'ready' };

const SHUT = new Set<Stage>(['delivered', 'closed', 'cancelled']);
/** Nothing in it changes any more: locked, given back, in the archive. */
export const workShut = (o: Pick<Order, 'stage' | 'locked' | 'closedAt' | 'deliveredAt' | 'archivedAt'>): boolean => !!o.locked || !!o.closedAt || !!o.deliveredAt || !!o.archivedAt || SHUT.has(o.stage);

/** A job on his list: a car here and not given back yet. */
export const onWorkList = (o: Pick<Order, 'stage' | 'closedAt' | 'deliveredAt' | 'archivedAt'>): boolean => o.stage !== 'booked' && !SHUT.has(o.stage) && !o.closedAt && !o.deliveredAt && !o.archivedAt;

/** The next step, and what it waits for: lines agreed to work on, all of them done. */
export function nextWorkStep(o: Pick<Order, 'stage' | 'locked' | 'closedAt' | 'deliveredAt' | 'archivedAt'>, items: OrderItem[]): { to: Stage; waits?: 'stageErr.nothingApproved' | 'stageErr.workNotDone' } | undefined {
  const to = workShut(o) ? undefined : NEXT[o.stage];
  if (!to) return undefined;
  const agreed = items.filter(canMarkDone);
  if (to === 'in_progress' && !agreed.length) return { to, waits: 'stageErr.nothingApproved' };
  if (to === 'quality_check' && agreed.some((i) => !i.done)) return { to, waits: 'stageErr.workNotDone' };
  return { to };
}

/** The way back: the check found a fault, or «Готова» was a slip — into work again. */
export const mayGoBack = (o: Parameters<typeof workShut>[0]): boolean => !workShut(o) && (o.stage === 'quality_check' || o.stage === 'ready');

/** What of a job's lines is his to do: agreed. What is not agreed yet is told apart from it; what the customer refused is not told at all. */
export function workLines(items: OrderItem[]): { agreed: OrderItem[]; waiting: OrderItem[] } {
  return { agreed: items.filter(canMarkDone), waiting: items.filter((i) => i.approvalState === 'draft' || i.approvalState === 'pending') };
}

/**
 * The mechanic's word for the manager: he passed the job on to the check, or finished it. Over «В работе» alone — the facts of the lines
 * and the money say their own first, and an invoice says it is ready by itself.
 */
export function mechanicSaid(o: Pick<Order, 'stage'>, s: Pick<JobStatus, 'kind' | 'hold'>): 'quality_check' | 'ready' | undefined {
  return !s.hold && (s.kind === 'work' || s.kind === 'inspect') && (o.stage === 'quality_check' || o.stage === 'ready') ? o.stage : undefined;
}
