/*
 * v1.139 (the audit of 30/12, №26): a job taken off the board with its invoice unpaid was seen nowhere — «Долги» has only the cars that
 * left. What is still open on it, asked at the moment it goes to the archive. Pure; read by services/archiveCheck.ts.
 */
export type OpenMoney =
  /** An invoice out, not paid whole: on credit (the car can leave so), or the invoice cancelled (nothing was paid on it). */
  /** (`signed` — a debt he signed before, the car back since: it goes on it again, no new signature) */
  | { kind: 'invoice'; fils: number; debt: boolean; cancel: boolean; signed?: true }
  /** No invoice, and money went out for the job. */
  | { kind: 'spent'; fils: number }
  /** No invoice, nothing bought, and the customer's money taken. */
  | { kind: 'prepaid'; fils: number };

export function openMoney(f: { invoiced: boolean; dueFils: number; paidFils: number; spentFils: number; canDebt: boolean; canCancel: boolean; signed?: boolean }): OpenMoney | undefined {
  if (f.invoiced) return f.dueFils > 0 ? { kind: 'invoice', fils: f.dueFils, debt: f.canDebt, cancel: f.canCancel && f.paidFils === 0 && !f.signed, ...(f.signed ? { signed: true as const } : {}) } : undefined;
  return f.spentFils > 0 ? { kind: 'spent', fils: f.spentFils } : f.paidFils > 0 ? { kind: 'prepaid', fils: f.paidFils } : undefined;
}
