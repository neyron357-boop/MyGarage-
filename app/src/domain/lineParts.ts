import { itemAmounts } from './items';
import type { OrderItem } from './types';

/*
 * A job's lines in parts (v1.152, the owner's №19: «По частям»): what the customer agreed to, what he is asked about now, what he has
 * not seen — each part its own heading with how many lines and their sum, so the rows carry no marks. The parts' sums with the
 * discount are the job's total to the fils. No headings while there is nothing to tell apart: nothing went to the customer, or
 * everything here is agreed. Pure.
 */

export type PartKey = 'agreed' | 'waiting' | 'new';

export interface LinePart {
  key: PartKey;
  items: OrderItem[];
  /** With VAT, their own discounts taken; the job's discount is none of them (it stands over the total). */
  gross: number;
}

const partOf = (i: OrderItem): PartKey => (i.approvalState === 'approved' ? 'agreed' : i.approvalState === 'pending' ? 'waiting' : 'new');

/** Did the customer hear of the job's lines: some wait for his answer, or — of one who is asked (`consentOf`) — some are agreed. */
export const customerHeard = (live: OrderItem[], asked: boolean): boolean => live.some((i) => i.kind !== 'discount' && (i.approvalState === 'pending' || (asked && i.approvalState === 'approved')));

/**
 * What the customer waits for or has not seen on the job's OTHER tabs, while the open one has none of it (v1.154.1): the quote is one for the
 * whole job, so «Напомнить» and «Отправить» are on every tab — an addition typed after the quote left the main tab with neither.
 * `live` — the job's lines that count.
 */
export function partsElsewhere(live: OrderItem[], lines: OrderItem[], heard: boolean): LinePart[] {
  const here = new Set(lines.map((i) => i.id));
  const has = new Set(lines.map(partOf));
  return lineParts(live.filter((i) => i.kind !== 'discount' && !here.has(i.id)), heard).filter((p) => p.key !== 'agreed' && !has.has(p.key));
}

/**
 * `lines` — of the open tab, in their order (no discount, nothing refused or archived); `heard` — `customerHeard` of the whole job
 * (another tab's too: what is new here is new to a customer who has the rest). Empty — one list, no headings.
 */
export function lineParts(lines: OrderItem[], heard: boolean): LinePart[] {
  if (!heard) return [];
  const parts = (['agreed', 'waiting', 'new'] as const)
    .map((key) => ({ key, items: lines.filter((i) => partOf(i) === key) }))
    .filter((p) => p.items.length)
    .map((p) => ({ ...p, gross: p.items.reduce((n, i) => n + itemAmounts(i).gross, 0) }));
  return parts.length === 1 && parts[0].key === 'agreed' ? [] : parts;
}
