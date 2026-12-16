import { roundFils } from './money';
import { fromGross, fromNet, priceFromEntered, vatOf, type Amounts, type LinePrice } from './vat';
import type { DecisionKind, ItemDecision, Lang, OrderItem } from './types';

/** A line's name in the documents' language — work and parts in capitals, as on the garage's invoices. */
export function itemTitle(item: Pick<OrderItem, 'titleRu' | 'titleEn'> & { kind?: OrderItem['kind'] }, lang: Lang): string {
  return lineName((lang === 'ru' ? item.titleRu || item.titleEn : item.titleEn || item.titleRu) || '', item.kind);
}

/** Names of work and parts are in capitals everywhere (also those typed before); a discount keeps its words. */
export function lineName(name: string, kind?: OrderItem['kind']): string {
  return kind === 'discount' ? name : name.toLocaleUpperCase('en');
}

/**
 * The order of a job's lines: those moved by hand by their place, then the rest as they were added — a
 * line added after a move goes to the end. The invoice and the documents list them the same way.
 */
export function byPosition(a: Pick<OrderItem, 'position' | 'createdAt'>, b: Pick<OrderItem, 'position' | 'createdAt'>): number {
  const pa = a.position ?? Number.POSITIVE_INFINITY;
  const pb = b.position ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
}

/**
 * Line amounts. Customer-supplied parts cost the customer nothing; discounts are negative. A price
 * typed with VAT ("VAT in the price") keeps its gross to the fils and its VAT is taken out of it;
 * otherwise VAT is added to the net.
 */
export function itemAmounts(item: OrderItem): Amounts {
  const before = amountsBeforeOff(item);
  const off = item.lineOff;
  if (!off || item.kind === 'discount' || item.customerSupplied || before.gross <= 0) return before;
  // Its own discount (v0.82): off its total with VAT, the VAT taken out of what is left (none on a line without VAT).
  const gross = Math.max(0, 'pctBp' in off ? before.gross - roundFils((before.gross * Math.min(10000, Math.max(0, off.pctBp))) / 10000) : before.gross - Math.min(before.gross, Math.max(0, off.grossFils)));
  return item.vatRateBp > 0 ? fromGross(gross, item.vatRateBp) : fromNet(gross, 0);
}

/** A line's amounts before its own discount (the price × the quantity) — the documents' «price» and «discount». */
export function amountsBeforeOff(item: OrderItem): Amounts {
  if (item.customerSupplied) return fromNet(0, item.vatRateBp);
  const signed = (x: number) => (item.kind === 'discount' ? -Math.abs(x) : x);
  if (item.unitGrossFils !== undefined && item.vatRateBp > 0) {
    return fromGross(signed(roundFils(item.qty * item.unitGrossFils)), item.vatRateBp);
  }
  return fromNet(signed(roundFils(item.qty * item.unitPriceFils)), item.vatRateBp);
}

/** A line's own discount without VAT (v0.82): what its price × quantity loses — 0 without one. */
export function itemOff(item: OrderItem): number {
  return item.lineOff ? amountsBeforeOff(item).net - itemAmounts(item).net : 0;
}

/** One unit's price with VAT, before the line's own discount («2 × 31,50»). */
export function unitGross(item: OrderItem): number {
  return amountsBeforeOff({ ...item, qty: 1 }).gross;
}

/**
 * A cost the seller adds VAT to: a part's, and — v1.87 (the owner's note #65: «в цене закупки услуг такс не добавляется. А оно не
 * всегда без такса, нужно обязательно добавить») — work done outside, what the contractor charges: typed without VAT, as a part's.
 */
export const buyTakesVat = (i: Partial<Pick<OrderItem, 'kind' | 'outsource'>>): boolean => i.kind === 'part' || !!i.outsource;

/**
 * What a line cost the garage, as paid, with VAT. A part's purchase price is typed without VAT (the customer's
 * price is made from it), and the seller adds VAT: the one entered (0 — bought without it), else at the line's
 * rate — the cost counts with VAT at once (v0.31, the user's decision). Work outside — the same since v1.87 (until then: what
 * they charge, as typed, no VAT on it).
 */
export function itemCostPaid(item: Pick<OrderItem, 'costPriceFils' | 'purchaseVatFils' | 'qty'> & Partial<Pick<OrderItem, 'kind' | 'vatRateBp' | 'outsource'>>): number {
  const net = roundFils((item.costPriceFils ?? 0) * item.qty);
  return net + (item.purchaseVatFils ?? (buyTakesVat(item) ? vatOf(net, item.vatRateBp ?? 0) : 0));
}

/**
 * The seller's VAT a line keeps when its cost is typed again (v1.87): 0 — bought without VAT — whatever the cost; an amount written
 * for one cost and quantity — only for the same (another cost — at the line's rate again).
 */
export function keptBuyVat(i: Pick<OrderItem, 'costPriceFils' | 'purchaseVatFils' | 'qty'> | undefined, cost: number | undefined, qty: number): number | undefined {
  if (i?.purchaseVatFils === 0) return 0;
  return i && cost === i.costPriceFils && qty === i.qty ? i.purchaseVatFils : undefined;
}

/** Net line amount. */
export function itemNet(item: OrderItem): number {
  return itemAmounts(item).net;
}

/** Price range (gross) for block B items; for others min = max = actual. */
export function itemRangeGross(item: OrderItem): { min: number; max: number } {
  const actual = itemAmounts(item).gross;
  if (item.block !== 'B' || item.bNeeded === true || item.approvalState === 'approved') return { min: actual, max: actual };
  const min = item.priceMinFils !== undefined ? fromNet(item.priceMinFils, item.vatRateBp).gross : actual;
  const max = item.priceMaxFils !== undefined ? fromNet(item.priceMaxFils, item.vatRateBp).gross : actual;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

/** Block B item where the customer already chose "call me"/"do if needed" and we wait for disassembly. */
export function isAwaitingDisassembly(item: OrderItem): boolean {
  return item.approvalState === 'pending' && item.block === 'B' && !!item.bChoice && item.bNeeded === undefined;
}

/** Item sent to the customer and still without an answer. */
export function isAwaitingClient(item: OrderItem): boolean {
  return item.approvalState === 'pending' && !isAwaitingDisassembly(item);
}

/** Only approved work may be marked as done. */
export function canMarkDone(item: OrderItem): boolean {
  return item.approvalState === 'approved';
}

/**
 * A line whose price can be changed on its sheet: one the customer has seen — waiting for the answer or
 * agreed (a draft is edited whole) — with a price of its own: not a discount, not the customer's own part,
 * not a block B range still open.
 */
export function canReprice(item: OrderItem): boolean {
  if (item.kind === 'discount' || item.customerSupplied) return false;
  if (item.approvalState === 'approved') return true;
  return isAwaitingClient(item) && item.block !== 'B';
}

/** The price to store for a new price per unit with VAT, as the job shows it (kept to the fils: "VAT in the price"). */
export function unitGrossPrice(item: Pick<OrderItem, 'vatRateBp'>, unitGrossFils: number): LinePrice {
  return priceFromEntered(unitGrossFils, item.vatRateBp, item.vatRateBp > 0 ? 'incl' : 'none');
}

export function isActive(item: OrderItem): boolean {
  return item.approvalState !== 'declined' && item.approvalState !== 'cancelled';
}

export interface EstimateSummary {
  fixedGross: number; // certain: block A + everything approved
  minGross: number;
  maxGross: number; // fixed + open block B maximums
  recommendedGross: number; // open block C
  approvedGross: number;
  pendingGross: number; // waiting for the customer
  declinedGross: number;
}

export function summarize(items: OrderItem[]): EstimateSummary {
  const s: EstimateSummary = {
    fixedGross: 0,
    minGross: 0,
    maxGross: 0,
    recommendedGross: 0,
    approvedGross: 0,
    pendingGross: 0,
    declinedGross: 0,
  };
  let bMin = 0;
  let bMax = 0;
  for (const i of items) {
    const g = itemAmounts(i).gross;
    if (i.approvalState === 'cancelled') continue;
    if (i.approvalState === 'declined') {
      s.declinedGross += g;
      continue;
    }
    if (i.approvalState === 'approved') {
      s.approvedGross += g;
      s.fixedGross += g;
      continue;
    }
    if (i.block === 'A') s.fixedGross += g;
    else if (i.block === 'B') {
      const r = itemRangeGross(i);
      bMin += r.min;
      bMax += r.max;
    } else s.recommendedGross += g;
    if (isAwaitingClient(i)) s.pendingGross += i.block === 'B' ? itemRangeGross(i).max : g;
  }
  s.minGross = s.fixedGross + bMin;
  s.maxGross = s.fixedGross + bMax;
  return s;
}

/** Remaining "no-call" limit (gross fils) after items approved by limit. */
export function noCallLimitRemaining(limitFils: number, items: OrderItem[], decisions: ItemDecision[]): number {
  const byId = new Map(items.map((i) => [i.id, i]));
  let used = 0;
  for (const d of decisions) {
    if (d.via !== 'limit' || d.decision !== 'approve') continue;
    const item = byId.get(d.itemId);
    if (item) used += itemAmounts(item).gross;
  }
  return Math.max(0, limitFils - used);
}

/** Patch to apply to an item when the customer decides. */
export function decisionPatch(item: OrderItem, decision: DecisionKind): Partial<OrderItem> {
  switch (decision) {
    case 'approve':
      return { approvalState: 'approved' };
    case 'decline':
      return { approvalState: 'declined' };
    case 'call_me':
    case 'do_if_needed':
      if (item.block !== 'B') throw new Error('B-choice is only valid for block B items');
      return { bChoice: decision };
  }
}

export type BOutcome =
  | { kind: 'not_needed'; patch: Partial<OrderItem> }
  | { kind: 'auto_approved'; patch: Partial<OrderItem> }
  | { kind: 'needs_approval'; patch: Partial<OrderItem> };

/**
 * After disassembly the manager says whether a block B item is needed and at what net line price.
 * "do_if_needed" within the agreed maximum is approved automatically; otherwise it goes back to
 * draft and must be sent as a supplement.
 */
export function resolveBlockB(item: OrderItem, needed: boolean, actualNetFils: number): BOutcome {
  if (item.block !== 'B') throw new Error('Only block B items can be resolved');
  if (!needed) return { kind: 'not_needed', patch: { bNeeded: false, approvalState: 'cancelled' } };
  const qty = item.qty > 0 ? item.qty : 1;
  const unitPriceFils = roundFils(actualNetFils / qty);
  const max = item.priceMaxFils ?? Number.POSITIVE_INFINITY;
  // The actual price is a net one: a VAT-inclusive price typed earlier no longer applies.
  if (item.bChoice === 'do_if_needed' && actualNetFils <= max) {
    return { kind: 'auto_approved', patch: { bNeeded: true, unitPriceFils, unitGrossFils: undefined, approvalState: 'approved' } };
  }
  return { kind: 'needs_approval', patch: { bNeeded: true, unitPriceFils, unitGrossFils: undefined, bChoice: undefined, approvalState: 'draft' } };
}
