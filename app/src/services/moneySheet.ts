import { db } from '../db/db';
import { quietNews } from '../db/syncHooks';
import { dubaiDate } from '../domain/dates';
import { noteBesides, type LedgerEntry, type Purse } from '../domain/ledger';
import type { MoneyBookRow, MoneyWay } from '../domain/moneyBook';
import { owedInNotes, readMoneyWorkbook, type MoneyPayment, type MoneyRow, type MoneySheet } from '../domain/moneySheet';
import { incomeCategoryNamed } from '../domain/incomeCategories';
import { sameLender, type OwedPick } from '../domain/lenders';
import { sellerKey } from '../domain/suppliers';
import { formatPlate } from '../domain/plates';
import type { Customer, ExpenseCategory, IncomeCategory, Order, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { addIncome, loadLedger, setOpeningBalances } from './ledger';
import { addExpense, categoryMonthSpent } from './money';

/*
 * The money book in and out of the garage's money sheet ("Money Tracker"). Out (domain/moneyBook.ts): every entry of
 * the book, oldest first, with the opening cash — the Transactions sheet with all of them, a sheet per way (cash, card,
 * transfer, owner, credit), By month. In (domain/moneySheet.ts — the garage's own sheet, or one exported from here): the
 * sheet's rows become incomes and expenses — rows the book already has (same day, in/out, purse and amount) are left
 * out, so a sheet exported from here or imported twice adds nothing.
 */

/** The way of a book entry: its purse, a card purse by its method — the card, a bank transfer or a cheque (v1.71). */
const wayOf = (e: LedgerEntry): MoneyWay => (e.purse === 'credit' ? 'credit' : e.purse === 'outside' ? 'owner' : e.purse === 'cash' ? 'cash' : e.method === 'transfer' ? 'transfer' : e.method === 'cheque' ? 'cheque' : 'card');

/** The sheet's category of a book entry. */
function sheetCategory(e: LedgerEntry, cats: Map<string, ExpenseCategory>, incomeCats: Map<string, IncomeCategory>): string {
  switch (e.source) {
    case 'payment':
      return e.category === 'refund' ? 'Refund' : e.category === 'prepayment' ? 'Customer Deposit' : 'Repair Labor';
    case 'income': {
      // A debt paid is money for repairs, as a job's payment is.
      if (e.category === 'sales') return 'Sales';
      if (e.category === 'service' || e.category === 'debt') return 'Repair Labor';
      // The garage's own (v0.26: «Emil») goes out by its name — and comes back in as it.
      const c = e.category === 'other' ? undefined : incomeCats.get(e.category);
      return c ? c.nameEn || c.nameRu : 'Other';
    }
    case 'expense':
    case 'credit': {
      // A payment of a credit is the expense it pays off, on the day the money went.
      const code = cats.get(e.credit?.categoryId ?? e.category)?.code;
      return code === 'parts' ? 'Parts Purchases' : code === 'consumables' ? 'Workshop Supplies' : code === 'tools' ? 'Tools & Equipment' : code === 'rent' ? 'Workshop Rent' : code === 'utilities' ? 'Workshop Utilities' : code === 'salaries' ? 'Staff Wages' : 'Other';
    }
    case 'movement':
      return e.category === 'parts_purchase' ? 'Parts Purchases' : e.category === 'supplier_refund' ? 'Refund' : e.category === 'salary' ? 'Staff Wages' : e.category === 'collection' ? 'Transfer' : 'Other';
    default:
      return 'Other';
  }
}

const WAGE = { advance: 'Advance', salary: 'Salary', bonus: 'Bonus', deduction: 'Deduction' } as const;

export type SheetRow = MoneyRow & Pick<MoneyBookRow, 'way' | 'leftFils'>;

export interface SheetLookups {
  /** Expense categories by id; income categories by code. */
  catBy: Map<string, ExpenseCategory>;
  incomeBy: Map<string, IncomeCategory>;
  orderBy: Map<string, Pick<Order, 'number'>>;
  carBy: Map<string, Pick<Vehicle, 'make' | 'model' | 'plate'>>;
  customerBy: Map<string, Pick<Customer, 'type' | 'name' | 'companyName'>>;
}

/** The whole money book as rows of the sheet, each with its way (and, taken on credit, what is still owed on it). */
async function bookRows(): Promise<{ cashStartFils: number; cardStartFils: number; rows: SheetRow[] }> {
  const [book, cats, incomeCats, orders, vehicles, customers] = await Promise.all([
    loadLedger(),
    db.expenseCategories.toArray(),
    db.incomeCategories.toArray(),
    db.orders.toArray(),
    db.vehicles.toArray(),
    db.customers.toArray(),
  ]);
  const lookups: SheetLookups = {
    catBy: new Map(cats.map((c) => [c.id, c])),
    incomeBy: new Map(incomeCats.map((c) => [c.code, c])),
    orderBy: new Map(orders.map((o) => [o.id, o])),
    carBy: new Map(vehicles.map((v) => [v.id, v])),
    customerBy: new Map(customers.map((c) => [c.id, c])),
  };
  return { cashStartFils: book.cashStartFils, cardStartFils: book.cardStartFils, rows: book.entries.map((e) => sheetRowOf(e, lookups)) };
}

/**
 * One line of the book as the money sheet writes it (v1.96: the Money Tracker's «All Transactions» writes the same, so its
 * totals stay the old sheet's): the date, Income or Expense, the amount, the way, the sheet's category, the notes.
 */
export function sheetRowOf(e: LedgerEntry, { catBy, incomeBy, orderBy, carBy, customerBy }: SheetLookups): SheetRow {
  const o = e.orderId ? orderBy.get(e.orderId) : undefined;
  const v = e.vehicleId ? carBy.get(e.vehicleId) : undefined;
  // The sheet's notes say what the money was for: the job and its car, then the note typed.
  const car = v ? [v.make, v.model, formatPlate(v.plate, 'en')].filter(Boolean).join(' ') : '';
  const debt = e.source === 'income' && e.category === 'debt';
  const c = debt && e.customerId ? customerBy.get(e.customerId) : undefined;
  // A debt paid names its customer (it has no job of its own: it may pay several).
  const about = debt ? ['Debt payment', c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) : ''].filter(Boolean).join(' ') : [o ? `#${o.number}` : '', car].filter(Boolean).join(' ');
  const paidTo = e.source === 'credit' ? [e.voucher ? 'Voucher' : 'Credit paid', e.owedTo ? `to ${e.owedTo}` : ''].filter(Boolean).join(' ') : '';
  // The seller owed is named once (its name before the note goes — `noteBesides`).
  const credit = e.purse === 'credit';
  const shop = credit ? e.shop : undefined;
  const what = e.source === 'closing' ? 'Day closing difference' : e.source === 'credit' ? [paidTo, noteBesides(e)].filter(Boolean).join(': ') : noteBesides(shop ? { note: e.note, owedTo: shop } : e) ?? '';
  // Money given to an employee (v1.25): which and for which month — «Advance Dec 2026 — Rashid Khan».
  const wage = e.salary ? `${WAGE[e.salary.kind]} ${new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${e.salary.month}-15T00:00:00Z`))}` : '';
  const row: MoneyRow & Pick<MoneyBookRow, 'way' | 'leftFils'> = {
    date: e.date,
    type: e.kind === 'in' ? 'Income' : 'Expense',
    amountFils: e.amountFils,
    payment: credit ? 'Credit' : e.purse === 'cash' ? 'Cash' : e.purse === 'outside' ? 'Owner' : 'Card',
    category: sheetCategory(e, catBy, incomeBy),
    // v1.111 (№127): bought at one shop, owed to another — both said, each by its word (read back so: `owedInNotes`).
    notes: [credit && e.owedTo ? `Owed to ${e.owedTo}` : '', shop ? `Bought from ${shop}` : '', about, wage, what].filter(Boolean).join(' — '),
    way: wayOf(e),
    leftFils: credit ? e.leftFils : undefined,
  };
  return row;
}

/** The whole money book as the money sheet. */
export async function moneySheetOfBook(): Promise<MoneySheet> {
  const book = await bookRows();
  return { ...book, rows: book.rows.map(({ date, type, amountFils, payment, category, notes }) => ({ date, type, amountFils, payment, category, notes })) };
}

/**
 * The money sheet file of the whole book (.xlsx). v1.96 — the Money Tracker workbook of the whole book (the owner: «полностью
 * переработать финансовую отчётность»): Overview, Owner Advances, Daily Cash Flow, Expense Details, Owner Direct Transactions,
 * Card and Bank, Credit and Debt, Reconciliation, All Transactions — the last keeps the old sheet's columns, so the import reads
 * it back and adds nothing twice (v0.68's sheets by way became «Card and Bank», «Owner Direct Transactions», «Credit and Debt»).
 */
export async function exportMoneySheet(to?: string): Promise<File> {
  // Loaded here: the report's modules read this one (one line of the book as the sheet writes it).
  const [{ loadFinance }, { reportFiles }] = await Promise.all([import('./finance'), import('./financePdf')]);
  const data = await loadFinance();
  // `to` — the day the book ends (v1.97: the day report carries the whole book up to its day, the manager's note #82: «вместе с
  // PDF нужно отправить ещё Excel таблицу, которая в экспорте, с полными данными, ежедневно»).
  const today = to && to < dubaiDate() ? to : dubaiDate();
  const first = data.ops.reduce((m, o) => (o.date < m ? o.date : m), today);
  const files = await reportFiles({ from: first, to: today }, 'en', data);
  const bytes = new Uint8Array(await files.excel().arrayBuffer());
  return new File([bytes.slice()], `Money Tracker — ${today}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ---------------- Import ---------------- */

const purseOfSheet = (p: MoneyPayment): Purse => (p === 'Card' ? 'card' : p === 'Owner' ? 'outside' : p === 'Credit' ? 'credit' : 'cash');

/** The income category of a sheet's one: the sheet's own words, else one of the garage's by its name (v0.26), else none. */
const incomeCategory = (c: string, list: IncomeCategory[]): string | undefined =>
  /^(sales|parts sales)$/i.test(c)
    ? 'sales'
    : /^(repair labor|diagnostics|customer deposit|outsourced work)$/i.test(c)
      ? 'service'
      : /^other$/i.test(c)
        ? 'other'
        : incomeCategoryNamed(list, c)?.code;
const expenseCode = (c: string): string =>
  /^parts purchases$/i.test(c)
    ? 'parts'
    : /^workshop supplies$/i.test(c)
      ? 'consumables'
      : /^tools & equipment$/i.test(c)
        ? 'tools'
        : /^(staff wages|salary)$/i.test(c)
          ? 'salaries'
          : /^(workshop rent|housing)$/i.test(c)
            ? 'rent'
            : /^(workshop utilities|phone & internet)$/i.test(c)
              ? 'utilities'
              : 'other';

export interface MoneyImportPlan {
  sheet: MoneySheet;
  /** Rows to add (not in the book yet). */
  rows: MoneyRow[];
  /** Their Payment cells as written (v1.96: Transfer and Cheque stay themselves, not «Card»), by the rows' order. */
  ways: string[];
  incomes: number;
  expenses: number;
  /** Rows the book already has. */
  existing: number;
  /** Rows without a date, type or amount. */
  skipped: number;
  /** The sheet's opening balances will be taken (the book has none yet). */
  opening: boolean;
}

/** What importing this workbook would do (nothing is written). */
export async function planMoneyImport(bytes: Uint8Array): Promise<MoneyImportPlan> {
  let read;
  try {
    read = await readMoneyWorkbook(bytes);
  } catch {
    throw new AppError('moneySheet.badFile');
  }
  const book = await loadLedger();
  // The book's entries by day, in/out, purse and amount: each matches one row of the sheet at most.
  const key = (date: string, out: boolean, purse: Purse, fils: number) => `${date}|${out ? 'o' : 'i'}|${purse}|${fils}`;
  const have = new Map<string, number>();
  for (const e of book.entries) {
    // A closing's difference would take the row that explains it (an expense never typed) — v0.23.1.
    if (e.source === 'closing') continue;
    const k = key(e.date, e.kind === 'out', e.purse, e.amountFils);
    have.set(k, (have.get(k) ?? 0) + 1);
  }
  const rows: MoneyRow[] = [];
  const ways: string[] = [];
  let existing = 0;
  for (const [i, r] of read.rows.entries()) {
    // A day closing's difference as the app writes it out: not an operation — the book keeps its closings.
    if (r.notes?.includes('Day closing difference')) {
      existing++;
      continue;
    }
    const k = key(r.date, r.type === 'Expense', purseOfSheet(r.payment), r.amountFils);
    const n = have.get(k) ?? 0;
    if (n > 0) {
      have.set(k, n - 1);
      existing++;
    } else {
      rows.push(r);
      ways.push(read.ways?.[i] ?? '');
    }
  }
  const opening = !book.cashStartLocked && !book.cashStartFils && !book.cardStartFils && (read.cashStartFils > 0 || read.cardStartFils > 0);
  return {
    sheet: read,
    rows,
    ways,
    incomes: rows.filter((r) => r.type === 'Income').length,
    expenses: rows.filter((r) => r.type === 'Expense').length,
    existing,
    skipped: read.skipped,
    opening,
  };
}

/**
 * Whom a «Credit» row of the sheet is owed to, by the name in its notes: a person of the list by that name, else the
 * supplier of the base by that name (its company words aside), else a new person.
 */
async function owedNamed(name: string): Promise<OwedPick> {
  const lender = sameLender(await db.lenders.toArray(), { name, phone: '' });
  if (lender) return { kind: 'lender', id: lender.id, name: lender.name };
  const k = sellerKey(name);
  const supplier = k.length >= 3 ? (await db.suppliers.toArray()).find((s) => !s.archivedAt && sellerKey(s.name) === k) : undefined;
  return supplier ? { kind: 'supplier', id: supplier.id, name: supplier.name } : { kind: 'new', name };
}

/** The shop of a «Credit» row when another one is owed for it (v1.111, №127): the supplier of the base by that name, else the name itself. */
async function shopNamed(name: string): Promise<{ supplierId?: string; vendor: string }> {
  const k = sellerKey(name);
  const s = k.length >= 3 ? (await db.suppliers.toArray()).filter((x) => sellerKey(x.name) === k).sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt))[0] : undefined;
  return { ...(s ? { supplierId: s.id } : {}), vendor: name };
}

/** Bank money of a sheet row by its Payment words: transfer, cheque (money in only), else card. */
const bankWayOf = (written: string, type: MoneyRow['type']): 'card' | 'transfer' | 'cheque' =>
  /^(transfer|bank transfer|перевод)/i.test(written) ? 'transfer' : type === 'Income' && /^(cheque|check|чек)/i.test(written) ? 'cheque' : 'card';

/** Add the plan's rows to the book (and its opening balances when the book has none). Returns how many. */
export function importMoneyPlan(plan: MoneyImportPlan): Promise<number> {
  // (v1.122: the sheet's rows are the book's past — the owner is not told of each)
  return quietNews(() => putMoneyPlan(plan));
}

async function putMoneyPlan(plan: MoneyImportPlan): Promise<number> {
  const [cats, incomeCats] = await Promise.all([db.expenseCategories.toArray(), db.incomeCategories.toArray()]);
  const byCode = new Map(cats.map((c) => [c.code, c]));
  const other = byCode.get('other') ?? cats[0];
  if (plan.opening) await setOpeningBalances(plan.sheet.cashStartFils, plan.sheet.cardStartFils);
  let n = 0;
  for (const [i, r] of plan.rows.entries()) {
    // Money in comes by a way it can be counted: «Credit» is only a way to spend. Bank money by the word written (v1.96):
    // a transfer stays a transfer; a cheque — money from a company (v1.71) — only in.
    const bank = bankWayOf(plan.ways?.[i] ?? '', r.type);
    const method = r.payment === 'Card' ? bank : r.payment === 'Owner' ? 'outside' : r.payment === 'Credit' && r.type === 'Expense' ? 'credit' : 'cash';
    if (r.type === 'Income') {
      const category = incomeCategory(r.category, incomeCats);
      // A category the app has no place for stays in the note.
      const note = !category && r.category ? [r.category, r.notes].filter(Boolean).join(': ') : r.notes;
      await addIncome({ date: r.date, category: category ?? 'other', amountFils: r.amountFils, method: method === 'credit' ? 'cash' : method, note });
    } else {
      const cat = byCode.get(expenseCode(r.category)) ?? other;
      // On credit (v0.61): whom it is owed to, as the app writes it («Owed to Ahmed — …») — that person (the same one
      // the app knows by that name, else a new one); the rest is the note.
      const owed: ReturnType<typeof owedInNotes> = method === 'credit' ? owedInNotes(r.notes) : { rest: r.notes };
      const to = owed.name ? await owedNamed(owed.name) : undefined;
      // Its shop, when the row says it was another; not said — a supplier owed is the seller himself.
      const seller = owed.shop ? await shopNamed(owed.shop) : to?.kind === 'supplier' ? { supplierId: to.id, vendor: to.name } : undefined;
      const note = cat === other && r.category && !/^other$/i.test(r.category) ? [r.category, owed.rest].filter(Boolean).join(': ') : owed.rest;
      // History from the sheet: a month already over the category's limit is not asked about again.
      const over = cat.monthlyLimitFils > 0 && (await categoryMonthSpent(cat.id, r.date.slice(0, 7))) + r.amountFils > cat.monthlyLimitFils;
      await addExpense({ date: r.date, categoryId: cat.id, amountFils: r.amountFils, vatFils: 0, method, note, overLimitComment: over ? 'Money Tracker' : undefined, vendor: seller?.vendor, supplierId: seller?.supplierId, owedTo: to });
    }
    n++;
  }
  return n;
}
