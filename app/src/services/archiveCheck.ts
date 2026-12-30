import { openMoney, type OpenMoney } from '../domain/archiveCheck';
import { activeInvoice, amendingInvoice, canAmendInvoice, paidNet } from '../domain/invoice';
import { lockedMonthOf } from '../domain/monthLock';
import { orderLocked } from '../domain/orderLock';
import { LEAVES_FROM } from '../domain/stages';
import { canLeaveOnDebt } from './flow';
import { loadJobSpending } from './jobSpending';
import { bundleAmountDue, type OrderBundle } from './orders';

/** What is still open on a job going to the archive (v1.139, domain/archiveCheck.ts) — read at the tap, never for the board's list. */
export async function moneyLeft(b: OrderBundle): Promise<OpenMoney | undefined> {
  // (an invoice opened for changes is still an invoice out)
  const open = amendingInvoice(b.invoices);
  const invoiced = !!activeInvoice(b.invoices) || !!open;
  const due = bundleAmountDue(b);
  const signed = !!activeInvoice(b.invoices) && due > 0 && LEAVES_FROM.includes(b.order.stage) && b.debts.some((d) => d.status === 'open');
  const spent = invoiced ? undefined : await loadJobSpending(b.order.id);
  return openMoney({
    invoiced,
    // (while it is open for changes the due is of the lines agreed so far: the paper given still says its own sum)
    dueFils: open ? Math.max(due, open.totalFils - paidNet(b.payments)) : due,
    paidFils: paidNet(b.payments),
    spentFils: spent ? spent.expenses.reduce((s, e) => s + e.amountFils, 0) - spent.refundFils : 0,
    canDebt: signed || canLeaveOnDebt(b),
    signed,
    // (as on the job itself: a locked one, a month closed — not from here either)
    canCancel: !orderLocked(b.order) && !lockedMonthOf(b.order, b.invoices, b.customer) && canAmendInvoice(b.order.stage, b.invoices),
  });
}
