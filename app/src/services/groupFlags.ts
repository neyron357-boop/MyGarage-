import { db } from '../db/db';
import { asideFixes } from '../domain/lineGroups';

/**
 * The job's groups kept to their rule (v1.45, domain/lineGroups.ts): a draft of a group that is not the job's — aside, a line of the
 * job's group — not (a line back from the bin or «Отменить» after another group was chosen). Silent: no journal, only the flags.
 *
 * v1.108: before anything is counted for the customer too — a quote, a discount, an invoice (services/discount.ts, money.ts, flow.ts):
 * a device still on an older version does not know the manager's draft and takes the flags off its lines.
 */
export async function settleGroups(orderId: string): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order?.lineGroups?.length) return;
  const fixes = asideFixes(order, await db.items.where('orderId').equals(orderId).toArray());
  if (!fixes.length) return;
  await db.transaction('rw', db.items, async () => {
    for (const f of fixes) await db.items.update(f.id, { unconfirmed: f.unconfirmed });
  });
}
