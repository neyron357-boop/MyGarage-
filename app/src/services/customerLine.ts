import { db } from '../db/db';
import { customerLineOf, type CustomerLine } from '../domain/customerLine';
import { dubaiDate, nowIso } from '../domain/dates';
import { groupDebts } from '../domain/debts';
import { loadDebtJobs, loadHistoryDebts } from './debts';
import { statusOf } from './flow';
import { loadOrderBundles } from './orders';

/**
 * A customer's line (v1.54, the status audit, С6 — domain/customerLine.ts): what they owe, by the same reading as «Долги» (the jobs
 * gone with money due and the invoices from before the app), and their jobs still in the garage, each with its one status. Read for
 * one customer — the card, a found customer, their chat.
 */
export async function loadCustomerLine(customerId: string, { debtOnly = false, now = nowIso() }: { debtOnly?: boolean; now?: string } = {}): Promise<CustomerLine> {
  // A car found in the search says only its owner's debt (its own job's status is beside it): their jobs are not read then.
  const [jobs, history, orders] = await Promise.all([loadDebtJobs(customerId), loadHistoryDebts(customerId), debtOnly ? [] : db.orders.where('customerId').equals(customerId).toArray()]);
  const debtor = groupDebts(jobs, history)[0];
  const open = orders.filter((o) => o.stage !== 'delivered' && o.stage !== 'closed' && o.stage !== 'cancelled');
  const bundles = await loadOrderBundles(open);
  const cars = bundles.flatMap((b) =>
    b
      ? [
          {
            orderId: b.order.id,
            vehicleId: b.vehicle.id,
            name: [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || `№${b.order.number}`,
            status: statusOf(b, now),
            bookedFor: b.order.bookedFor,
          },
        ]
      : [],
  );
  return customerLineOf(debtor, cars, dubaiDate(now));
}
