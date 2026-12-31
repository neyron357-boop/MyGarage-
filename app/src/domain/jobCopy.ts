import { jobLines } from './flow';
import { byPosition } from './items';
import { draftLines, notDraft } from './lineGroups';
import type { Order, OrderItem } from './types';

/*
 * A job's copy (v1.17, the owner: «очень не хватает дублирования заказа… для этого же заказа нужно разделить на два инвойса…
 * кнопка, которая создаёт дубликат, потом перехожу на этот дубликат, убираю или добавляю… получается два заказа одного клиента»):
 * the same customer and car, the same visit, the lines picked — each a draft of its own with its price, cost and supplier,
 * nothing the customer was told or agreed, no document, no money. Written only by services/jobCopy.ts.
 */

/**
 * The lines a copy can take, in the job's order: those its screen lists (drafts, sent, agreed) — not the discount (it is set anew),
 * not the manager's draft: those are offered apart (`copyableDraft`), copied only when picked.
 */
export function copyableLines(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] {
  return jobLines(notDraft(order, items))
    .filter((i) => i.kind !== 'discount')
    .sort(byPosition);
}

/**
 * The lines of the manager's draft a copy can take (v1.132, note №154: «чтобы можно было перенести позиции не только из главной
 * вкладки, но и с черновика») — in the copy they are lines of the job as any other: priced by it, counted.
 */
export function copyableDraft(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): OrderItem[] {
  return draftLines(order, items);
}

/**
 * v1.139 (the audit of 30/12, №24): the car left with the job this one was copied from — both are of one visit, and a car handed over is not
 * here for its second invoice either. A car that came again after that — here. A cancelled original says nothing (it often only gave way to
 * its copy). `byId` — the originals up the chain (a copy of a copy).
 */
export function leftWithOriginal(copy: Pick<Order, 'id' | 'copyOf' | 'stage' | 'arrivedAt' | 'createdAt'>, byId: ReadonlyMap<string, Pick<Order, 'id' | 'copyOf' | 'stage' | 'arrivedAt' | 'deliveredAt' | 'closedAt' | 'stageChangedAt' | 'boardTab'>>): boolean {
  if (copy.stage === 'booked') return false;
  const came = copy.arrivedAt ?? copy.createdAt;
  const been = new Set([copy.id]);
  let up = copy.copyOf?.id;
  while (up && !been.has(up)) {
    been.add(up);
    const o = byId.get(up);
    if (!o) return false;
    if ((o.stage === 'delivered' || o.stage === 'closed') && (came === o.arrivedAt || came <= (o.deliveredAt ?? o.closedAt ?? o.stageChangedAt))) return true;
    // (said by hand: the car stayed — for its own copies too)
    if (o.boardTab === 'here' && o.stage !== 'cancelled') return false;
    up = o.copyOf?.id;
  }
  return false;
}

/**
 * One line for the copy: what it is (name, kind, quantity, price, VAT, its own discount, number, brand) and how it was bought
 * (supplier, cost, offers, where the purchase stands) — as a draft: not sent, not agreed, not done, no versions. Not its
 * photos and diagrams: they are the job's own (they go with it if it is deleted).
 */
export function lineCopy(i: OrderItem, to: { orderId: string; id: string; at: string; position: number }): OrderItem {
  const {
    approvalState: _state,
    introducedInVersionId: _in,
    lastVersionId: _last,
    done: _done,
    doneAt: _doneAt,
    bChoice: _b,
    bNeeded: _bn,
    mediaIds: _media,
    diagramIds: _diagrams,
    diagramMark: _mark,
    diagramMarks: _marks,
    sampleIds: _samples,
    receiptMediaId: _receipt,
    restoredAt: _restored,
    aiFind: _find,
    fitment: _fit,
    autoKind: _kind,
    pricedAt: _priced,
    autoLabour: _auto,
    // a new line is in no request: nothing could take «Магазин теперь просит» off it
    shopNow: _shopNow,
    // v1.45: its group is the job's own (a group within the same job — services/lineGroups.ts puts it)
    group: _group,
    // v1.140: what its line took off the shelf is that line's; only what the manager picked goes along — not taken yet
    shelf,
    shelfIds: _shelfIds,
    outsource,
    ...kept
  } = i;
  if (kept.unconfirmed === 'group') delete kept.unconfirmed;
  const copy: OrderItem = {
    ...kept,
    id: to.id,
    orderId: to.orderId,
    approvalState: 'draft',
    done: false,
    position: to.position,
    createdAt: to.at,
  };
  const picked = (shelf ?? []).flatMap(({ out: _out, costFils: _cost, ...u }) => (u.by === 'hand' ? [u] : []));
  if (picked.length) Object.assign(copy, { shelf: picked, shelfIds: [...new Set(picked.flatMap((u) => (u.id ? [u.id] : [])))] });
  // Work done outside — who does it, not its payment (the expense is the job's it was paid on).
  if (outsource) copy.outsource = { ...(outsource.supplierId ? { supplierId: outsource.supplierId } : {}), state: outsource.state === 'back' ? 'back' : 'todo' };
  return copy;
}

/** The job a copy was made from, through copies of copies; itself — when it is none. */
export function firstOf(order: Pick<Order, 'id' | 'copyOf'>, orders: ReadonlyMap<string, Pick<Order, 'id' | 'copyOf'>>): string {
  let o = order;
  for (let i = 0; i < 20 && o.copyOf; i++) {
    const from = orders.get(o.copyOf.id);
    if (!from) return o.copyOf.id;
    o = from;
  }
  return o.id;
}

/**
 * A job deleted (`gone`) out of a chain of copies (v1.154.1: A → B → C without B were two visits, and the car gone with A was asked to be
 * picked up): its copies are of the job it was made from itself. The first of them deleted — nothing: its copies still name it, all the same
 * one. Not its lines (`itemIds`) — those were the deleted job's. `were` — as they said before, for «Отменить».
 */
export function copiesAfter<O extends Pick<Order, 'id' | 'copyOf'>>(gone: Pick<Order, 'id' | 'copyOf'>, orders: readonly O[]): { id: string; copyOf: NonNullable<Order['copyOf']>; was: NonNullable<Order['copyOf']> }[] {
  const from = gone.copyOf;
  if (!from) return [];
  return orders.flatMap((o) => (o.id !== gone.id && o.copyOf?.id === gone.id ? [{ id: o.id, copyOf: { id: from.id, number: from.number }, was: o.copyOf }] : []));
}

type VisitOf = Pick<Order, 'id' | 'copyOf' | 'stage' | 'arrivedAt' | 'createdAt'> & Partial<Pick<Order, 'boardTab'>>;

/**
 * The car came for this job: not one cancelled, not a booking or a request it never came for (put in the archive, v1.154.1). «Машины нет»
 * said of a car that had come (`arrivedAt`) — it went away again, for a part or for good: that was a visit.
 */
export const carCame = (o: Pick<Order, 'stage'> & Partial<Pick<Order, 'boardTab' | 'arrivedAt'>>): boolean =>
  o.stage === 'delivered' || o.stage === 'closed' || (o.stage !== 'cancelled' && o.stage !== 'booked' && (o.boardTab !== 'request' || !!o.arrivedAt));

/** One visit is a job and its copies, copies of copies too (v1.154.1: A → B → C was two visits): the same first job up the chain. */
const visitOf = (all: VisitOf[], order: Pick<VisitOf, 'id' | 'copyOf'>) => {
  const byId = new Map<string, Pick<VisitOf, 'id' | 'copyOf'>>([...all, order].map((o) => [o.id, o]));
  return (o: Pick<VisitOf, 'id' | 'copyOf'>) => firstOf(o, byId);
};

/**
 * The car's jobs of its visits before this one (the day the car came — v0.88; not a copy of this visit, not one the car did not come
 * for). v1.148: one rule for the last visit's line, what was declined then, and how many there were.
 */
export function earlierVisits<O extends VisitOf>(all: O[], order: Pick<VisitOf, 'id' | 'copyOf' | 'arrivedAt' | 'createdAt'>): O[] {
  const day = order.arrivedAt ?? order.createdAt;
  const visit = visitOf(all, order);
  return all.filter((o) => visit(o) !== visit(order) && carCame(o) && (o.arrivedAt ?? o.createdAt) <= day);
}

/** How many times the car was here before this visit: a job and its copies — once. */
export function visitsBefore(all: VisitOf[], order: Pick<VisitOf, 'id' | 'copyOf' | 'arrivedAt' | 'createdAt'>): number {
  return new Set(earlierVisits(all, order).map(visitOf(all, order))).size;
}
