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
    autoLabour: _auto,
    // a new line is in no request: nothing could take «Магазин теперь просит» off it
    shopNow: _shopNow,
    // v1.45: its group is the job's own (a group within the same job — services/lineGroups.ts puts it)
    group: _group,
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
  // Work done outside — who does it, not its payment (the expense is the job's it was paid on).
  if (outsource) copy.outsource = { ...(outsource.supplierId ? { supplierId: outsource.supplierId } : {}), state: outsource.state === 'back' ? 'back' : 'todo' };
  return copy;
}

/** A job and its copy (or two copies of one job) — one visit of the car: not each other's «earlier visit». */
export function sameVisit(a: Pick<Order, 'id' | 'copyOf'>, b: Pick<Order, 'id' | 'copyOf'>): boolean {
  return a.copyOf?.id === b.id || b.copyOf?.id === a.id || (!!a.copyOf && a.copyOf.id === b.copyOf?.id);
}
