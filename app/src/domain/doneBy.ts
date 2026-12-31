import type { OrderItem, Outsource } from './types';

/*
 * Who does a line of work — the garage itself or a contractor — and the money that goes with it (v1.154.1): what a contractor charges is
 * the line's cost, so it goes when he does. The same for the swipe, the line's sheet and the agreed line's chips. Pure.
 */

const FIELDS = ['outsource', 'costPriceFils', 'purchaseVatFils', 'costAi', 'costBy', 'costFrom', 'ownCost'] as const;
export type DoneBy = Pick<OrderItem, (typeof FIELDS)[number]>;

/** All of it as it stands now, each field named — what «Отменить» puts back. */
export const doneByOf = (i: DoneBy): DoneBy => Object.fromEntries(FIELDS.map((f) => [f, i[f]])) as DoneBy;

/** Nothing bought outside: the contractor's price, his VAT and where that price came from. */
const NO_COST: DoneBy = { costPriceFils: undefined, purchaseVatFils: undefined, costAi: undefined, costBy: undefined, costFrom: undefined };

/**
 * What changes on the line when it is handed to `to` (undefined — the garage does it itself). Ours — no contractor's price is left. Another
 * contractor — not at the price of the one before (paid already — the price paid stays, his name put right); the first one named takes the
 * price typed before his name. A part's cost is its purchase, not a contractor's: not touched.
 */
export function handOverPatch(i: Pick<OrderItem, 'kind'> & DoneBy, to: Outsource | undefined): Partial<DoneBy> {
  if (i.kind === 'part') return { outsource: to };
  if (!to) return { outsource: undefined, ...NO_COST };
  const before = i.outsource?.expenseId ? undefined : i.outsource?.supplierId;
  return { outsource: to, ownCost: undefined, ...(before && before !== to.supplierId ? NO_COST : {}) };
}
