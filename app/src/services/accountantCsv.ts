import { db, recordsOf } from '../db/db';
import { dubaiDate, formatDate } from '../domain/dates';
import { owedIndex, owedSupplierIds, owedToOf } from '../domain/debts';
import { invoiceBuyer } from '../domain/invoice';
import { expenseNoteLine } from '../domain/paperLines';
import type { Lang } from '../domain/types';
import { toCsv } from './backup';
import { wholeTable } from './tableCache';
import { expenseCatName } from '../domain/expenseCats';

/*
 * The accountant's files of a period (v0.22; v1.118, №138 — from the Money Tracker's «Отчёт», the page «Отчёты» they were on is gone): the
 * invoices, the expenses, the payments, a CSV each. The only files with VAT in a column of its own and the buyer's TRN — a tax return is
 * made from them; the garage's own figures are all with VAT. Headers in English, a category as the language says.
 */

type Row = (string | number | undefined)[];
export interface AccountantSheet {
  filename: string;
  rows: Row[];
}

const aed = (fils: number) => (fils / 100).toFixed(2);

export async function accountantSheets(from: string, to: string, lang: Lang): Promise<AccountantSheet[]> {
  const [invoices, allExpenses, payments, orders, cats] = await Promise.all([wholeTable(db.invoices), wholeTable(db.expenses), wholeTable(db.payments), wholeTable(db.orders), wholeTable(db.expenseCategories)]);
  const within = (day: string) => day >= from && day <= to;
  const jobs = new Map(orders.map((o) => [o.id, o]));

  const inv = invoices.filter((i) => within(dubaiDate(i.issuedAt))).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
  // The buyer as the invoice's PDF prints it (left blank on it — the job's customer now).
  const customers = new Map((await recordsOf(db.customers, [...new Set(inv.flatMap((i) => jobs.get(i.orderId)?.customerId ?? []))])).flatMap((c) => (c ? [[c.id, c] as const] : [])));
  const buyer = (i: (typeof inv)[number]) => invoiceBuyer(i.buyer, customers.get(jobs.get(i.orderId)?.customerId ?? ''));

  const ex = allExpenses.filter((e) => !e.voidedAt && within(e.date)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  // On credit (v0.61): whom it is owed to — the person who paid for it, else the seller.
  const credit = ex.filter((e) => e.method === 'credit');
  const [lenders, sellers] = await Promise.all([credit.length ? db.lenders.toArray() : [], recordsOf(db.suppliers, owedSupplierIds(credit))]);
  const owed = owedIndex(sellers.filter((s) => !!s), lenders);
  const names = new Map(cats.map((c) => [c.id, expenseCatName(c, lang)]));

  const pays = payments.filter((p) => within(dubaiDate(p.receivedAt))).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  return [
    {
      filename: `invoices-${from}-${to}.csv`,
      rows: [
        ['number', 'type', 'date', 'buyer', 'buyer_trn', 'net_aed', 'vat_aed', 'total_aed', 'status'],
        // v1.136 (the audit 30/12, №18): a credit note takes off — with a minus: the invoice it cancels stands above with its plus, and the
        // columns add up to what was really sold.
        ...inv.map((i) => {
          const sum = (fils: number) => aed(i.type === 'credit_note' && fils ? -fils : fils);
          return [i.number, i.type, formatDate(i.issuedAt), buyer(i).name, i.buyer.trn, sum(i.subtotalFils), sum(i.vatFils), sum(i.totalFils), i.status];
        }),
      ],
    },
    {
      filename: `expenses-${from}-${to}.csv`,
      rows: [
        ['date', 'category', 'vendor', 'method', 'owed_to', 'gross_aed', 'vat_aed', 'note'],
        ...ex.map((e) => [formatDate(e.date), names.get(e.categoryId) ?? e.categoryId, e.vendor, e.method, e.method === 'credit' ? owedToOf(e, owed)?.name : '', aed(e.amountFils), aed(e.vatFils), expenseNoteLine(e)]),
      ],
    },
    {
      filename: `payments-${from}-${to}.csv`,
      rows: [
        ['receipt', 'date', 'order', 'kind', 'method', 'amount_aed', 'reference'],
        ...pays.map((p) => [p.receiptNumber, formatDate(p.receivedAt), jobs.get(p.orderId)?.number, p.kind, p.method, aed(p.amountFils), p.reference]),
      ],
    },
  ];
}

export async function accountantFiles(from: string, to: string, lang: Lang): Promise<File[]> {
  return (await accountantSheets(from, to, lang)).map((s) => new File([toCsv(s.rows)], s.filename, { type: 'text/csv' }));
}
