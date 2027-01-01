import { db, uid } from '../db/db';
import { withRemoved } from '../domain/bin';
import { nowIso } from '../domain/dates';
import { activeInvoice } from '../domain/invoice';
import { byPosition } from '../domain/items';
import { lineCopy } from '../domain/jobCopy';
import { adviceGroup, canBeChoice, chosenGroup, copyable, draftGroup, emptyAddition, draftLines, FIRST_GROUP, groupLines, groupOf, groupsChoice, groupsOf, groupTitle, hasGroups, isApart, isWork, movable, movedTo, switchOf } from '../domain/lineGroups';
import type { LineGroup, Order, OrderItem } from '../domain/types';
import { changeLines, DISCOUNT_TABLES, syncDiscount, tellDiscount } from './discount';
import { AppError } from './errors';
import { oneAtATime } from './serial';
import { ensureLabourLine, removeItem } from './estimate';
import { approveAll, restoreLines, reviseLine, syncStage, takeBack, type AgreedHow } from './flow';
import { settleGroups } from './groupFlags';
import { followsBack } from './followUps';
import { labourBack } from './labourLine';
import { syncLabourNames } from './labourName';
import { logEvent } from './orders';

/*
 * A job's groups of lines (v1.45, the owner's note #40; the rules — domain/lineGroups.ts): the tabs above its lines, a group made
 * by «＋» (empty), lines moved or copied between them, one group chosen as the job's. Written only here. Before the invoice, on an
 * open job — as every change of its lines.
 */

async function changeable(orderId: string): Promise<{ order: Order; items: OrderItem[] }> {
  const [order, items, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order) throw new AppError('err.notFound');
  if (activeInvoice(invoices)) throw new AppError('err.invoiceExists');
  if (order.stage === 'closed' || order.stage === 'cancelled') throw new AppError('err.notFound');
  return { order, items };
}

/** What follows any change of the job's lines: its discount, labour charges, groups' flags and stage. */
async function after(orderId: string, moved?: string[]): Promise<void> {
  await syncDiscount(orderId);
  await syncLabourNames(orderId, moved);
  await syncStage(orderId);
}

const nameOf = (order: Order, id: string) => groupTitle(order, id, order.docLanguage);

/**
 * A new group, empty (the owner: «создаёт вторую группу с пустыми позициями») — the last tab; the first written too. The job's first
 * groups say what they are (v1.56): `'parts'` — additions to the work, every group counts (by default); `'choice'` — alternatives (a
 * WhatsApp request «original or copy»). A job whose groups were made before keeps its way. v1.63 — `'advice'`: the job's
 * recommendations (one a job — the one there is, if made already), always the last tab; a group made after it goes before it.
 * v1.108 — `'draft'`: the manager's own draft (one a job too), after the work's tabs, before the recommendations.
 */
export async function addLineGroup(orderId: string, are: 'parts' | 'choice' | 'advice' | 'draft' = 'parts'): Promise<LineGroup> {
  const { order } = await changeable(orderId);
  const had = are === 'advice' ? adviceGroup(order) : are === 'draft' ? draftGroup(order) : undefined;
  if (had) return had;
  const work = are === 'parts' || are === 'choice';
  // Said what the groups are when the second group of work comes (v1.93): a name typed on the only tab wrote the groups without it.
  const first = !order.lineGroups?.length || (!order.groupsAre && order.lineGroups.filter(isWork).length <= 1);
  const groups = order.lineGroups?.length ? order.lineGroups : [{ id: FIRST_GROUP, name: '', createdAt: order.createdAt }];
  const group: LineGroup = { id: uid(), name: '', createdAt: nowIso(), ...(are === 'advice' ? { advice: true as const } : are === 'draft' ? { draft: true as const } : {}) };
  // The work's tabs, the draft, the recommendations last (an addition's number counts the additions only).
  const all = [...groups, group];
  const next = [...all.filter(isWork), ...all.filter((g) => g.draft), ...all.filter((g) => g.advice)];
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { lineGroups: next, ...(first ? { groupsAre: order.groupsAre ?? (are === 'choice' ? 'choice' : 'parts') } : {}) });
    await logEvent(orderId, are === 'advice' ? 'advice_added' : are === 'draft' ? 'draft_added' : 'line_group_added', { n: work ? all.filter(isWork).length : groups.length + 1 });
  });
  return group;
}

/**
 * A tab made with its first line (v1.151, №18: «пустых вкладок не бывает»): `put` writes into the group — the one there is (`made` — of
 * the same sheet a moment ago; an addition left empty; the job's draft or recommendations), else a new one; nothing written — the job
 * is as it was. One at a time: two lines typed fast are of one new addition.
 */
export function intoNewGroup<T>(orderId: string, are: 'parts' | 'choice' | 'advice' | 'draft', put: (group: string) => Promise<T>, made?: () => string | undefined): Promise<{ group: string; out: T }> {
  return oneAtATime(`line-group:${orderId}`, async () => {
    const { order: was, items: had } = await changeable(orderId);
    const mine = made?.();
    const have = mine && was.lineGroups?.some((g) => g.id === mine) ? mine : are === 'parts' || are === 'choice' ? emptyAddition(was, had)?.id : undefined;
    const group = have ?? (await addLineGroup(orderId, are)).id;
    const drop = async () => {
      if (was.lineGroups?.some((g) => g.id === group)) return;
      const [order, items] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
      if (!order || items.some((i) => i.group === group)) return;
      const left = groupsOf(order).filter((g) => g.id !== group);
      await db.orders.update(orderId, was.lineGroups?.length ? { lineGroups: left } : { lineGroups: undefined, groupsAre: was.groupsAre });
    };
    try {
      const out = await put(group);
      await drop();
      return { group, out };
    } catch (e) {
      await drop();
      throw e;
    }
  });
}

/**
 * What the job's groups are (v1.56, a group's sheet): `'parts'` — every group counts (lines aside come back as drafts: «Не отправлены
 * клиенту»); `'choice'` — alternatives, the job's group counts (only while the others are drafts). Before the invoice. Returns the way
 * it was (for «Отменить»).
 */
export async function setGroupsAre(orderId: string, are: 'parts' | 'choice'): Promise<'parts' | 'choice'> {
  const { order, items } = await changeable(orderId);
  const was = groupsChoice(order) ? 'choice' : 'parts';
  if (was === are) return was;
  if (are === 'choice' && !canBeChoice(order, items)) throw new AppError('err.groupsTold');
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { groupsAre: are });
    await logEvent(orderId, 'line_groups_are', { are });
  });
  await settleGroups(orderId);
  await after(orderId);
  return was;
}

/** Its name, as typed («Оригинал», «Копия»); empty — «Группа N». */
export async function renameLineGroup(orderId: string, id: string, name: string): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const groups = groupsOf(order);
  if (!groups.some((g) => g.id === id)) return;
  // The only tab named (v1.93): the groups are written now — said to be the job's parts, as `addLineGroup` would.
  await db.orders.update(orderId, { lineGroups: groups.map((g) => (g.id === id ? { ...g, name: name.trim().slice(0, 40) } : g)), ...(!order.lineGroups?.length && !order.groupsAre ? { groupsAre: 'parts' as const } : {}) });
}

export interface GroupGone {
  orderId: string;
  groups: LineGroup[];
  removed: OrderItem[];
}

/**
 * A group off the job (not the job's own — another is chosen first): its drafts into the job's bin, as lines taken off. With
 * «Отменить» (`restoreLineGroup`).
 */
export async function removeLineGroup(orderId: string, id: string): Promise<GroupGone> {
  const { order, items } = await changeable(orderId);
  const groups = groupsOf(order);
  if (!groups.some((g) => g.id === id) || groups.length < 2) throw new AppError('err.notFound');
  // The job's work is never only its recommendations (v1.63) or the draft: the last group of the work stays.
  if (!groups.some((g) => g.id !== id && isWork(g))) throw new AppError('err.notFound');
  if (isApart(order, id)) {
    // (nobody was told of its lines)
  } else if (groupsChoice(order)) {
    if (chosenGroup(order) === id) throw new AppError('err.groupChosen');
  } else if (groupLines(order, items, id).some((i) => i.approvalState !== 'draft' && i.approvalState !== 'declined' && i.approvalState !== 'cancelled')) {
    // The job's parts (v1.56): a group whose lines the customer was told of stays (they are the work).
    throw new AppError('err.groupsTold');
  }
  const name = nameOf(order, id);
  const removed: OrderItem[] = [];
  for (const i of groupLines(order, items, id).filter((x) => x.approvalState === 'draft')) {
    const r = await removeItem(i.id);
    if (r) removed.push(r);
  }
  const left = groups.filter((g) => g.id !== id);
  await db.transaction('rw', db.orders, db.events, async () => {
    const now = (await db.orders.get(orderId)) ?? order;
    await db.orders.update(orderId, { lineGroups: left, ...(removed.length ? { removedLines: withRemoved(now, removed, nowIso()) } : {}) });
    await logEvent(orderId, 'line_group_removed', { name, n: removed.length });
  });
  await after(orderId);
  return { orderId, groups, removed };
}

/** «Отменить» of a group taken off: the group in its place, its lines out of the bin. */
export async function restoreLineGroup(u: GroupGone): Promise<void> {
  await db.orders.update(u.orderId, { lineGroups: u.groups });
  if (u.removed.length) await restoreLines(u.removed);
  else await after(u.orderId);
}

/** Where lines were before a move (its «Отменить»). */
export type LinesWere = { orderId: string; lines: Pick<OrderItem, 'id' | 'group' | 'unconfirmed'>[] };

/**
 * Lines moved to another group (the owner: «позиции можно перемещать… между группами»): drafts — a line the customer was told of
 * stays where he saw it (it can be copied). Aside, or the job's again, by where they go.
 */
export async function moveToGroup(itemIds: string[], to: string): Promise<LinesWere | null> {
  const first = itemIds.length ? await db.items.get(itemIds[0]) : undefined;
  if (!first) return null;
  const { order, items } = await changeable(first.orderId);
  const groups = groupsOf(order);
  if (!groups.some((g) => g.id === to)) throw new AppError('err.notFound');
  const wanted = new Set(itemIds);
  const moving = items.filter((i) => wanted.has(i.id) && movable(i, order, to) && groupOf(i, groups) !== to);
  if (!moving.length) return null;
  await changeLines(order.id, async () => {
    for (const i of moving) await db.items.update(i.id, movedTo(order, i, to));
    await logEvent(order.id, 'lines_moved', { n: moving.length, name: nameOf(order, to) });
  });
  await after(order.id, moving.map((i) => i.id));
  return { orderId: order.id, lines: moving.map((i) => ({ id: i.id, group: i.group, unconfirmed: i.unconfirmed })) };
}

/** «Отменить» of a move: each line back in its group (its flags settle by the group chosen now), and what the app took off after it. */
export async function putLinesBack(u: LinesWere): Promise<void> {
  await changeLines(u.orderId, async () => {
    for (const l of u.lines) if (await db.items.get(l.id)) await db.items.update(l.id, { group: l.group, unconfirmed: l.unconfirmed });
  });
  const ids = u.lines.map((l) => l.id);
  await labourBack(u.orderId, ids);
  await followsBack(u.orderId, ids);
  await after(u.orderId, ids);
}

/**
 * Lines copied into another group (the owner: «…или копировать между группами»): each a draft of its own there — its name, price,
 * cost, supplier, description (`lineCopy`: not what the customer was told or agreed, not its photos, not the stock it took) — after
 * the group's lines. Returns the copies' ids (for «Отменить»).
 */
export async function copyToGroup(itemIds: string[], to: string): Promise<{ orderId: string; ids: string[] } | null> {
  const first = itemIds.length ? await db.items.get(itemIds[0]) : undefined;
  if (!first) return null;
  const { order, items } = await changeable(first.orderId);
  if (!groupsOf(order).some((g) => g.id === to)) throw new AppError('err.notFound');
  const wanted = new Set(itemIds);
  const source = items.filter((i) => wanted.has(i.id) && copyable(i)).sort(byPosition);
  if (!source.length) return null;
  const now = nowIso();
  const end = items.reduce((m, i) => Math.max(m, i.position ?? 0), 0) + 1;
  const copies = source.map((i, k): OrderItem => {
    const c = lineCopy(i, { orderId: order.id, id: uid(), at: now, position: end + k });
    // The garage's own shelf is taken by the line that took it, not by its copy (v1.24: «left» is counted from the lines).
    delete c.fromStock;
    return { ...c, ...movedTo(order, { unconfirmed: i.unconfirmed === true && i.approvalState === 'draft' ? true : undefined }, to) };
  });
  await changeLines(order.id, async () => {
    await db.items.bulkAdd(copies);
    await logEvent(order.id, 'lines_copied', { n: copies.length, name: nameOf(order, to) });
  });
  await after(order.id);
  return { orderId: order.id, ids: copies.map((c) => c.id) };
}

/** «Отменить» of a copy: the copies go (those still drafts). */
export async function dropCopies(u: { orderId: string; ids: string[] }): Promise<void> {
  const left = (await db.items.bulkGet(u.ids)).filter((i): i is OrderItem => !!i && i.approvalState === 'draft');
  await changeLines(u.orderId, () => db.items.bulkDelete(left.map((i) => i.id)));
  await after(u.orderId);
}

/**
 * The customer chose this group (the owner's choice: the groups are alternatives): its lines are the job's — the quote, «Готово»,
 * the invoice, the money; the group that was — aside, its lines the customer was told of drafts again (taken back, or agreed and
 * now not: he chose the other). `told` — there were such: no «Отменить» then (the screen asks first).
 */
export async function chooseLineGroup(orderId: string, to: string): Promise<{ from: string; told: boolean }> {
  const { order, items } = await changeable(orderId);
  if (!groupsOf(order).some((g) => g.id === to)) throw new AppError('err.notFound');
  const from = chosenGroup(order);
  // The job's parts (v1.56): nothing to choose — every group counts; the recommendations (v1.63) are never the job's.
  if (from === to || !groupsChoice(order) || isApart(order, to)) return { from, told: false };
  // (v1.154.1: a discount told by an older version — by the rule while its tabs are as he sees them: this group is at the sum on its tab)
  await syncDiscount(orderId, { changed: groupLines(order, items, to).map((i) => i.id) });
  const { back, revise } = switchOf(order, items);
  if (back.length) await takeBack(back);
  for (const id of revise) await reviseLine(id);
  await db.transaction('rw', db.orders, db.events, async () => {
    // The groups sent to the customer (v1.45.1): a group chosen since — he chose; his later «2» is not asked again.
    await db.orders.update(orderId, { groupOn: to, ...(order.groupsSent && !order.groupsSent.answered ? { groupsSent: { ...order.groupsSent, answered: nowIso() } } : {}) });
    await logEvent(orderId, 'line_group_chosen', { name: nameOf(order, to) });
  });
  await settleGroups(orderId);
  await after(orderId);
  return { from, told: back.length + revise.length > 0 };
}

/** Where the draft's lines were before they became the job's (its «Отменить»): its tab then, the lines moved. */
export interface DraftMoved {
  to: string;
  draft: LineGroup;
  were: LinesWere;
  /** Those marked ordered or here while still in the draft: they go back as they were. */
  bought: string[];
}

/** Of these moved lines — only those (× on a part of them). */
export const onlyMoved = (u: DraftMoved, only?: readonly string[]): DraftMoved => (only ? { ...u, were: { ...u.were, lines: u.were.lines.filter((l) => only.includes(l.id)) } } : u);

const isBought = (i: Pick<OrderItem, 'procurementStatus'>) => !!i.procurementStatus && i.procurementStatus !== 'needed';

/**
 * «В заказ» of the draft (v1.108, the owner's note №122): every line of it into the job's group — from now they count, and the parts
 * bring what a part added by hand brings (the labour charge, the services: `ensureLabourLine`). The tab goes with its last line (an
 * archive in it keeps it). None — nothing in it. v1.118 (№137): `itemIds` — only these of them (the parts being ordered); the rest stay
 * in the draft.
 */
export async function draftToJob(orderId: string, itemIds?: readonly string[]): Promise<DraftMoved | null> {
  const { order, items } = await changeable(orderId);
  const g = draftGroup(order);
  const lines = draftLines(order, items).filter((i) => !itemIds || itemIds.includes(i.id));
  if (!g || !lines.length) return null;
  const to = chosenGroup(order);
  const were = await moveToGroup(lines.map((i) => i.id), to);
  if (!were) return null;
  if (groupLines(order, items, g.id).length === lines.length) await db.orders.update(orderId, { lineGroups: groupsOf(order).filter((x) => x.id !== g.id) });
  const now = (await db.orders.get(orderId)) ?? order;
  await ensureLabourLine(orderId, hasGroups(now) ? to : undefined);
  await syncStage(orderId);
  return { to, draft: g, were, bought: lines.filter(isBought).map((i) => i.id) };
}

/** Which of the lines moved go back: not agreed to since, nor ordered. */
export async function linesBack(u: DraftMoved): Promise<string[]> {
  return (await db.items.bulkGet(u.were.lines.map((l) => l.id))).flatMap((i) => (i?.approvalState === 'draft' && (!isBought(i) || u.bought.includes(i.id)) ? [i.id] : []));
}

/**
 * «Отменить» of «В заказ»: the draft's tab and its lines back in it (what the parts brought goes by itself, untouched). v1.118: only its
 * own tab — a group made meanwhile stays; a line agreed to or ordered since stays the job's (in the draft it would count and could not
 * leave it).
 */
export async function draftBack(u: DraftMoved): Promise<void> {
  const order = await db.orders.get(u.were.orderId);
  if (!order) return;
  const back = await linesBack(u);
  const lines = u.were.lines.filter((l) => back.includes(l.id));
  if (!lines.length) return;
  const groups = groupsOf(order);
  const had = draftGroup(order);
  if (!had) await db.orders.update(order.id, { lineGroups: [...groups.filter((g) => !g.advice), u.draft, ...groups.filter((g) => g.advice)] });
  // (another draft made since — one a job — is theirs)
  await putLinesBack({ orderId: order.id, lines: lines.map((l) => ({ ...l, group: (had ?? u.draft).id })) });
}

/**
 * Every group went to the customer in one message and one PDF (v1.45.1; after «Отправить» really sent it): which, in the numbers he
 * saw — his answer «2» is read against them (services/customerReply.ts).
 */
export async function markGroupsSent(orderId: string, ids: string[]): Promise<void> {
  await db.transaction('rw', DISCOUNT_TABLES(), async () => {
    await db.orders.update(orderId, { groupsSent: { at: nowIso(), ids } });
    await tellDiscount(orderId);
    await logEvent(orderId, 'line_groups_sent', { n: ids.length });
  });
}

/**
 * The customer chose a group of those sent (his WhatsApp «2», the manager's tap on it): it is the job's, its lines agreed — as the
 * options' answer was (v0.90). The others stay aside. `how` (v1.110, D4) — his words and where he said them, kept with the decision.
 */
export async function takeGroupAnswer(orderId: string, to: string, how: AgreedHow = {}): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (chosenGroup(order) !== to) await chooseLineGroup(orderId, to);
  const now = await db.orders.get(orderId);
  if (now?.groupsSent && !now.groupsSent.answered) await db.orders.update(orderId, { groupsSent: { ...now.groupsSent, answered: nowIso() } });
  await approveAll(orderId, how);
}
