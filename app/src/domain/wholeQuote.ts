import { discountLines, discountOn } from './discount';
import { isAside, isToSend, liveLines, newLines } from './flow';
import { byPosition, itemAmounts, itemTitle } from './items';
import { draftGroup } from './lineGroups';
import type { EstimateVersion, ItemDecision, Order, OrderEvent, OrderItem, WholeQuote } from './types';

/*
 * The whole job in every quote (v1.51, the owner 05/12: «я сегодня отправил смету, а в смете не все позиции и не вся сумма,
 * независимо от статуса деталей и позиций в смете должны отображаться все»). Until then a quote printed only the drafts going with
 * it: the supplement of job 441 went with 5 new lines and the discount (1,837.50) — the 5 lines agreed before (2,163.00) were not in
 * it. Now its PDF, message, reminder and the boss's report show every line that counts and the total of them all; the customer is
 * still asked only about the quote's own lines (`EstimateVersion.items`).
 */

/** What a quote showed the customer: the whole job when it went, else (quotes before v1.51, or nothing else on the job) its own lines. */
export function shownQuote(v: Pick<EstimateVersion, 'items' | 'fixedGross' | 'maxGross' | 'recommendedGross' | 'whole'>): WholeQuote {
  return v.whole ?? { items: v.items, fixedGross: v.fixedGross, maxGross: v.maxGross, recommendedGross: v.recommendedGross };
}

/** The customer's first quote: «Quotation», not «Updated quotation … v2» — nothing went to him before it (v1.111). */
export const isFirstQuote = (v: Pick<EstimateVersion, 'number' | 'first'>): boolean => v.number === 1 || !!v.first;

/** A version that is a record of a yes given in person: nothing was sent to the customer. */
export const neverSent = (v: Pick<EstimateVersion, 'sentVia'>): boolean => v.sentVia === 'in_person' || v.sentVia === 'limit' || v.sentVia === 'b_preapproved';

/**
 * The lines the record of a yes said in the app shows and no longer says (v1.118): his yes on them was taken back while others of the record
 * keep theirs (`answer_undone` of the journal — a record itself is never changed), or they stand aside now — agreed to by it and then put in
 * a group not chosen, or in the manager's draft. Not on the customer's page, not in «Смета» again, nor its PDF. A quote that went to him says
 * what it said; so does a line only printed beside (not agreed to by it) that is among the recommendations now — he sees those.
 */
export function unsaidIn(
  v: Pick<EstimateVersion, 'id' | 'sentVia' | 'items' | 'fixedGross' | 'maxGross' | 'recommendedGross' | 'whole'>,
  order: Pick<Order, 'lineGroups'> | undefined,
  items: Pick<OrderItem, 'id' | 'approvalState' | 'unconfirmed' | 'group'>[],
  events: Pick<OrderEvent, 'type' | 'payload'>[],
): ReadonlySet<string> {
  const out = new Set<string>();
  if (!neverSent(v)) return out;
  for (const e of events) if (e.type === 'answer_undone') for (const id of (e.payload?.unsaid as Record<string, string[]> | undefined)?.[v.id] ?? []) out.add(id);
  const own = new Set(v.items.map((s) => s.itemId));
  const shown = new Set(shownQuote(v).items.map((s) => s.itemId));
  const draft = order && draftGroup(order)?.id;
  for (const i of items) if (isAside(i) && (own.has(i.id) || (!!draft && i.group === draft && shown.has(i.id)))) out.add(i.id);
  return out;
}

/**
 * The customer's answers taken back with «Отменить» (v1.110; v1.154.1 — whatever became of their lines since: «Согласен» → «Отменить», then
 * the line taken off or at a new price, and the answer undone was on his page again as agreed to). The journal says which
 * (`answer_undone` `decisions`); one of before v1.154.1 says only from when — every answer of the job since then and until it was undone, but
 * one its line still stands by. And a line that waits for the same quote again was not answered in it. Their ids.
 */
export function undoneAnswers(
  decisions: Pick<ItemDecision, 'id' | 'orderId' | 'itemId' | 'versionId' | 'decision' | 'decidedAt'>[],
  items: Pick<OrderItem, 'id' | 'approvalState' | 'lastVersionId'>[],
  events: Pick<OrderEvent, 'orderId' | 'type' | 'at' | 'payload'>[],
): ReadonlySet<string> {
  const now = new Map(items.map((i) => [i.id, i]));
  const stands = (d: (typeof decisions)[number]) => {
    const i = now.get(d.itemId);
    return !!i && i.lastVersionId === d.versionId && i.approvalState === (d.decision === 'decline' ? 'declined' : 'approved');
  };
  const out = new Set(decisions.filter((d) => now.get(d.itemId)?.approvalState === 'pending' && now.get(d.itemId)?.lastVersionId === d.versionId).map((d) => d.id));
  for (const e of events) {
    // (a yes taken back from a line by hand, `itemIds`: the record of it says so itself — `unsaidIn`; a quote that went says what it said)
    if (e.type !== 'answer_undone' || e.payload?.itemIds) continue;
    const { since, decisions: ids } = (e.payload ?? {}) as { since?: string; decisions?: string[] };
    if (ids) for (const id of ids) out.add(id);
    else if (since) for (const d of decisions) if (d.orderId === e.orderId && d.decidedAt >= since && d.decidedAt <= e.at && !stands(d)) out.add(d.id);
  }
  return out;
}

/** The whole job as the customer has been told it now: every line that counts, the drafts not sent yet left out — the discount he was told, of the rest. */
export function toldNow(items: OrderItem[]): OrderItem[] {
  const told = liveLines(items).filter((i) => !isToSend(i));
  const off = discountLines(items).some((i) => isToSend(i) && i.discountPctBp && i.discountOf) ? discountOn(items, told).filter((i) => itemAmounts(i).gross !== 0) : [];
  return [...told, ...off].sort(byPosition);
}

/**
 * The job as a quote that goes again (`v`) tells it now, its discount with it (v1.154.1). Nothing new on the job — the job itself: the reminder
 * names the sum on its card, whatever was refused, taken off or agreed at another price, and however its discount was counted anew. Beside new
 * lines — what he was told of (`toldNow`), a percentage of his quote with it when its lines are not written on it (told before v1.154.1). No
 * line of it counts — nothing.
 */
export function saidNow(v: Pick<EstimateVersion, 'items' | 'fixedGross' | 'maxGross' | 'recommendedGross' | 'whole' | 'language'>, items: OrderItem[]): OrderItem[] {
  if (!newLines(items).length) return [...liveLines(items)].sort(byPosition);
  const told = toldNow(items);
  if (told.every((i) => i.kind === 'discount')) return [];
  if (told.some((i) => i.kind === 'discount')) return told;
  const his = (i: OrderItem) => !!i.discountPctBp && shownQuote(v).items.some((s) => s.kind === 'discount' && s.title === itemTitle(i, v.language));
  return discountLines(items).some(his) ? [...told, ...discountOn(items, told).filter((i) => itemAmounts(i).gross !== 0)].sort(byPosition) : told;
}

/**
 * Whether two quotes tell the customer the same: the same lines at the same sums, the same discount and totals (their order, sections and
 * words aside) — then the one that went goes again as it went, with its own paper.
 */
export function sameQuote(a: WholeQuote, b: WholeQuote): boolean {
  const sums = (q: WholeQuote) => new Map(q.items.flatMap((i) => (i.kind === 'discount' ? [] : [[i.itemId, i.gross] as const])));
  const [x, y] = [sums(a), sums(b)];
  return x.size === y.size && [...x].every(([id, gross]) => y.get(id) === gross) && a.fixedGross === b.fixedGross && a.maxGross === b.maxGross && a.recommendedGross === b.recommendedGross;
}

/**
 * The lines a new quote prints: every line of the job that counts — its own going now (`going`, as they go: a new price told in
 * person is a copy) and those agreed, done or waiting from before, whatever their parts' state (to order, ordered, here) — in the
 * job's order. Not the unconfirmed «?» ones and not another group's (those are out of every total by the manager's own choice).
 * Undefined when they are the quote's own lines only (its `items` say it all).
 */
export function wholeLines(items: OrderItem[], going: OrderItem[]): OrderItem[] | undefined {
  const mine = new Map(going.map((i) => [i.id, i]));
  const all = liveLines(items.map((i) => mine.get(i.id) ?? i));
  for (const g of going) if (!all.some((i) => i.id === g.id)) all.push(g);
  return all.some((i) => !mine.has(i.id)) ? all.sort(byPosition) : undefined;
}

/**
 * A quote sent before v1.51 printed only its own lines. Sent again (the reminder, «Смета» from a chat) it carries the whole job as
 * the customer has been told it now: every line that counts and went to them — not the drafts not sent yet. Undefined — its own
 * lines are all of it, or it holds its whole already.
 */
export function toldLines(v: Pick<EstimateVersion, 'items' | 'whole'>, items: OrderItem[]): OrderItem[] | undefined {
  if (v.whole) return undefined;
  const own = new Set(v.items.map((s) => s.itemId));
  const told = toldNow(items);
  return told.some((i) => !own.has(i.id)) ? told : undefined;
}
