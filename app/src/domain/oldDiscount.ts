import { discountBase, discountGross, discountLines, discountOn, grossOf, isOldDiscount } from './discount';
import { itemAmounts } from './items';
import { besideLines } from './lineGroups';
import type { EstimateVersion, ItemDecision, Order, OrderItem } from './types';

/*
 * A discount told before its lines were kept with it (v1.154.1): which they are is read of what was said — and the lines an invoice made now
 * would have, whichever version the discount is of. The rule itself — domain/discount.ts.
 */

/** What was said of a job's discount: its quotes, his answers, the groups and options he was offered. */
export interface Said {
  order?: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre' | 'quoteOptions'>;
  versions: EstimateVersion[];
  decisions: ItemDecision[];
}

/**
 * The lines a discount told before v1.154.1 was of: every line its quote showed (one written by «Готово» — not those that waited then), and
 * those he could take instead (`besideLines`) — that version's tabs showed them with it.
 */
function toldOf(off: OrderItem, items: OrderItem[], { order, versions, decisions }: Said): string[] {
  const v = off.lastVersionId ? versions.find((x) => x.id === off.lastVersionId) : undefined;
  if (!v) return items.filter((i) => i.kind !== 'discount').map((i) => i.id);
  const own = new Set(v.items.map((s) => s.itemId));
  const said = v.atInvoice ? new Set(decisions.filter((d) => d.decision === 'approve' && d.decidedAt <= v.sentAt).map((d) => d.itemId)) : undefined;
  const told = (v.whole ?? v).items.filter((s) => s.kind !== 'discount' && (!said || own.has(s.itemId) || said.has(s.itemId))).map((s) => s.itemId);
  return order ? [...told, ...besideLines(order, items, { ids: told, at: v.sentAt })] : told;
}

/**
 * A discount of before v1.154.1 (`isOldDiscount`) put by the one rule, its lines read of its quote — only when something is made of it: a
 * line of it changed (`lines`), or `why` — the next quote, his «yes», the invoice. What he was told stays what he agrees to: while its lines
 * are as the last quote showed them it is `kept` — its sum as told, off those lines. Not once one of them is a draft again (it goes in the next
 * quote; till then his «yes» to another leaves it), nor on the invoice with one still waiting (only a part of it is billed). Two of them — an
 * older version left a new one beside the one told — are the last given. Undefined — nothing of it is to be touched.
 */
export function oldDiscount(items: OrderItem[], said: Said, why?: 'quote' | 'answer' | 'invoice', lines: readonly string[] = []): { items: OrderItem[]; kept?: string[] } | undefined {
  const off = discountLines(items);
  const offIds = new Set(off.map((i) => i.id));
  const number = (i: OrderItem) => said.versions.find((v) => v.id === i.lastVersionId)?.number ?? 0;
  const latest = Math.max(...off.map(number));
  const drafts = off.filter((i) => i.approvalState === 'draft');
  const last = drafts.length ? drafts : off.filter((i) => number(i) === latest);
  const of = new Set(off.flatMap((i) => i.discountOf ?? (i.approvalState === 'draft' ? [] : toldOf(i, items, said))));
  const base = discountBase(items);
  // (none of them left — off what the job has now, as the older version showed it)
  const mine = base.some((i) => of.has(i.id)) ? (id: string) => of.has(id) : () => true;
  const own = base.filter((i) => mine(i.id));
  const has = (state: OrderItem['approvalState']) => own.some((i) => i.approvalState === state);
  const changed = lines.some((id) => drafts.length > 0 || of.has(id) || offIds.has(id));
  if (!changed && (!why || (why === 'answer' && !drafts.length && has('draft')))) return undefined;
  const shown = [...said.versions].sort((a, b) => b.number - a.number).map((v) => (v.whole ?? v).items).find((l) => l.some((s) => offIds.has(s.itemId)));
  const gross = new Map(shown?.filter((s) => s.kind !== 'discount' && mine(s.itemId)).map((s) => [s.itemId, s.gross]));
  const asShown = own.length === gross.size && own.every((i) => gross.get(i.id) === itemAmounts(i).gross);
  const stands = !changed && !drafts.length && !has('draft') && (why === 'invoice' ? !has('pending') && grossOf([...base, ...off]) >= 0 : asShown);
  const pctBp = last[0].discountPctBp;
  // (its sum is the rule's already: its lines are written on it, and that is all)
  const right = asShown && -grossOf(off) === (pctBp ? discountGross({ pctBp }, grossOf(own)) : -grossOf(last));
  if (stands && !right) return { items, kept: own.map((i) => i.id) };
  return { items: items.map((i) => (!offIds.has(i.id) ? i : !last.includes(i) ? { ...i, approvalState: 'cancelled' } : i.approvalState === 'draft' || i.discountOf ? i : { ...i, discountOf: [...of] })) };
}

/** The lines an invoice made now would have (`quickInvoice`): agreed, or agreed on the way — not one still waiting for his answer — and their discount. */
export function toInvoice({ items: all, ...said }: { items: OrderItem[] } & Said): OrderItem[] {
  const old = isOldDiscount(discountLines(all)) ? oldDiscount(all, said, 'invoice') : undefined;
  const items = old?.items ?? all;
  const base = discountBase(items);
  const lines = base.filter((i) => i.approvalState !== 'pending');
  const off = discountLines(items);
  const of = off.find((i) => i.discountOf)?.discountOf;
  // (an amount goes whole: with a line of it waiting for his answer it waits too)
  const whole = !!old?.kept || !off.some((i) => i.discountPctBp);
  const waits = !old?.kept && base.some((i) => i.approvalState === 'pending' && (!of || of.includes(i.id)));
  const going = whole ? (waits ? [] : off) : discountOn(items, lines);
  return [...lines, ...going.filter((i) => itemAmounts(i).gross !== 0)].map((i) => ({ ...i, approvalState: 'approved' }));
}
