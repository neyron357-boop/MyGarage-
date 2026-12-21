import { jobLines, liveLines } from './flow';
import { tidyDetail } from './lineDetail';
import { groupOf, groupsChoice, groupsOf, isAdvice } from './lineGroups';
import { isLabourCharge } from './linePrices';
import type { Order, OrderItem } from './types';

/*
 * The same line twice on a job (v1.101, the owner's note №100: «сделать защиту от случайных дублей»). Job №546, 20/12: «RTA PASSING»,
 * agreed, could not be moved to the group «INSURANCE/RTA» (a line the customer was told of stayed where it was) — it was copied there,
 * both counted (the groups are additions), and the invoice went out with it twice. The same day's job showed «BRAKE PAD ORIGINAL»
 * typed twice 25 s apart. What is «the same line» — only here; the job's screen marks both, «Готово» says them before the invoice,
 * «Добавить позицию» asks a second tap. Pure.
 */

/** A line's name as compared: capitals, one space, no dot or comma at its end. */
export function twinName(name: string): string {
  return name
    .toLocaleUpperCase('en')
    .replace(/\s+/g, ' ')
    .replace(/[\s.,;:·]+$/, '')
    .trim();
}

const namesOf = (i: Pick<OrderItem, 'titleEn' | 'titleRu'>): string[] => [...new Set([i.titleEn, i.titleRu].filter((x): x is string => !!x).map(twinName).filter(Boolean))];

/** Its description as compared (none — empty). */
const detailOf = (i: Pick<OrderItem, 'detail'>): string => twinName(tidyDetail(i.detail) ?? '');

/**
 * Lines the app keeps one of in each group by itself — the labour charge, a service a part brought: two of them are the same line
 * only in the same group (each addition has its own).
 */
const perGroup = (i: OrderItem): boolean => !!i.autoLabour || !!i.follow || namesOf(i).some(isLabourCharge);

/** Two lines are one twice: a name in common, the same description when both have one, the same group when they are per group. */
function twins(a: OrderItem, b: OrderItem, groupOfLine: (i: OrderItem) => string): boolean {
  if (!namesOf(a).some((n) => namesOf(b).includes(n))) return false;
  const da = detailOf(a);
  const db = detailOf(b);
  if (da && db && da !== db) return false;
  if ((perGroup(a) || perGroup(b)) && groupOfLine(a) !== groupOfLine(b)) return false;
  return true;
}

/** The lines a job bills — its total, its quote, its invoice: not the discount, not a line aside; the oldest first (v1.106: the check of the lines too). */
export function countedLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] {
  return liveLines(items)
    .filter((i) => i.kind !== 'discount' && !isAdvice(order, i.group))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The lines a job counts twice — in its total, its quote, its invoice: for each such line, the others like it (oldest first). Not
 * the discount, not a line aside (an option not chosen, the recommendations, one in the archive) — those do not count.
 */
export function lineTwins(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): Map<string, OrderItem[]> {
  const groups = groupsOf(order);
  const g = (i: OrderItem) => groupOf(i, groups);
  const counted = countedLines(order, items);
  const out = new Map<string, OrderItem[]>();
  for (const a of counted)
    for (const b of counted) {
      if (a.id === b.id || !twins(a, b, g)) continue;
      out.set(a.id, [...(out.get(a.id) ?? []), b]);
    }
  return out;
}

/**
 * Of each set of twins, the ones to take off so one is left: the newest drafts (a draft is what can be taken off at once — into the
 * job's bin, with «Отменить»); the one left — the oldest, or the one the customer was told of. Nothing — none of them is a draft.
 */
export function extraTwins(twinsOf: Map<string, OrderItem[]>, items: OrderItem[]): OrderItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const out: OrderItem[] = [];
  for (const [id, others] of twinsOf) {
    if (seen.has(id)) continue;
    const set = [byId.get(id)!, ...others].filter(Boolean).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    set.forEach((i) => seen.add(i.id));
    // the one kept: told of first (pending, agreed), else the oldest
    const keep = set.find((i) => i.approvalState !== 'draft') ?? set[0];
    out.push(...set.filter((i) => i !== keep && i.approvalState === 'draft'));
  }
  return out;
}

/**
 * A line of this name already on the job where a new line of `group` would stand beside it — what «Добавить позицию» asks a second
 * tap for: the groups are additions — anywhere on the job (they all count), but the recommendations; options to choose, or the
 * recommendations — the same group (the same line in another option is the point). The archive counts too (it is on the job).
 */
export function sameOnJob(order: Pick<Order, 'lineGroups' | 'groupsAre'>, items: OrderItem[], name: string, group?: string): OrderItem | undefined {
  const n = twinName(name);
  if (!n) return undefined;
  const groups = groupsOf(order);
  const to = group && groups.some((x) => x.id === group) ? group : groups[0].id;
  const alone = groupsChoice(order) || isAdvice(order, to);
  return jobLines(items).find(
    (i) => i.kind !== 'discount' && namesOf(i).includes(n) && (alone ? groupOf(i, groups) === to : !isAdvice(order, i.group)),
  );
}
