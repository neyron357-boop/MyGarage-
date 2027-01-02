import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { historyKeyOf } from '../domain/debts';
import { privateDebtors } from '../domain/debtorList';
import { activeInvoice, buyerName } from '../domain/invoice';
import { formatPhone } from '../domain/phone';
import type { StatementDetail } from '../domain/statementExcel';
import { zipStore, type ZipFile } from '../domain/zip';
import { statementOf, type StatementPick } from '../domain/account';
import { customerAccount, statementChoice } from './account';
import { loadDebtors } from './debts';
import { invoicePdf, type PdfFile } from './documents';
import { AppError } from './errors';
import { getSettings } from './settings';

/*
 * The papers of what a customer owes (v0.30 — «Деньги → Долги», the customer's card): one sheet for all of it (a
 * statement of account: every job owed, its work, what was paid, the one sum due — pdf/statement.tsx), and every
 * invoice of those jobs on its own, in one folder (a .zip) — the invoices as they were issued, each its own file.
 */

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

async function debtorName(customerId: string): Promise<string> {
  const c = await db.customers.get(customerId);
  if (!c) throw new AppError('err.notFound');
  return safe(buyerName(c) || c.phone || 'Customer');
}

/** What the statement's file is of (v1.36): the invoices picked, the charges beside them, the invoices' pages after it. */
export interface StatementOpts extends StatementPick {
  /** The invoices after the statement, each on its own page (v1.36: so, unless said otherwise). */
  invoices?: boolean;
}

/**
 * The statement of account of a period (v0.62.2, pdf/statement.tsx): the account in four figures, the months, every
 * invoice and every payment. No period — from the first day of the oldest month still owed (else this month) to today.
 * v1.36 (the owner: «на первой странице стейтмент, а на остальных инвойсы… независимо компания это или нет… не обязательно,
 * чтобы было в долг»): any customer, the invoices just issued too, and the invoices themselves after it — one file.
 */
export async function statementPdf(customerId: string, period?: { from: string; to: string }, opts: StatementOpts = {}): Promise<PdfFile> {
  const { from, to, filename } = await statementFile(customerId, period);
  const { renderStatement } = await import('../pdf/statement');
  const blob = await renderStatement(customerId, from, to, { invoices: true, ...opts });
  return { blob, filename };
}

/** Its days and its file's name, known before it is drawn (v1.170). */
export async function statementFile(customerId: string, period?: { from: string; to: string }): Promise<{ from: string; to: string; filename: string }> {
  const name = await debtorName(customerId);
  const today = dubaiDate();
  const { from, to } = period ?? (await statementChoice(customerId))?.period ?? { from: `${today.slice(0, 7)}-01`, to: today };
  return { from, to, filename: `Statement - ${name} - ${from === to ? from : `${from} - ${to}`}.pdf` };
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * The same statement as an Excel workbook (feedback #42, 05/12: «стейтмент не только в пдф… но и в формате excel таблицы»):
 * the invoices picked, the payments that paid them, the charges, the summary by month (domain/statementExcel.ts) — and, the
 * invoices attached (`invoices`, so by default, as the PDF), each invoice's lines on a sheet of their own.
 */
export async function statementExcel(customerId: string, period?: { from: string; to: string }, opts: StatementOpts = {}): Promise<File> {
  const name = await debtorName(customerId);
  const today = dubaiDate();
  const { from, to } = period ?? (await statementChoice(customerId))?.period ?? { from: `${today.slice(0, 7)}-01`, to: today };
  const [account, settings] = await Promise.all([customerAccount(customerId, { issued: true }), getSettings()]);
  if (!account) throw new AppError('err.notFound');
  const s = statementOf(account.lines, account.payments, from, to, today, opts);
  // The workbook's writer — only when a workbook is asked for.
  const { historyDetail, invoiceDetail, statementDays, statementWorkbook } = await import('../domain/statementExcel');
  let details: Map<string, StatementDetail[]> | undefined;
  if (opts.invoices !== false) {
    const ids = s.lines.map((l) => l.invoiceId).filter((id): id is string => !!id);
    const old = s.lines.map((l) => historyKeyOf(l.key)).filter((id): id is string => !!id);
    const [invoices, history] = await Promise.all([db.invoices.bulkGet(ids), db.historyInvoices.bulkGet(old)]);
    const byId = new Map(invoices.filter((i) => !!i).map((i) => [i!.id, i!]));
    const oldById = new Map(history.filter((h) => !!h).map((h) => [h!.id, h!]));
    details = new Map();
    for (const l of s.lines) {
      const inv = l.invoiceId ? byId.get(l.invoiceId) : undefined;
      const h = oldById.get(historyKeyOf(l.key) ?? '');
      if (inv) details.set(l.key, invoiceDetail(inv.lines));
      else if (h) details.set(l.key, historyDetail(h.lines));
    }
  }
  const c = account.customer;
  const bytes = statementWorkbook(
    s,
    {
      garage: { name: settings.name, address: settings.address, phone: settings.phone, trn: settings.trn, bank: settings.bankDetails },
      customer: { name: buyerName(c), ...(c.phone ? { phone: formatPhone(c.phone) } : {}), ...(c.trn ? { trn: c.trn } : {}) },
      today,
    },
    details,
  );
  // Named by the days it is of, as its «Invoices of» says («all of it» — from its first invoice to today).
  const { first, last } = statementDays(s, today);
  return new File([bytes as BlobPart], `Statement - ${name} - ${first === last ? first : `${first} - ${last}`}.xlsx`, { type: XLSX });
}

/** Every invoice of the jobs the customer owes for, each its own PDF, in one folder of a .zip. */
export async function debtInvoicesZip(customerId: string): Promise<File> {
  const name = await debtorName(customerId);
  const debtor = (await loadDebtors()).find((d) => d.customer.id === customerId);
  if (!debtor) throw new AppError('err.notFound');
  const folder = `Invoices - ${name}`;
  const files: ZipFile[] = [];
  const taken = new Set<string>();
  for (const car of debtor.cars)
    for (const j of car.jobs) {
      const inv = activeInvoice(await db.invoices.where('orderId').equals(j.order.id).toArray());
      if (!inv) continue;
      const pdf = await invoicePdf(inv.id);
      let file = pdf.filename;
      for (let k = 2; taken.has(file); k++) file = pdf.filename.replace(/\.pdf$/, ` (${k}).pdf`);
      taken.add(file);
      files.push({ name: `${folder}/${file}`, data: new Uint8Array(await pdf.blob.arrayBuffer()) });
    }
  if (!files.length) throw new AppError('debt.noInvoices');
  const bytes = zipStore(files);
  return new File([bytes.slice()], `${folder} - ${dubaiDate()}.zip`, { type: 'application/zip' });
}

/**
 * «Нам должны» as one short PDF (v1.88, the owner's note #76): the private customers who owe — who, which car, how much — the
 * companies left out (their statements carry the invoices). The figures are «Долги»' own (`loadDebtors`).
 */
export async function debtorsPdf(): Promise<PdfFile> {
  const [debtors, settings] = await Promise.all([loadDebtors(), getSettings()]);
  const sheet = privateDebtors(debtors);
  if (!sheet.lines.length) throw new AppError('debt.listNone');
  const { renderDebtors } = await import('../pdf/debtors');
  return { blob: await renderDebtors(sheet, settings), filename: `Debtors - ${dubaiDate()}.pdf` };
}
