import { dubaiDate, dubaiTime } from '../domain/dates';
import { accountDue, billingOf, creditLeft, debtDueOf, debtorLateDays, groupCredits, groupDebts, historyDues, jobsOwing, orderDue, owedIndex, payDayOf, shopBeside, withPeople, type Debtor, type OwedTo } from '../domain/debts';
import { customerTitle, financeOps, opKey, ownerSetupOf, ownerTookOf, recordedAtOf, type FinOp } from '../domain/finance';
import { activeInvoice } from '../domain/invoice';
import { buildLedger, noteBesides, openingCash } from '../domain/ledger';
import { paperOf } from '../domain/paperLines';
import { formatPlate, hasPlate } from '../domain/plates';
import type {
  CashClosing,
  CashMovement,
  CreditPayment,
  Customer,
  Debt,
  Employee,
  Expense,
  ExpenseCategory,
  HistoryInvoice,
  Income,
  IncomeCategory,
  Invoice,
  Lender,
  Media,
  MoneyTag,
  Order,
  OrderItem,
  Payment,
  SalaryPayment,
  Settings,
  Supplier,
  Vehicle,
} from '../domain/types';
import type { Feed, FeedCreditor, FeedDebtor, FeedJob, FeedOp, Kind, Way } from './types';
import { calm, calmName } from './words';

/*
 * The owner's feed made from the garage's records (v1.109) — by the same domain code the manager's «Учёт», «Долги» and the daily
 * report are made with, so a figure he sees is never another figure. Pure: the garage's server runs it (server/src/gen/owner.mjs, a
 * bundle of this file — scripts/owner-server.cjs), the tests run it here.
 *
 * What never goes in: phones, VIN, TRN, settings, what the manager still has to check (an unconfirmed type, a missing receipt) —
 * v1.97: «слова, блоки, которые могут вызвать вопросы».
 */

/** The records the feed is made of, by their tables (the server's store; not deleted). */
export interface OwnerRecords {
  settings: Settings | undefined;
  payments: Payment[];
  incomes: Income[];
  expenses: Expense[];
  cashMovements: CashMovement[];
  cashClosings: CashClosing[];
  creditPayments: CreditPayment[];
  salaryPayments: SalaryPayment[];
  orders: Order[];
  invoices: Invoice[];
  items: OrderItem[];
  debts: Debt[];
  historyInvoices: HistoryInvoice[];
  customers: Customer[];
  vehicles: Vehicle[];
  employees: Employee[];
  suppliers: Pick<Supplier, 'id' | 'name' | 'phone' | 'archivedAt'>[];
  lenders: Lender[];
  expenseCategories: ExpenseCategory[];
  incomeCategories: IncomeCategory[];
  moneyTags: MoneyTag[];
  /** Only the photos of papers and the signatures. */
  media: Pick<Media, 'id' | 'ownerId' | 'slot' | 'kind' | 'createdAt'>[];
}

/** The tables above — what the server reads, and whose changes make the feed anew. */
export const OWNER_TABLES = [
  'settings',
  'payments',
  'incomes',
  'expenses',
  'cashMovements',
  'cashClosings',
  'creditPayments',
  'salaryPayments',
  'orders',
  'invoices',
  'items',
  'debts',
  'historyInvoices',
  'customers',
  'vehicles',
  'employees',
  'suppliers',
  'lenders',
  'expenseCategories',
  'incomeCategories',
  'moneyTags',
  'media',
] as const;

const PAPER_SLOTS = new Set(['receipt', 'proof', 'signature']);
/** A photo of a paper or a signature: the only media the owner's app may show. */
export const isPaperSlot = (slot: string) => PAPER_SLOTS.has(slot);

function groupBy<T>(list: readonly T[], key: (x: T) => string | undefined): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!k) continue;
    const had = by.get(k);
    if (had) had.push(x);
    else by.set(k, [x]);
  }
  return by;
}

/** A short word of a month's operations: another one — something in it changed (FNV-1a over its text, two seeds). */
export function hashOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const WAY: Record<string, Way> = { cash: 'cash', card: 'card', transfer: 'transfer', cheque: 'cheque', outside: 'you', credit: 'credit' };

function wayOf(o: FinOp): Way {
  if (o.source === 'owner_took') return 'you';
  return WAY[o.entry?.method ?? 'cash'] ?? 'cash';
}

/** Names in capitals — as names are written: his app is calm. */
const nameOf = (s?: string) => (s ? calmName(s) : undefined);

/** The owner's kind of an operation: what it is, whoever paid it (that is its way). */
function kindOf(o: FinOp): Kind {
  const e = o.entry;
  if (o.count) return 'count';
  switch (o.type) {
    case 'customer_payment':
    case 'customer_deposit':
      return 'customer';
    case 'customer_refund':
      return 'refund';
    case 'owner_cash_advance':
    case 'owner_bank_advance':
      return 'from_you';
    case 'cash_returned_to_owner':
      return 'to_you';
    case 'internal_transfer':
      return 'move';
    case 'cash_adjustment':
      return 'fix';
    case 'credit_purchase':
      return 'credit_buy';
    case 'credit_repayment':
      return 'debt_paid';
    // The owner took it himself: a customer's money past the cash box — or, by its category, another income.
    case 'owner_direct_collection':
      return e?.source === 'income' && !['debt', 'service', 'sales'].includes(e.category) ? 'other_in' : 'customer';
    // He paid it himself: a refund, a debt of the garage, a salary, an expense — the way says that he did.
    case 'owner_direct_payment':
      if (e?.category === 'refund') return 'refund';
      if (e?.source === 'credit' || o.categoryCode === 'debts') return 'debt_paid';
      return e?.salary ? 'salary' : 'expense';
    case 'operating_expense':
      return e?.salary ? 'salary' : 'expense';
    default:
      return 'other_in';
  }
}

/** `wasOf` — what an operation he was told of was before it was put right (the server's, from what it told). */
export function ownerFeed(r: OwnerRecords, now: string = new Date().toISOString(), wasOf?: (o: FeedOp) => FeedOp['was']): Feed {
  const today = dubaiDate(now);
  const settings = r.settings ?? ({} as Settings);
  const opening = openingCash(r.cashClosings, settings.cashStartFils);
  const owed = owedIndex(r.suppliers, r.lenders);
  const book = buildLedger({
    cashStartFils: opening.fils,
    cardStartFils: settings.cardStartFils ?? 0,
    payments: r.payments,
    incomes: r.incomes,
    expenses: r.expenses,
    movements: r.cashMovements,
    closings: r.cashClosings,
    creditPayments: r.creditPayments,
    orders: r.orders,
    owed,
    salaries: r.salaryPayments,
  });
  const recordedAt = recordedAtOf({ payments: r.payments, incomes: r.incomes, expenses: r.expenses, creditPayments: r.creditPayments, movements: r.cashMovements, closings: r.cashClosings });
  const owner = ownerSetupOf(settings, r.incomeCategories);
  const customers = new Map(r.customers.map((c) => [c.id, c]));
  const vehicles = new Map(r.vehicles.map((v) => [v.id, v]));
  const employees = new Map(r.employees.map((e) => [e.id, e]));
  const orders = new Map(r.orders.map((o) => [o.id, o]));
  const invoicesOf = groupBy(r.invoices, (i) => i.orderId);
  const itemsOf = groupBy(r.items, (i) => i.orderId);
  const paymentsOf = groupBy(r.payments, (p) => p.orderId);
  const media = groupBy(
    r.media.filter((m) => isPaperSlot(m.slot)),
    (m) => m.ownerId,
  );
  const ops = financeOps(
    book.entries,
    {
      owner: { names: owner.name ? [owner.name] : [], categories: owner.categories, confirmed: owner.confirmed },
      expenseCodes: new Map(r.expenseCategories.map((c) => [c.id, c.code])),
      tags: new Map(r.moneyTags.map((t) => [t.id, t])),
      recordedAt,
      receipts: new Set(),
      customerName: (id) => customerTitle(customers.get(id)),
      employeeName: (id) => employees.get(id)?.name,
    },
    ownerTookOf(r.orders),
  );
  const incomes = new Map(r.incomes.map((i) => [i.id, i]));
  const expenses = new Map(r.expenses.map((e) => [e.id, e]));
  const spread = groupBy(
    r.payments.filter((p) => p.incomeId),
    (p) => p.incomeId,
  );

  const carOf = (vehicleId?: string): Pick<FeedJob, 'car' | 'plate'> => {
    const v = vehicleId ? vehicles.get(vehicleId) : undefined;
    if (!v) return {};
    const car = [v.make, v.model].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    return { ...(car ? { car } : {}), ...(hasPlate(v.plate) ? { plate: formatPlate(v.plate, 'en') } : {}) };
  };
  const jobOf = (orderId?: string, vehicleId?: string): FeedJob | undefined => {
    const o = orderId ? orders.get(orderId) : undefined;
    if (o) {
      const who = nameOf(customerTitle(customers.get(o.customerId)));
      return { n: o.number, ...carOf(o.vehicleId), ...(who ? { who } : {}) };
    }
    // An expense on a car with no job: the car alone says what for.
    const car = carOf(vehicleId);
    return car.car || car.plate ? { n: 0, ...car } : undefined;
  };
  const dueOf = (o: Order) => orderDue(o, itemsOf.get(o.id) ?? [], invoicesOf.get(o.id) ?? [], paymentsOf.get(o.id) ?? []);

  const cats: Feed['head']['cats'] = {};
  const cat = (key: string, c?: Pick<ExpenseCategory, 'nameEn' | 'nameRu'>) => {
    if (!c) return undefined;
    cats[key] ??= { en: calm(c.nameEn || c.nameRu), ru: calm(c.nameRu || c.nameEn) };
    return key;
  };
  const expenseCat = new Map(r.expenseCategories.map((c) => [c.id, c]));
  const incomeCat = new Map(r.incomeCategories.map((c) => [c.code, c]));

  const byMonth: Record<string, FeedOp[]> = {};
  const months = new Map<string, { n: number; in: number; out: number }>();
  for (const o of ops) {
    const e = o.entry;
    const kind = kindOf(o);
    const out: FeedOp = {
      k: o.key,
      d: o.date,
      ...(o.time ? { t: o.time } : {}),
      at: recordedAt.get(o.key) ?? orders.get(o.orderId ?? '')?.waived?.at ?? `${o.at}+04:00`,
      dir: kind === 'count' || kind === 'credit_buy' ? 'none' : o.kind,
      kind,
      f: o.amountFils,
      way: wayOf(o),
    };
    const paper = e?.source === 'expense' ? { note: e.expenseNote, lines: e.lines } : e?.source === 'credit' ? { note: undefined, lines: undefined } : { note: e ? noteBesides(e) : undefined, lines: undefined };
    // Whose money: the employee, whom the garage owes, the seller, the customer.
    // v1.110 (№127): bought on credit — the shop, and the one who paid for it apart: «Bought from: <the payer>» was not so.
    const shop = kind === 'credit_buy' && e?.vendor ? nameOf(e.shop ?? o.counterparty) : undefined;
    const who = kind === 'from_you' || kind === 'to_you' || kind === 'count' ? undefined : kind === 'credit_buy' ? shop : nameOf(o.counterparty);
    if (who) out.who = who;
    if (kind === 'credit_buy' && o.counterparty && nameOf(o.counterparty) !== who) out.owe = nameOf(o.counterparty);
    if (e?.source === 'credit') {
      // A debt paid back: what had been bought on it.
      const bought = expenses.get(e.credit?.expenseId ?? '');
      const p = bought ? paperOf(bought) : undefined;
      const what = p?.lines.length ? p.lines.map((l) => (l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name)).join(', ') : p?.note;
      if (what) out.note = what;
    } else if (kind !== 'count' && paper.note && paper.note !== o.counterparty) out.note = paper.note;
    if (paper.lines?.length) out.lines = paper.lines.map((l) => (l.unitFils ? [l.name, l.qty, l.unitFils] : [l.name, l.qty]));
    if (kind === 'expense' || kind === 'salary' || kind === 'credit_buy' || kind === 'debt_paid') out.cat = cat(o.categoryId ?? '', expenseCat.get(o.categoryId ?? ''));
    else if (kind === 'other_in' && e?.source === 'income') out.cat = cat(`in:${e.category}`, incomeCat.get(e.category));
    if (out.cat === undefined) delete out.cat;
    const job = jobOf(o.orderId, o.vehicleId);
    if (job) out.job = job;
    const papers = [...(media.get(o.id) ?? [])].sort((a, b) => Number(b.slot === 'receipt') - Number(a.slot === 'receipt') || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const pics = papers.filter((m) => m.slot !== 'signature' && m.kind === 'photo').map((m) => m.id);
    if (pics.length) out.pics = pics;
    const sign = papers.find((m) => m.slot === 'signature') ?? (e?.salary ? media.get(e.salary.paymentId)?.find((m) => m.slot === 'signature') : undefined);
    if (sign) out.sign = sign.id;
    if (o.holder === 'cash_box' && e) out.after = e.cashAfter;
    if (kind === 'credit_buy') out.left = e?.leftFils ?? o.amountFils;
    if (e?.splitId) out.split = e.splitId;
    if (e?.salary) out.pay = { kind: e.salary.kind, month: e.salary.month };
    if (o.type === 'customer_deposit') out.pre = 1;
    if (e?.source === 'income' && e.category === 'debt') {
      const jobs = (spread.get(e.id) ?? []).flatMap((p) => {
        const j = orders.get(p.orderId);
        return j ? [{ n: j.number, ...(carOf(j.vehicleId).car ? { car: carOf(j.vehicleId).car } : {}), f: p.kind === 'refund' ? -p.amountFils : p.amountFils }] : [];
      });
      const old = (incomes.get(e.id)?.historyParts ?? []).reduce((s, h) => s + h.amountFils, 0);
      if (jobs.length || old) out.paid = { jobs: jobs.sort((a, b) => a.n - b.n), ...(old ? { old } : {}) };
    }
    if (e?.source === 'payment' && o.orderId) {
      const j = orders.get(o.orderId);
      const active = activeInvoice(invoicesOf.get(o.orderId) ?? []);
      if (j && active) out.inv = { total: active.totalFils, due: Math.max(0, dueOf(j)) };
    }
    if (o.count) out.count = { actual: o.count.actualFils, diff: o.count.diffFils, ...(o.count.why ? { why: o.count.why } : {}) };
    const was = wasOf?.(out);
    if (was) out.was = was;
    const m = o.date.slice(0, 7);
    (byMonth[m] ??= []).push(out);
    const sum = months.get(m) ?? { n: 0, in: 0, out: 0 };
    sum.n++;
    if (out.dir === 'in') sum.in += out.f;
    else if (out.dir === 'out') sum.out += out.f;
    months.set(m, sum);
  }

  /* ---------- The cash box: what is in it, when it was last counted ---------- */
  const flat = ops.filter((o) => o.holder === 'cash_box');
  const lastCount = flat.map((o, i) => ({ o, i })).filter((x) => x.o.count).pop();
  const count = lastCount
    ? {
        d: lastCount.o.date,
        ...(lastCount.o.time ? { t: lastCount.o.time } : {}),
        actual: lastCount.o.count!.actualFils,
        diff: lastCount.o.count!.diffFils,
        ...(lastCount.o.count!.why ? { why: lastCount.o.count!.why } : {}),
        later: flat.length - 1 - lastCount.i,
      }
    : undefined;

  /* ---------- Who owes whom ---------- */
  const found = jobsOwing({ orders: r.orders, invoices: invoicesOf, payments: paymentsOf, items: itemsOf, debts: groupBy(r.debts, (d) => d.orderId) });
  const oldOf = groupBy(r.historyInvoices, (h) => h.customerId);
  const paidOld = groupBy(r.incomes, (i) => i.customerId);
  const history = [...oldOf].flatMap(([id, list]) => {
    const c = customers.get(id);
    const dues = c ? historyDues(list, paidOld.get(id) ?? []) : [];
    return c && dues.length ? [{ customer: c, dues }] : [];
  });
  const debtors = groupDebts(withPeople(found, customers, vehicles), history);
  const paidOff = groupBy(r.creditPayments, (p) => p.expenseId);
  const credits = r.expenses
    .filter((e) => e.method === 'credit' && !e.voidedAt)
    .map((expense) => ({ expense, leftFils: creditLeft(expense, paidOff.get(expense.id) ?? []) }));
  const { creditors, loose } = groupCredits(credits, r.suppliers, r.lenders);
  const bought = (c: (typeof credits)[number], to?: OwedTo): FeedCreditor['items'][number] => {
    const p = paperOf(c.expense);
    const what = p.lines.length ? p.lines.map((l) => (l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name)).join(', ') : p.note;
    const shop = shopBeside(c.expense, to);
    return { k: opKey('expense', c.expense.id), d: c.expense.date, f: c.expense.amountFils, left: c.leftFils, ...(what ? { what } : {}), ...(shop ? { shop: nameOf(shop) } : {}) };
  };
  const owedTo: FeedCreditor[] = [
    ...creditors.map((c) => ({ id: c.key, who: nameOf(c.name), f: c.leftFils, items: c.credits.map((x) => bought(x, c)) })),
    ...(loose.length ? [{ id: 'loose', f: loose.reduce((s, c) => s + c.leftFils, 0), items: loose.map((x) => bought(x)) }] : []),
  ];

  const list = debtors.map((d) => debtorRow(d, today, carOf)).sort((a, b) => (b.late ?? 0) - (a.late ?? 0) || b.f - a.f);
  const head: Feed['head'] = {
    v: 1,
    garage: calmName(settings.name ?? ''),
    owner: owner.decided ? owner.name : '',
    today,
    cash: { f: book.cash, ...(count ? { count } : {}) },
    months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([m, s]) => ({ m, ...s, h: hashOf(JSON.stringify(byMonth[m])) })),
    cats,
    debts: { toUs: { f: list.reduce((s, d) => s + d.f, 0), list }, weOwe: { f: owedTo.reduce((s, c) => s + c.f, 0), list: owedTo } },
  };
  return { head, ops: byMonth };
}

function debtorRow(d: Debtor, today: string, carOf: (id?: string) => Pick<FeedJob, 'car' | 'plate'>): FeedDebtor {
  const late = debtorLateDays(d, today);
  const jobRow = (j: Debtor['cars'][number]['jobs'][number]) => ({ n: j.order.number, ...carOf(j.vehicle.id), d: dubaiDate(j.since), f: j.dueFils });
  const old = (h: Debtor['months'][number]['history'][number]) => ({ ...(h.plate ? { plate: h.plate } : {}), d: h.date, f: h.dueFils });
  const account = billingOf(d.customer) === 'month';
  const months = d.months.map((m) => ({ m: m.month, due: accountDue(m.month, payDayOf(d.customer)), f: m.dueFils, jobs: [...m.history.map(old), ...m.jobs.map(jobRow)] }));
  // (a private customer's jobs each have a term of their own; his invoices from before the app — by their months)
  const each = () => [
    ...d.months.filter((m) => m.history.length).map((m) => ({ m: m.month, f: m.history.reduce((s, h) => s + h.dueFils, 0), jobs: m.history.map(old) })),
    ...d.cars
      .flatMap((c) => c.jobs)
      .sort((a, b) => a.since.localeCompare(b.since))
      .map((j) => {
        const due = debtDueOf(j, d.customer);
        return { ...(due ? { due } : {}), f: j.dueFils, jobs: [jobRow(j)] };
      }),
  ];
  const rows = account ? months : each();
  return { id: d.customer.id, who: nameOf(customerTitle(d.customer)) ?? '', f: d.totalFils, ...(late ? { late } : {}), rows };
}

/** The cash box now, by its movements since the last count («Касса» of the manager): the feed's own, checked against it. */
export function boxNow(movements: readonly CashMovement[], closings: readonly CashClosing[], cashStartFils = 0): number {
  const last = [...closings].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).pop();
  return movements.filter((m) => !m.closingId).reduce((s, m) => s + (m.direction === 'in' ? m.amountFils : -m.amountFils), last ? last.actualFils : cashStartFils);
}

/** «19:42» of a moment in Dubai. */
export const clockOf = (iso: string) => dubaiTime(iso);
