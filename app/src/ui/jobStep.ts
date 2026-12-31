/*
 * v1.149: a job opened from outside at its next step (the customer's card — its black button): the step is left here before the job's
 * screen opens, and the job (features/job/JobPage.tsx) does what its own button does once it is drawn — a price, the quote, «Готово», a
 * line. Every one of them opens a sheet; nothing is written or sent by itself.
 */
export type JobStepAsk = 'add' | 'price' | 'toClient' | 'finish';

let pending: { orderId: string; step: JobStepAsk; at: number } | undefined;

/** The step to open the job at (a few seconds — not a job opened much later). */
export function stepWhenOpen(orderId: string, step: JobStepAsk): void {
  pending = { orderId, step, at: Date.now() };
}

const waits = (orderId: string) => !!pending && pending.orderId === orderId && Date.now() - pending.at < 15_000;
export const jobStepWaits = (orderId: string | undefined): boolean => !!orderId && waits(orderId);

/** The step left for this job — taken once. */
export function takeJobStep(orderId: string): JobStepAsk | undefined {
  if (!waits(orderId)) return undefined;
  const step = pending!.step;
  pending = undefined;
  return step;
}
