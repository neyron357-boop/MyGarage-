import { db } from '../db/db';
import { activeInvoice } from '../domain/invoice';
import { timeAsks, timeSaid, type TimeAsk } from '../domain/labourTime';
import { orderLocked } from '../domain/orderLock';
import { aiOn, askAi } from './ai';
import { recordsFresh } from './sync/engine';

/*
 * The time of a job's labour, said by the garage's AI (v1.130, note №152; the question — domain/labourTime.ts). Asked only by the job's
 * screen, for the work a person is looking at (features/job/useLabourTime.ts): a job nobody opens costs nothing. Kept on the labour
 * charge (`OrderItem.labourTime`) — once for the same work and car, on every device; the server keeps the answer a year. It changes no
 * price, name or status and goes in no document or message.
 */

const asking = new Set<string>();
/** What failed (the AI away, a server not started again since the update) — not asked again at once. */
const failed = new Map<string, number>();
export const AGAIN_MS = 60_000;

/** The labour of a job's group now; none — it is not to be asked (done, invoiced, locked, known already). */
async function askNow(orderId: string, itemId: string): Promise<TimeAsk | undefined> {
  const [order, items, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order || order.imported || ['delivered', 'closed', 'cancelled'].includes(order.stage) || activeInvoice(invoices) || orderLocked(order)) return undefined;
  const ask = timeAsks(order, items, await db.vehicles.get(order.vehicleId)).find((a) => a.itemId === itemId);
  const charge = items.find((i) => i.id === itemId);
  return !ask || charge?.done || charge?.labourTime?.key === ask.key ? undefined : ask;
}

/** The time asked and kept: 'put'; 'none' — nothing to ask or to show; 'later' — not answered now, to be asked again in a while. */
export async function aiLabourTime(orderId: string, itemId: string): Promise<'put' | 'none' | 'later'> {
  if (!aiOn()) return 'none';
  const ask = await askNow(orderId, itemId);
  if (!ask) return 'none';
  const id = `${itemId}|${ask.key}`;
  if (asking.has(id) || Date.now() - (failed.get(id) ?? -AGAIN_MS) < AGAIN_MS) return 'later';
  asking.add(id);
  try {
    const r = await askAi<{ min?: number; max?: number; sure?: number }>('labour-time', { car: ask.car, parts: ask.parts, work: ask.work }, `labour-time:${itemId}`);
    // A row goes to the server whole: what another device put on the charge meanwhile (a price, a yes) comes here first.
    if (!(await recordsFresh())) throw new Error('not in step with the garage yet');
    // The work changed while it was asked — this is no answer to it (the screen asks for what is there now).
    if ((await askNow(orderId, itemId))?.key !== ask.key) return 'none';
    const said = timeSaid(r);
    await db.items.update(itemId, { labourTime: { key: ask.key, ...said } });
    return said.hi > 0 ? 'put' : 'none';
  } catch {
    failed.set(id, Date.now());
    return 'later';
  } finally {
    asking.delete(id);
  }
}
