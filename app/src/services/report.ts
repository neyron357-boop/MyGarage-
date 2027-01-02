import { db, recordsOf } from '../db/db';
import { ownerSetupOf, profitAside, type MoneyTagLike } from '../domain/finance';
import { costCategories } from '../domain/profit';
import { profitBook, reportOf, unpaidCars, type ProfitBook, type Report, type ReportInput } from '../domain/reports';
import type { Expense, ExpenseCategory, Order } from '../domain/types';
import { getSettings } from './settings';
import { keptRead, wholeTable } from './tableCache';

/*
 * The net profit of any days (domain/reports.ts) from what the app has: read once, counted for as many periods as are asked — the
 * Money Tracker's card, its bars and the lists under its figures (v1.115, the owner's note №134; v1.118 — №138).
 */

/** The tables it is read from — for a screen that reads it calmly (ui/calmQuery.ts). */
export const REPORT_TABLES = ['orders', 'invoices', 'items', 'expenses', 'payments', 'cashClosings', 'expenseCategories', 'incomes', 'stockMoves', 'incomeCategories', 'moneyTags', 'settings', 'cashMovements'];

export type ReportRecords = Omit<ReportInput, 'from' | 'to'> & { expenses: Expense[]; cats: ExpenseCategory[] };

export async function loadReportRecords(): Promise<ReportRecords> {
  const [orders, invoices, items, allExpenses, payments, closings, cats, incomes, moves, incomeCats, tags, settings, movements] = await Promise.all([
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
    wholeTable(db.cashMovements),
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
    ...costCategories(cats),
    stockExpenseIds: moves.flatMap((m) => (m.expenseId ? [m.expenseId] : [])),
    refunds: movements.filter((m) => m.reason === 'supplier_refund').map((m) => ({ orderId: m.orderId, at: m.at, amountFils: m.direction === 'in' ? m.amountFils : -m.amountFils })),
  };
}

/** A car of the lists' rows: its name, its photo of that visit. */
export interface ReportCar {
  title: string;
  vehicleId: string;
  visit: Pick<Order, 'id' | 'vehicleId' | 'arrivedAt' | 'createdAt'>;
}

export async function loadReportCars(orderIds: string[]): Promise<Map<string, ReportCar>> {
  const orders = (await recordsOf(db.orders, orderIds)).filter((o) => !!o);
  const vehicles = new Map((await recordsOf(db.vehicles, [...new Set(orders.map((o) => o.vehicleId))])).flatMap((v) => (v ? [[v.id, v] as const] : [])));
  return new Map(
    orders.map((o) => {
      const v = vehicles.get(o.vehicleId);
      return [o.id, { title: [v?.make, v?.model].filter(Boolean).join(' '), vehicleId: o.vehicleId, visit: { id: o.id, vehicleId: o.vehicleId, arrivedAt: o.arrivedAt, createdAt: o.createdAt } }];
    }),
  );
}

// What the records say is worked out once, however many periods are asked of them.
const books = new WeakMap<ReportRecords, ProfitBook>();
function bookOf(records: ReportRecords): ProfitBook {
  let b = books.get(records);
  if (!b) books.set(records, (b = profitBook(records)));
  return b;
}

/** The book of now, read once until the money changes (v1.172 — the marketers' screens, one after another). */
export const bookFor = (): Promise<ProfitBook> => keptRead('profit book', REPORT_TABLES, async () => bookOf(await loadReportRecords()));

export const reportFor = (records: ReportRecords, from: string, to: string): Report => reportOf(bookOf(records), from, to);

/** The cars whose customers have not paid what they cost yet — for «Ещё вернётся» (domain/monthMoney.ts `toReturn`). */
export const unpaidOf = (records: ReportRecords) => unpaidCars(bookOf(records));
