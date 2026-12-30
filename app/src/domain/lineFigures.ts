import { itemAmounts, itemCostPaid } from './items';
import { roundFils } from './money';
import type { OrderItem } from './types';

/**
 * A line's money as its card and «+ Цена» show it (the line-items rework, 18/12/2026: one count for both editors, as each had its
 * own). What the customer pays (with VAT, the line's own discount taken off); what it costs us (the cost × the quantity, the seller's
 * VAT on top unless he charged none — v1.87); what stays — **with VAT**, as the job's profit counts it (`domain/profit.ts`, v0.22, the
 * owner's decision: every sum with VAT), and its share of what the customer pays (the margin, not the markup: of 273 paid for a
 * cost of 210 — 63, 23 %; the markup chips say +30 % — the price over the cost without VAT).
 * Without VAT it would be 60 (260 − 200) — the owner's check (OwnerCheck, v1.56.10) says that one, with its VAT beside it; the card
 * keeps the job's way. Nothing here is new arithmetic: `itemAmounts` and `itemCostPaid` are the documents' and the profit's.
 */
export interface LineFigures {
  /** What the customer pays for the line: with VAT, its VAT, without it. None — no price yet. */
  client?: { gross: number; vat: number; net: number };
  /** What it costs us: with the seller's VAT, that VAT, the cost alone. None — no cost typed (or a line with no cost). */
  cost?: { gross: number; vat: number; net: number };
  /** What stays, with VAT; its share of the customer's sum, %. None — not both known. */
  profit?: { fils: number; pct?: number };
}

/**
 * v1.137 (the audit of 30/12, №22): how much a line loses — what it costs us over what the customer pays, both with VAT, as its card counts
 * it; 0 — it does not, or not both are known. Given free on purpose (0 AED) or out of the job — not a loss to shout about.
 */
export function lineLoss(i: OrderItem): number {
  if (i.kind === 'discount' || i.customerSupplied || i.costPriceFils === undefined || (i.kind !== 'part' && !i.outsource) || i.approvalState === 'declined' || i.approvalState === 'cancelled') return 0;
  const gross = itemAmounts(i).gross;
  return gross > 0 ? Math.max(0, itemCostPaid(i) - gross) : 0;
}

export function lineFigures(a: {
  kind: 'part' | 'labor';
  /** Work done outside: what we pay them is its cost (their VAT on top, v1.87). */
  outsource?: OrderItem['outsource'];
  qty: number;
  priced: Pick<OrderItem, 'unitPriceFils' | 'vatRateBp'> & Partial<Pick<OrderItem, 'unitGrossFils'>>;
  lineOff?: OrderItem['lineOff'];
  /** The line has a cost to count: a part, work outside. */
  costs: boolean;
  /** The cost of one, without VAT, as typed (none — not typed). */
  cost?: number;
  /** The seller's VAT the line keeps: 0 — he charged none; none — at the line's rate (`keptBuyVat`). */
  purchaseVatFils?: number;
}): LineFigures {
  const qty = a.qty || 1;
  const priced = a.priced.unitPriceFils > 0 || (a.priced.unitGrossFils ?? 0) > 0;
  const amounts = priced ? itemAmounts({ kind: a.kind, qty, ...a.priced, lineOff: a.lineOff } as OrderItem) : undefined;
  const client = amounts ? { gross: amounts.gross, vat: amounts.vat, net: amounts.gross - amounts.vat } : undefined;
  let cost: LineFigures['cost'];
  if (a.costs && a.cost !== undefined) {
    const gross = itemCostPaid({ kind: a.kind, outsource: a.kind === 'part' ? undefined : (a.outsource ?? { state: 'todo' }), costPriceFils: a.cost, qty, vatRateBp: a.priced.vatRateBp, purchaseVatFils: a.purchaseVatFils });
    const net = roundFils(a.cost * qty);
    cost = { gross, vat: gross - net, net };
  }
  const profit = client && cost ? { fils: client.gross - cost.gross, pct: client.gross > 0 ? Math.round(((client.gross - cost.gross) / client.gross) * 100) : undefined } : undefined;
  return { client, cost, profit };
}
