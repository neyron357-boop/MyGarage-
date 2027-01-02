import { paidOffOn, statementOf, type Statement, type StatementPick } from '../domain/account';
import { dubaiDate } from '../domain/dates';
import { invoicePaidAt } from '../domain/invoice';
import type { Customer, Settings } from '../domain/types';
import { db } from '../db/db';
import { customerAccount, type CustomerAccount } from '../services/account';
import { getSettings } from '../services/settings';
import { historyPageView } from './customerReport';
import { invoicePageView, type InvoicePageView } from './documents';
import { drawOff } from './statementOff';

/*
 * What a customer's statement says, gathered from the database; how it looks — pdf/statementPage.tsx, drawn off the page (v1.170).
 */

/** What the statement's PDF is of (v1.36): the invoices picked, the charges beside them, and the invoices' own pages after it. */
export interface StatementRender extends StatementPick {
  invoices?: boolean;
}

/**
 * The pages of the statement's invoices, in its order: this app's — as the Tax Invoice is drawn, stamped PAID when it is
 * paid off (`invoicePaidAt`, as its own PDF); one from before the app — as read off its PDF (PAID when «Оплаты долга» paid it).
 * A job owed without an invoice has no page.
 */
async function invoicePages(account: CustomerAccount, s: Statement, settings: Settings, customer: Customer): Promise<{ key: string; v: InvoicePageView }[]> {
  const out: { key: string; v: InvoicePageView }[] = [];
  for (const l of s.lines) {
    if (l.invoiceId) {
      const [inv, order, invoices, payments] = await Promise.all([db.invoices.get(l.invoiceId), db.orders.get(l.key), db.invoices.where('orderId').equals(l.key).toArray(), db.payments.where('orderId').equals(l.key).toArray()]);
      if (!inv || !order) continue;
      out.push({ key: l.key, v: await invoicePageView(inv.id, invoicePaidAt(inv, invoices, payments, order)) });
    } else if (l.key.startsWith('h:')) {
      const h = await db.historyInvoices.get(l.key.slice(2));
      if (h) out.push({ key: l.key, v: historyPageView(h, settings, customer, paidOffOn(l, account.payments)) });
    }
  }
  return out;
}

/**
 * The customer's statement of the invoices of a period, as a PDF (v0.63: as they stand today — what was paid of them up
 * to today, whenever it was paid; the rest of the account beside them). v1.36: of the invoices picked, with the charges
 * beside them, and — `invoices` — every invoice after it on its own page.
 */
export async function renderStatement(customerId: string, from: string, to: string, opts: StatementRender = {}): Promise<Blob> {
  const [account, settings] = await Promise.all([customerAccount(customerId, { issued: true }), getSettings()]);
  if (!account) throw new Error('not found');
  const today = dubaiDate();
  const s = statementOf(account.lines, account.payments, from, to, today, opts);
  const c = account.customer;
  const pages = opts.invoices ? await invoicePages(account, s, settings, c) : [];
  return drawOff({ statement: s, customer: c, settings, from, to, today, pages });
}
