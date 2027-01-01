import { liveLines } from './flow';
import { byPosition, itemAmounts } from './items';
import { apportion, discountPrice, ownLines } from './discount';
import { optionable, optionItems } from './quoteOptions';
import type { Lang, LineGroup, Order, OrderItem, QuoteOption } from './types';

/*
 * A job's groups of lines (v1.45, the owner's note #40 of 04/12/2026: «мне не хватает группировки позиций… наверху вкладочки
 * групп, первая текущая, и кнопка плюс, по нажатии которой создаётся вторая группа с пустыми позициями; позиции можно перемещать
 * / копировать между группами; убрать кнопку «Варианты», вместо этого это группы — переключил на вкладку другой группы и нажал на
 * печать сметы или инвойса, печатаются позиции именно той группы»). His choice, asked the same day: the groups are alternatives
 * for the customer — one of them is the job's (`Order.groupOn`): its lines are the quote, «Готово», the invoice and the money;
 * the other groups wait aside, each its own quote. A line of a group that is not the job's is always a draft marked
 * `unconfirmed: 'group'` — out of every total exactly as an unconfirmed line (v0.88), the person's own «?» (`true`) kept apart.
 * Choosing another group turns the flags over (services/lineGroups.ts). Pure.
 *
 * v1.56 (the owner 07/12: «сделать не варианты, а разделённые работы одного заказа… клиент согласился, потом попросил сделать что-то
 * ещё как дополнения… номер инвойса один, а дополнительные группы при отправке — в одном файле как дополнения с общей суммой»): the
 * groups of a job are its parts by default (`Order.groupsAre` 'parts') — every group counts, one invoice and one quote with a section
 * each and the total of them all (`sectionsOf`); the alternatives above stay for the jobs already made so, a WhatsApp request «original
 * or copy», and by hand («Варианты на выбор» in a group's sheet).
 */

/** The first group of a job that has none written yet: its lines carry no `group`. */
export const FIRST_GROUP = 'g1';
const FIRST: LineGroup = { id: FIRST_GROUP, name: '', createdAt: '' };

/** The job's groups in their tabs' order — one (the first) while there are none. */
export function groupsOf(order: Pick<Order, 'lineGroups'>): LineGroup[] {
  return order.lineGroups?.length ? order.lineGroups : [FIRST];
}

/**
 * The job's recommendations (v1.63, the owner 09/12: «по этой же кнопке создавал рекомендации… все позиции без цен, пока я сам не
 * добавлю»): a group of its own (`LineGroup.advice`) — its lines are drafts aside, out of every total and of «Готово», never the
 * job's group, no labour of its own; the quote and the invoice print them on a page of their own, the customer's page under the
 * quotes. At most one a job, the last tab.
 */
export const isAdvice = (order: Pick<Order, 'lineGroups'>, id: string | undefined): boolean => !!id && !!order.lineGroups?.some((g) => g.id === id && g.advice);
/** The job's recommendations group (none — not made). */
export const adviceGroup = (order: Pick<Order, 'lineGroups'>): LineGroup | undefined => order.lineGroups?.find((g) => g.advice);
/** The job's recommendations, in its order (drafts — what was agreed of them has moved to the work). */
export function adviceLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] {
  const g = adviceGroup(order);
  if (!g) return [];
  return items.filter((i) => i.group === g.id && i.kind !== 'discount' && i.approvalState === 'draft').sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

/**
 * v1.108 (№122): the manager's own draft — a group of the job the customer never sees, in no document and no total. At most one a job,
 * after the work's tabs. v1.118 (№137, the owner: «сделай так чтобы из черновика тоже было отправлят заказы и тд»): the shops are asked
 * prices from it, its lines stay in it; the first yes to a purchase (the customer's; of one who is not asked — the garage owner's) takes
 * those parts into the job (services/buyOk.ts). A yes is never kept on a line still in the draft: it would count and could not leave.
 */
export const isDraftGroup = (order: Pick<Order, 'lineGroups'>, id: string | undefined): boolean => !!id && !!order.lineGroups?.some((g) => g.id === id && g.draft);
export const draftGroup = (order: Pick<Order, 'lineGroups'>): LineGroup | undefined => order.lineGroups?.find((g) => g.draft);
/** A group of the job's work — neither its recommendations nor the draft. */
export const isWork = (g: Pick<LineGroup, 'advice' | 'draft'>): boolean => !g.advice && !g.draft;
/** A group apart from the job's work (the recommendations, the draft): its lines are always drafts aside, out of every total. */
export const isApart = (order: Pick<Order, 'lineGroups'>, id: string | undefined): boolean => !!id && !!order.lineGroups?.some((g) => g.id === id && !isWork(g));
/** The draft's lines (its archive not), in the job's order. */
export function draftLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] {
  const g = draftGroup(order);
  if (!g) return [];
  return items.filter((i) => i.group === g.id && i.kind !== 'discount' && i.approvalState === 'draft' && i.unconfirmed !== true).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.createdAt.localeCompare(b.createdAt));
}
/**
 * The lines a purchase is made of (v1.118, №137), by their ids — those of the draft as they would be on the job, without its mark: to
 * show and count what can be ordered from it. A view only: nothing is written, and `orderable` itself stays strict.
 */
export const asOnJob = (order: Pick<Order, 'lineGroups'>, items: OrderItem[], ids: readonly string[]): OrderItem[] =>
  items.filter((i) => ids.includes(i.id)).map((i) => (i.unconfirmed === 'group' && isDraftGroup(order, i.group) ? { ...i, unconfirmed: undefined } : i));
/** A line of the draft (v1.108): its name goes nowhere — not on a round video's title either. */
export const inDraft = (order: Pick<Order, 'lineGroups'>, items: readonly OrderItem[], lineId: string | undefined): boolean => !!lineId && !!draftGroup(order) && isDraftGroup(order, items.find((i) => i.id === lineId)?.group);
/** A job's lines without the draft's: what any list that can leave the garage is made of (a request for prices made on the draft's own tab — its lines only). */
export const notDraft = (order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] => (draftGroup(order) ? items.filter((i) => !isDraftGroup(order, i.group)) : items);

/** Two groups or more: the job's lines are in groups, a tab each. */
export const hasGroups = (order: Pick<Order, 'lineGroups'>): boolean => groupsOf(order).length > 1;

/**
 * The groups are alternatives for the customer (v1.45): one counts, the others wait aside. Said so (`'choice'`), or a job whose groups
 * were made before v1.56 (they were alternatives then — never turned into parts behind the manager's back: a line aside would count).
 */
/**
 * The groups are options to choose (v1.45): said so (`groupsAre: 'choice'`), or two groups of work and more made before v1.56 said
 * anything. One group of work is never a choice (v1.93, the owner: the first group renamed itself «Группа 1» when a second came — a
 * name typed on the only tab wrote the groups without saying what they are).
 */
export const groupsChoice = (order: Pick<Order, 'lineGroups' | 'groupsAre'>): boolean =>
  order.groupsAre === 'choice' ? !!order.lineGroups?.length : order.groupsAre !== 'parts' && (order.lineGroups?.filter(isWork).length ?? 0) > 1;
/** The groups are the job's parts (v1.56): every one counts — additions to the work, one invoice, one total. */
export const groupsParts = (order: Pick<Order, 'lineGroups' | 'groupsAre'>): boolean => !groupsChoice(order);

/** The group a line is in: its own, else (none, or a group gone) the first. */
export function groupOf(i: Pick<OrderItem, 'group'>, groups: LineGroup[]): string {
  return i.group && groups.some((g) => g.id === i.group) ? i.group : groups[0].id;
}

/** The group that is the job's: its lines count. */
export function chosenGroup(order: Pick<Order, 'lineGroups' | 'groupOn'>): string {
  const groups = groupsOf(order);
  return order.groupOn && groups.some((g) => g.id === order.groupOn && isWork(g)) ? order.groupOn : (groups.find(isWork) ?? groups[0]).id;
}

/**
 * Its name as said: typed, else «Группа 2» / «Group 2» (the first — «Основные работы» always, v1.93); the job's parts (v1.56) — «Основные работы», «Дополнение», «Дополнение 2» /
 * «Main works», «Additional works», «Additional works 2».
 */
export function groupName(g: Pick<LineGroup, 'name' | 'advice' | 'draft'>, n: number, lang: Lang, parts = false): string {
  if (g.name.trim()) return g.name.trim();
  if (g.advice) return lang === 'ru' ? 'Рекомендации' : 'Recommendations';
  if (g.draft) return lang === 'ru' ? 'Черновик' : 'Draft';
  // The first is the job's main work whatever the others are (v1.93: never «Группа 1» — the owner saw it rename itself).
  if (n <= 1) return lang === 'ru' ? 'Основные работы' : 'Main works';
  if (!parts) return lang === 'ru' ? `Группа ${n}` : `Group ${n}`;
  const more = n > 2 ? ` ${n - 1}` : '';
  return lang === 'ru' ? `Дополнение${more}` : `Additional works${more}`;
}

/** The name of the job's group `id` as said (its number, the job's way of grouping). */
export function groupTitle(order: Pick<Order, 'lineGroups' | 'groupsAre'>, id: string, lang: Lang): string {
  const groups = groupsOf(order);
  const k = Math.max(0, groups.findIndex((g) => g.id === id));
  return groupName(groups[k], k + 1, lang, groupsParts(order));
}

/** The group's lines as the job lists them (not the discount — that is the job's, of whichever group is chosen). */
export function groupLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[], id: string): OrderItem[] {
  const groups = groupsOf(order);
  return items.filter((i) => i.kind !== 'discount' && groupOf(i, groups) === id);
}

/**
 * v1.136 (the audit 30/12, №13): the job's parts are all paid for — its discount is one, shared among them by what each comes to (an
 * amount was taken off every group whole: the groups added up to less than the job). To the fils: the groups' sums are the job's.
 */
function partOfDiscount(order: Pick<Order, 'lineGroups'>, live: OrderItem[], id: string): OrderItem[] {
  const groups = groupsOf(order).filter((g) => isWork(g));
  const at = groups.findIndex((g) => g.id === id);
  // (a percentage — of its own lines alone, v1.154.1)
  const own = live.filter((i) => i.kind !== 'discount').filter(ownLines(live));
  return live
    .filter((i) => i.kind === 'discount')
    .flatMap((d) => {
      const worth = (rateBp?: number) => groups.map((g) => groupLines(order, own, g.id).reduce((s, i) => s + (rateBp === undefined || i.vatRateBp === rateBp ? Math.max(0, itemAmounts(i).gross) : 0), 0));
      // (each VAT rate's discount on the lines of that rate; none left of it — on whatever there is)
      const rate = worth(d.vatRateBp);
      const grossFils = apportion(-itemAmounts(d).gross, rate.some((x) => x > 0) ? rate : worth())[at];
      return grossFils ? [{ ...d, id: `${id}:off:${d.id}`, qty: 1, ...discountPrice({ rateBp: d.vatRateBp, grossFils }) }] : [];
    });
}

/**
 * A group's quote: the job's lines that count when it is the job's; another group — its lines as if it were (not the person's own
 * «?»), the job's discount on them (`optionItems`: a percentage of them; an amount as given, never more than they are).
 */
export function groupQuote(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[], id: string): OrderItem[] {
  // The recommendations (v1.63) and the draft (v1.108) are no quote: out of every total.
  if (isApart(order, id)) return [];
  if (groupsParts(order)) {
    // The job's parts (v1.56): the group's lines that count, its part of the job's discount.
    if (!hasGroups(order)) return liveLines(items);
    const live = liveLines(items);
    const mine = groupLines(order, live, id);
    return mine.length ? [...[...mine].sort(byPosition), ...partOfDiscount(order, live, id)] : [];
  }
  if (id === chosenGroup(order)) return liveLines(items);
  const ids = groupLines(order, items, id)
    .filter((i) => optionable(i) && i.unconfirmed !== true)
    .map((i) => i.id);
  return ids.length ? optionItems(items, { id, itemIds: ids }) : [];
}

/**
 * The lines beside the job's own that the customer may take instead (v1.154.1): those aside of its other groups and of its options. A discount
 * told is of them too — their tabs and quotes show it (`OrderItem.discountOf`): he takes another group after all — at the sum he was told.
 * `told` — the lines its quote showed, and when: a group or an option taken since is one of those beside them, though it is the job's now (a
 * line of it just refused or taken off too).
 */
export function besideLines(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre' | 'quoteOptions'>, items: OrderItem[], told?: { ids: readonly string[]; at: string }): string[] {
  const groups = groupsChoice(order) ? groupsOf(order).filter(isWork).map((g) => groupLines(order, items, g.id)) : [];
  const mine = groups.flatMap((l) => l.filter((i) => i.unconfirmed === 'group' || (!!told && !i.unconfirmed && !l.some((x) => told.ids.includes(x.id)))));
  const options = order.quoteOptions ?? [];
  const has = (l: QuoteOption[], id: string) => l.some((o) => o.itemIds.includes(id));
  const since = options.filter((o) => told && o.chosenAt && o.chosenAt > told.at);
  return [...mine, ...items.filter((i) => has(i.unconfirmed ? options : since, i.id))].filter((i) => !!told || optionable(i)).map((i) => i.id);
}

/** What the customer would pay for the group (with VAT). */
export const groupGross = (order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[], id: string): number => groupQuote(order, items, id).reduce((s, i) => s + itemAmounts(i).gross, 0);

/**
 * Where a new line goes: the group asked for (the tab it was added on), else the job's; aside unless that is the job's. None — the
 * job has no groups (nothing to write).
 */
export function newLinePlace(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, wanted?: string): Pick<OrderItem, 'group' | 'unconfirmed'> | null {
  if (!order.lineGroups?.length) return null;
  const groups = groupsOf(order);
  const on = chosenGroup(order);
  const group = wanted && groups.some((g) => g.id === wanted) ? wanted : on;
  // The recommendations (v1.63), the draft (v1.108): aside, always.
  if (isApart(order, group)) return { group, unconfirmed: 'group' };
  // The job's parts (v1.56): wherever it goes, it counts.
  return group === on || groupsParts(order) ? { group } : { group, unconfirmed: 'group' };
}

/** The group holds a line the job still has: one that counts, set aside, archived, or refused (seen on its tab). */
const holds = (order: Pick<Order, 'lineGroups'>, items: OrderItem[], id: string): boolean =>
  groupLines(order, items, id).some((i) => i.approvalState !== 'cancelled' && !(i.approvalState === 'declined' && i.restoredAt));

/**
 * The job's tabs (v1.151, the owner 31/12, №18: «пустых вкладок не бывает: вкладка появляется вместе с первой строкой»): the job's own
 * group and every other with a line in it. One left empty — its last line taken off — is no tab: kept on the job (a line brought back
 * from the bin is in its place), and the next addition takes it (`emptyAddition`).
 */
export function tabsOf(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): LineGroup[] {
  const on = chosenGroup(order);
  return groupsOf(order).filter((g) => g.id === on || holds(order, items, g.id));
}

/** Where «＋» puts new lines (v1.151, №18): the job, an addition (an option, when the groups are options), the draft, the recommendations. */
export type AddPlace = 'job' | 'more' | 'draft' | 'advice';
/** The group a place means: one there is (`id`; none — a job without groups), or one made with its first line (`make`). */
export interface PlaceTarget {
  id?: string;
  make?: 'parts' | 'choice' | 'draft' | 'advice';
}

/** The place the open tab is. */
export const placeOf = (order: Pick<Order, 'lineGroups' | 'groupOn'>, open: string): AddPlace => (isAdvice(order, open) ? 'advice' : isDraftGroup(order, open) ? 'draft' : open === chosenGroup(order) ? 'job' : 'more');

/** The additions (options) of the job: its work beside its own group, those with lines. */
export const additionsOf = (order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): LineGroup[] => tabsOf(order, items).filter((g) => isWork(g) && g.id !== chosenGroup(order));

/** An addition left without a line and never named by hand: the next one is it again, not «Дополнение 2» beside a hidden one. */
export const emptyAddition = (order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[]): LineGroup | undefined =>
  groupsOf(order).find((g) => isWork(g) && g.id !== chosenGroup(order) && !g.name.trim() && !holds(order, items, g.id));

/**
 * Where a place puts a line now. An addition: the one open; else the last the customer has not been told a line of — it is still being
 * made; else a new one: what he asks for after he was told is another addition (v1.56: «клиент согласился, потом попросил сделать что-то
 * ещё»). An option — the one open, else a new one (each is its own).
 */
export function placeFor(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[], place: AddPlace, open?: string): PlaceTarget {
  if (place === 'job') return hasGroups(order) ? { id: chosenGroup(order) } : {};
  if (place === 'draft' || place === 'advice') {
    const g = place === 'draft' ? draftGroup(order) : adviceGroup(order);
    return g ? { id: g.id } : { make: place };
  }
  const more = groupsOf(order).filter((g) => isWork(g) && g.id !== chosenGroup(order));
  if (open && more.some((g) => g.id === open)) return { id: open };
  if (groupsChoice(order)) return { make: 'choice' };
  const last = additionsOf(order, items).at(-1);
  return last && groupLines(order, items, last.id).every((i) => i.approvalState === 'draft') ? { id: last.id } : { make: 'parts' };
}

/**
 * A line that can go to another group: a draft (a line the customer was told of stays where he saw it — a copy can go). The groups
 * are additions (v1.101, the owner's note №100): any line the job counts — told of, agreed, done — goes with the customer's word on it:
 * every group counts, only its section changes (job №546: «RTA PASSING», agreed, could not be moved, was copied and invoiced twice).
 * Not into the recommendations or the draft, nor out of them (those are aside — a draft only), not after the invoice (the service checks).
 */
export const movable = (i: OrderItem, order?: Pick<Order, 'lineGroups' | 'groupsAre'>, to?: string): boolean =>
  i.kind !== 'discount' &&
  (i.approvalState === 'draft' ||
    (!!order && groupsParts(order) && (i.approvalState === 'pending' || i.approvalState === 'approved') && !isApart(order, i.group) && !(to && isApart(order, to))));
/** A line that can be copied into another group: one the job lists (as a draft there). */
export const copyable = (i: OrderItem): boolean => optionable(i);

/** A line moved to a group: aside unless it is the job's; the person's own «?» stays. */
export function movedTo(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, i: Pick<OrderItem, 'unconfirmed'>, to: string): Pick<OrderItem, 'group' | 'unconfirmed'> {
  if (isApart(order, to)) return { group: to, unconfirmed: i.unconfirmed === true ? true : 'group' };
  return { group: to, unconfirmed: i.unconfirmed === true ? true : to === chosenGroup(order) || groupsParts(order) ? undefined : 'group' };
}

/**
 * The flags that keep the rule after any change: a draft of a group that is not the job's — aside; a line of the job's group (and
 * the discount) — not. Only what differs.
 */
export function asideFixes(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[]): { id: string; unconfirmed: 'group' | undefined }[] {
  const groups = groupsOf(order);
  const on = chosenGroup(order);
  const parts = groupsParts(order);
  const out: { id: string; unconfirmed: 'group' | undefined }[] = [];
  for (const i of items) {
    // The job's parts (v1.56): no group is aside — but the recommendations (v1.63) and the draft (v1.108).
    const g = groupOf(i, groups);
    const mine = i.kind === 'discount' || (!isApart(order, g) && (parts || g === on));
    if (mine && i.unconfirmed === 'group') out.push({ id: i.id, unconfirmed: undefined });
    else if (!mine && i.approvalState === 'draft' && !i.unconfirmed) out.push({ id: i.id, unconfirmed: 'group' });
  }
  return out;
}

/**
 * The lines with the flags as the rule says (`asideFixes`), written or not yet: a device still on an older version does not know the
 * draft (v1.108) and counts its lines after any change made there — here they stay out of every total, quote and invoice all the same.
 */
export function flagged(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[]): OrderItem[] {
  if (!order.lineGroups?.length) return items;
  const fixes = asideFixes(order, items);
  if (!fixes.length) return items;
  const by = new Map(fixes.map((f) => [f.id, f.unconfirmed]));
  return items.map((i) => (by.has(i.id) ? { ...i, unconfirmed: by.get(i.id) } : i));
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
export function groupsToSend(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[], lang: Lang): { id: string; name: string; items: OrderItem[] }[] {
  // The job's parts (v1.56) are no choice: they go in one quote, a section each.
  if (groupsParts(order)) return [];
  const out = groupsOf(order)
    .map((g, k) => ({ id: g.id, name: groupName(g, k + 1, lang), items: groupQuote(order, items, g.id) }))
    .filter((g) => !isApart(order, g.id))
    .filter((g) => g.items.some((i) => i.kind !== 'discount'));
  return out.length >= 2 ? out : [];
}

/** Lines without a price among them — the groups wait for them (never «0.00» to the customer). */
export const unpricedIn = (groups: { items: OrderItem[] }[]): number =>
  groups.reduce((n, g) => n + g.items.filter((i) => i.kind !== 'discount' && !i.customerSupplied && !i.zeroByHand && !(i.unitPriceFils > 0)).length, 0);

/**
 * The groups went to the customer and he has not chosen yet: their ids in the numbers he saw (his «2» — the second; a group deleted
 * since keeps its number, gone). None — two of them no longer here, or he chose.
 */
export function groupsAwaiting(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsSent' | 'groupsAre'>): string[] {
  const sent = order.groupsSent;
  if (!sent || sent.answered || groupsParts(order)) return [];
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
  // The recommendations (v1.63) and the draft (v1.108): no labour charge of their own, none named by them.
  return groups.map((g) =>
    !isWork(g)
      ? []
      : items
          .filter((i) => i.kind !== 'discount' && groupOf(i, groups) === g.id)
          .map((i) => (g.id !== on && i.unconfirmed === 'group' ? { ...i, unconfirmed: undefined } : i)),
  );
}

/**
 * The sections of the job's documents (v1.56, the job's parts): each line that counts → the name of its group, in English (the
 * documents' language), the groups in their tabs' order. None — no parts, or the lines that count are in one group only (a document
 * as always).
 */
export function sectionsOf(order: Pick<Order, 'lineGroups' | 'groupOn' | 'groupsAre'>, items: OrderItem[]): { name: (i: Pick<OrderItem, 'id' | 'group' | 'kind'>) => string | undefined; rank: (i: Pick<OrderItem, 'group' | 'kind'>) => number } | null {
  if (!hasGroups(order) || !groupsParts(order)) return null;
  const groups = groupsOf(order);
  const used = new Set(liveLines(items).filter((i) => i.kind !== 'discount').map((i) => groupOf(i, groups)));
  if (used.size < 2) return null;
  const names = new Map(groups.map((g, k) => [g.id, groupName(g, k + 1, 'en', true)]));
  return {
    name: (i) => (i.kind === 'discount' ? undefined : names.get(groupOf(i, groups))),
    // The discount after every section.
    rank: (i) => (i.kind === 'discount' ? groups.length : groups.findIndex((g) => g.id === groupOf(i, groups))),
  };
}

/**
 * Lines with their sections in the documents' order: section by section (the tabs' order), each in the job's order, the discount
 * last. No sections — as they came.
 */
export function bySections<T extends Pick<OrderItem, 'group' | 'kind'>>(lines: T[], sections: ReturnType<typeof sectionsOf>): T[] {
  if (!sections) return lines;
  return lines
    .map((l, k) => ({ l, k }))
    .sort((a, b) => sections.rank(a.l) - sections.rank(b.l) || a.k - b.k)
    .map((x) => x.l);
}

/** Not one group may change its way: alternatives need the lines outside the job's group to be drafts (none agreed or waiting). */
export function canBeChoice(order: Order, items: OrderItem[]): boolean {
  const on = chosenGroup(order);
  const groups = groupsOf(order);
  return items.every((i) => i.kind === 'discount' || groupOf(i, groups) === on || i.approvalState === 'draft' || i.approvalState === 'declined' || i.approvalState === 'cancelled');
}
