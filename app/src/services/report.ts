import { db } from '../db/db';
import { ownerSetupOf, profitAside, type MoneyTagLike } from '../domain/finance';
import { computeReport, type Report, type ReportInput } from '../domain/reports';
import type { Expense, ExpenseCategory } from '../domain/types';
import { getSettings } from './settings';
import { wholeTable } from './tableCache';

/*
 * The owner's report of any days (domain/reports.ts) from what the app has: read once, counted for as many periods as are asked. The
 * «Отчёт» page and the net profit of the Money Tracker (v1.115, the owner's note №134) are this one reading — one figure on both.
 */

/** The tables it is read from — for a screen that reads it calmly (ui/calmQuery.ts). */
export const REPORT_TABLES = ['orders', 'invoices', 'items', 'expenses', 'payments', 'cashClosings', 'expenseCategories', 'incomes', 'stockMoves', 'incomeCategories', 'moneyTags', 'settings'];

export type ReportRecords = Omit<ReportInput, 'from' | 'to'> & { expenses: Expense[]; cats: ExpenseCategory[] };

export async function loadReportRecords(): Promise<ReportRecords> {
  const [orders, invoices, items, allExpenses, payments, closings, cats, incomes, moves, incomeCats, tags, settings] = await Promise.all([
    wholeTable(db.orders),
    wholeTable(db.invoices),
    wholeTable(db.items),
    wholeTable(db.expenses),
    wholeTable(db.payments),
    wholeTable(db.cashClosings),
    wholeTable(db.expenseCategories),
    wholeTable(db.incomes),
    wholeTable(db.stockMoves),
    wholeTable(db.incomeCategories),
    wholeTable(db.moneyTags),
    getSettings(),
  ]);
  const expenses = allExpenses.filter((e) => !e.voidedAt);
  const owner = ownerSetupOf(settings, incomeCats);
  const aside = profitAside(
    { incomes, expenses },
    {
      owner: { names: owner.name ? [owner.name] : [], categories: owner.categories, confirmed: owner.confirmed },
      expenseCodes: new Map(cats.map((c) => [c.id, c.code])),
      tags: new Map(tags.map((x) => [x.id, x as MoneyTagLike])),
    },
  );
  return {
    orders,
    invoices,
    items,
    expenses,
    payments,
    closings,
    incomes,
    cats,
    aside,
    partsCategoryId: cats.find((c) => c.code === 'parts')?.id,
    stockExpenseIds: moves.flatMap((m) => (m.expenseId ? [m.expenseId] : [])),
  };
}

export const reportFor = (records: ReportRecords, from: string, to: string): Report => computeReport({ ...records, from, to });
