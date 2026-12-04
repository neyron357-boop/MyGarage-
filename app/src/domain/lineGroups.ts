import { liveLines } from './flow';
import { itemAmounts } from './items';
import { optionable, optionItems } from './quoteOptions';
import type { Lang, LineGroup, Order, OrderItem } from './types';

/*
 * A job's groups of lines (v1.45, the owner's note #40 of 04/12/2026: «мне не хватает группировки позиций… наверху вкладочки
 * групп, первая текущая, и кнопка плюс, по нажатии которой создаётся вторая группа с пустыми позициями; позиции можно перемещать
 * / копировать между группами; убрать кнопку «Варианты», вместо этого это группы — переключил на вкладку другой группы и нажал на
 * печать сметы или инвойса, печатаются позиции именно той группы»). His choice, asked the same day: the groups are alternatives
 * for the customer — one of them is the job's (`Order.groupOn`): its lines are the quote, «Готово», the invoice and the money;
 * the other groups wait aside, each its own quote. A line of a group that is not the job's is always a draft marked
 * `unconfirmed: 'group'` — out of every total exactly as an unconfirmed line (v0.88), the person's own «?» (`true`) kept apart.
 * Choosing another group turns the flags over (services/lineGroups.ts). Pure.
 */

/** The first group of a job that has none written yet: its lines carry no `group`. */
export const FIRST_GROUP = 'g1';
const FIRST: LineGroup = { id: FIRST_GROUP, name: '', createdAt: '' };

/** The job's groups in their tabs' order — one (the first) while there are none. */
export function groupsOf(order: Pick<Order, 'lineGroups'>): LineGroup[] {
  return order.lineGroups?.length ? order.lineGroups : [FIRST];
}

/** Two groups or more: the job's lines are alternatives, a tab each. */
export const hasGroups = (order: Pick<Order, 'lineGroups'>): boolean => groupsOf(order).length > 1;

/** The group a line is in: its own, else (none, or a group gone) the first. */
export function groupOf(i: Pick<OrderItem, 'group'>, groups: LineGroup[]): string {
  return i.group && groups.some((g) => g.id === i.group) ? i.group : groups[0].id;
}

/** The group that is the job's: its lines count. */
export function chosenGroup(order: Pick<Order, 'lineGroups' | 'groupOn'>): string {
  const groups = groupsOf(order);
  return order.groupOn && groups.some((g) => g.id === order.groupOn) ? order.groupOn : groups[0].id;
}

/** Its name as said: typed, else «Группа 2» / «Group 2». */
export const groupName = (g: Pick<LineGroup, 'name'>, n: number, lang: Lang): string => g.name.trim() || (lang === 'ru' ? `Группа ${n}` : `Group ${n}`);

/** The group's lines as the job lists them (not the discount — that is the job's, of whichever group is chosen). */
export function groupLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[], id: string): OrderItem[] {
  const groups = groupsOf(order);
  return items.filter((i) => i.kind !== 'discount' && groupOf(i, groups) === id);
}

/**
 * A group's quote: the job's lines that count when it is the job's; another group — its lines as if it were (not the person's own
 * «?»), the job's discount on them (`optionItems`: a percentage of them; an amount as given, never more than they are).
 */
export function groupQuote(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[], id: string): OrderItem[] {
  if (id === chosenGroup(order)) return liveLines(items);
  const ids = groupLines(order, items, id)
    .filter((i) => optionable(i) && i.unconfirmed !== true)
    .map((i) => i.id);
  return ids.length ? optionItems(items, { id, itemIds: ids }) : [];
}

/** What the customer would pay for the group (with VAT). */
export const groupGross = (order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[], id: string): number => groupQuote(order, items, id).reduce((s, i) => s + itemAmounts(i).gross, 0);

/**
 * Where a new line goes: the group asked for (the tab it was added on), else the job's; aside unless that is the job's. None — the
 * job has no groups (nothing to write).
 */
export function newLinePlace(order: Pick<Order, 'lineGroups' | 'groupOn'>, wanted?: string): Pick<OrderItem, 'group' | 'unconfirmed'> | null {
  if (!order.lineGroups?.length) return null;
  const groups = groupsOf(order);
  const on = chosenGroup(order);
  const group = wanted && groups.some((g) => g.id === wanted) ? wanted : on;
  return group === on ? { group } : { group, unconfirmed: 'group' };
}

/** A line that can go to another group: a draft (a line the customer was told of stays where he saw it — a copy can go). */
export const movable = (i: OrderItem): boolean => i.kind !== 'discount' && i.approvalState === 'draft';
/** A line that can be copied into another group: one the job lists (as a draft there). */
export const copyable = (i: OrderItem): boolean => optionable(i);

/** A line moved to a group: aside unless it is the job's; the person's own «?» stays. */
export function movedTo(order: Pick<Order, 'lineGroups' | 'groupOn'>, i: Pick<OrderItem, 'unconfirmed'>, to: string): Pick<OrderItem, 'group' | 'unconfirmed'> {
  return { group: to, unconfirmed: i.unconfirmed === true ? true : to === chosenGroup(order) ? undefined : 'group' };
}

/**
 * The flags that keep the rule after any change: a draft of a group that is not the job's — aside; a line of the job's group (and
 * the discount) — not. Only what differs.
 */
export function asideFixes(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): { id: string; unconfirmed: 'group' | undefined }[] {
  const groups = groupsOf(order);
  const on = chosenGroup(order);
  const out: { id: string; unconfirmed: 'group' | undefined }[] = [];
  for (const i of items) {
    const mine = i.kind === 'discount' || groupOf(i, groups) === on;
    if (mine && i.unconfirmed === 'group') out.push({ id: i.id, unconfirmed: undefined });
    else if (!mine && i.approvalState === 'draft' && !i.unconfirmed) out.push({ id: i.id, unconfirmed: 'group' });
  }
  return out;
}

/**
 * Choosing another group: the lines of the group that was the job's the customer was told of — waiting for his answer (taken
 * back, drafts again) and agreed (drafts again: he chose the other one); done among them — the work is said to be done.
 */
export function switchOf(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): { back: string[]; revise: string[]; done: number } {
  const was = groupLines(order, items, chosenGroup(order));
  return {
    back: was.filter((i) => i.approvalState === 'pending').map((i) => i.id),
    revise: was.filter((i) => i.approvalState === 'approved').map((i) => i.id),
    done: was.filter((i) => i.approvalState === 'approved' && i.done).length,
  };
}

/**
 * Every group to the customer at once (v1.45.1): the groups with lines, in their tabs' order — each its name and its quote. Two at
 * least (one alone is no choice).
 */
export function groupsToSend(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[], lang: Lang): { id: string; name: string; items: OrderItem[] }[] {
  const out = groupsOf(order)
    .map((g, k) => ({ id: g.id, name: groupName(g, k + 1, lang), items: groupQuote(order, items, g.id) }))
    .filter((g) => g.items.some((i) => i.kind !== 'discount'));
  return out.length >= 2 ? out : [];
}

/** Lines without a price among them — the groups wait for them (never «0.00» to the customer). */
export const unpricedIn = (groups: { items: OrderItem[] }[]): number =>
  groups.reduce((n, g) => n + g.items.filter((i) => i.kind !== 'discount' && !i.customerSupplied && !(i.unitPriceFils > 0)).length, 0);

/**
 * The groups went to the customer and he has not chosen yet: their ids in the numbers he saw (his «2» — the second; a group deleted
 * since keeps its number, gone). None — two of them no longer here, or he chose.
 */
export function groupsAwaiting(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsSent'>): string[] {
  const sent = order.groupsSent;
  if (!sent || sent.answered) return [];
  const groups = groupsOf(order);
  return sent.ids.filter((id) => groups.some((g) => g.id === id)).length >= 2 ? sent.ids : [];
}

/**
 * The lines of each group as if it were the job's (a group aside — its flags off): the labour charge is kept per group (named by
 * its parts, priced by the history, last of its lines). A job with no groups — its lines, as they are.
 */
export function linesByGroup(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): OrderItem[][] {
  if (!hasGroups(order)) return [items];
  const groups = groupsOf(order);
  const on = chosenGroup(order);
  return groups.map((g) =>
    items
      .filter((i) => i.kind !== 'discount' && groupOf(i, groups) === g.id)
      .map((i) => (g.id !== on && i.unconfirmed === 'group' ? { ...i, unconfirmed: undefined } : i)),
  );
}
