import { db } from '../db/db';
import { invoiceDocs, type InvoiceDoc } from '../domain/invoiceSearch';

/*
 * The invoices searched by their lines (v1.77 — domain/invoiceSearch.ts): read once for a screen that searches (and again when
 * the papers, the expenses or the suppliers change — `useCalmQuery`), each letter typed only filters what was read.
 */

/** The tables whose change reads the invoices again. */
export const INVOICE_TABLES = ['papers', 'expenses', 'suppliers', 'vehicles'];

/** Every invoice with its photo and its lines, the newest first. */
export async function loadInvoiceIndex(): Promise<InvoiceDoc[]> {
  const [papers, expenses] = await Promise.all([
    db.papers.filter((p) => (p.state === 'done' || p.state === 'look') && !!p.lines?.length).toArray(),
    db.expenses.filter((e) => !!e.receiptMediaId && !e.voidedAt).toArray(),
  ]);
  const supplierIds = [...new Set([...papers.map((p) => p.supplierId), ...expenses.map((e) => e.supplierId)].filter((x): x is string => !!x))];
  const vehicleIds = [...new Set(expenses.map((e) => e.vehicleId).filter((x): x is string => !!x))];
  const [sups, cars] = await Promise.all([supplierIds.length ? db.suppliers.bulkGet(supplierIds) : [], vehicleIds.length ? db.vehicles.bulkGet(vehicleIds) : []]);
  return invoiceDocs({
    papers,
    expenses,
    suppliers: new Map(sups.filter((s) => !!s).map((s) => [s!.id, s!.name])),
    cars: new Map(cars.filter((v) => !!v).map((v) => [v!.id, [v!.make, v!.model].filter(Boolean).join(' ')])),
  });
}
