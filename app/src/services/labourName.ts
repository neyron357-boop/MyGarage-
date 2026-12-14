import { db } from '../db/db';
import { labourRenames } from '../domain/labourName';
import { linesByGroup } from '../domain/lineGroups';
import { settleLabour } from './labourLine';
import { settleFollowUps } from './followUps';

/**
 * The job's labour charges named by its parts again (v0.80, domain/labourName.ts): after a line is added, changed,
 * taken off or brought back. Only drafts change; a name typed by hand stays. First (v0.90, #70) the labour charge last of
 * the lines and priced by the garage's history while nobody typed its price (services/labourLine.ts).
 */
export async function syncLabourNames(orderId: string): Promise<void> {
  // v1.65: as `settleLabour` read them, when it changed nothing — not read again
  let read = await settleLabour(orderId);
  // v1.76: the services the parts brought follow them (more pads — more discs; the parts gone — they go).
  if (await settleFollowUps(orderId, read)) read = undefined;
  const [order, items] = read ? [read.order, read.items] : await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
  // v1.45 (#40): each group's labour charge named by its own parts.
  for (const lines of order ? linesByGroup(order, items) : [items]) for (const r of labourRenames(lines)) await db.items.update(r.id, r.patch);
}
