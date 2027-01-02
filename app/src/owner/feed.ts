import { dubaiDate, dubaiTime } from '../domain/dates';
import { accountDue, billingOf, creditLeft, debtDueOf, debtorLateDays, groupCredits, groupDebts, historyDues, jobsOwing, orderDue, owedIndex, payDayOf, shopBeside, withPeople, type Debtor, type OwedTo } from '../domain/debts';
import { customerTitle, financeOps, opKey, ownerSetupOf, ownerTookOf, recordedAtOf, type FinOp } from '../domain/finance';
import { discountInTotals } from '../domain/discount';
import { activeInvoice, invoiceBuyer, invoicePaidAt, paidNet } from '../domain/invoice';
import { adviceCar, adviceRows, documentName, givenAsIssued, invoicePageOf, keptPdfHolds, type AdviceRow, type InvoicePageView } from '../domain/invoicePage';
import { buildLedger, noteBesides, openingCash } from '../domain/ledger';
import { paperOf } from '../domain/paperLines';
import { formatPlate, hasPlate } from '../domain/plates';
import { stockCarFile } from '../domain/stockCars';
import { photoAt, photosByVisit } from '../domain/visitPhotos';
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
import type { Feed, FeedCreditor, FeedDebtor, FeedInvoice, FeedJob, FeedOp, Kind, Way } from './types';
import { calm, calmName } from './words';

/*
 * The owner's feed made from the garage's records (v1.109) — by the same domain code the manager's «Учёт», «Долги» and the daily
 * report are made with, so a figure he sees is never another figure. Pure: the garage's server runs it (server/src/gen/owner.mjs, a
 * bundle of this file — scripts/owner-server.cjs), the tests run it here.
 *
 * What never goes in: phones, VIN, TRN, settings, what the garage paid for an invoice's parts, what the manager still has to check (an
 * unconfirmed type, a missing receipt) — v1.97: «слова, блоки, которые могут вызвать вопросы». An invoice opened as a paper has on it
 * what the customer was given (`invoicePaper`).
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
  /** Only the photos of papers, the signatures and the cars' main photos. */
  media: Pick<Media, 'id' | 'ownerId' | 'slot' | 'kind' | 'createdAt' | 'visit'>[];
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
/** The car is gone (`deliverOnDebt`, `closed`): what is left to pay is a debt. */
const LEFT = new Set<Order['stage']>(['delivered', 'closed', 'cancelled']);

/** A photo of a paper or a signature. */
export const isPaperSlot = (slot: string) => PAPER_SLOTS.has(slot);
/** The only media the owner's app may show: those, and the car's main photo (v1.112) — never its VIN, its Mulkiya, a chat's picture. */
export const isOwnerSlot = (slot: string) => slot === 'cover' || PAPER_SLOTS.has(slot);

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
  // (one open for changes: its job's lines are being changed — for him, it and what is owed stand as they were till the changes are saved)
  const invoicesOf = groupBy(asGiven(r.invoices), (i) => i.orderId);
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
  const paymentById = new Map(r.payments.map((p) => [p.id, p]));
  const expenses = new Map(r.expenses.map((e) => [e.id, e]));
  const spread = groupBy(
    r.payments.filter((p) => p.incomeId),
    (p) => p.incomeId,
  );

  const covers = groupBy(
    r.media.filter((m) => m.slot === 'cover' && m.kind === 'photo'),
    (m) => m.ownerId,
  );
  const visitsOf = groupBy(r.orders, (o) => o.vehicleId);
  const photos = new Map([...covers].map(([id, list]) => [id, photosByVisit(list, visitsOf.get(id) ?? [])]));
  const carOf = (vehicleId?: string): Pick<FeedJob, 'car' | 'plate'> => {
    const v = vehicleId ? vehicles.get(vehicleId) : undefined;
    if (!v) return {};
    const car = [v.make, v.model].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    return { ...(car ? { car } : {}), ...(hasPlate(v.plate) ? { plate: formatPlate(v.plate, 'en') } : {}) };
  };
  /** The car as it looked at that visit (with no job — as it was last), and its model's reference photo. */
  const looksOf = (vehicleId?: string, order?: Order): Pick<FeedJob, 'pic' | 'model'> => {
    const v = vehicleId ? vehicles.get(vehicleId) : undefined;
    if (!v) return {};
    const list = photos.get(v.id);
    const pic = list?.length ? (order ? photoAt(list, order) : list[list.length - 1].id) : undefined;
    const model = stockCarFile(v.make, v.model);
    return { ...(pic ? { pic } : {}), ...(model ? { model } : {}) };
  };
  const jobOf = (orderId?: string, vehicleId?: string): FeedJob | undefined => {
    const o = orderId ? orders.get(orderId) : undefined;
    if (o) {
      const who = nameOf(customerTitle(customers.get(o.customerId)));
      return { n: o.number, ...carOf(o.vehicleId), ...(who ? { who } : {}), ...(customers.has(o.customerId) ? { c: o.customerId } : {}), ...looksOf(o.vehicleId, o) };
    }
    // An expense on a car with no job: the car alone says what for.
    const car = carOf(vehicleId);
    return car.car || car.plate ? { n: 0, ...car, ...looksOf(vehicleId) } : undefined;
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
    // v1.111 (№127): bought on credit — the shop, and the one who paid for it apart: «Bought from: <the payer>» was not so.
    const shop = kind === 'credit_buy' && e?.vendor ? nameOf(e.shop ?? o.counterparty) : undefined;
    const who = kind === 'from_you' || kind === 'to_you' || kind === 'count' ? undefined : kind === 'credit_buy' ? shop : nameOf(o.counterparty);
    if (who) out.who = who;
    // (whose: two customers may be of one name, and one may be renamed)
    if (kind === 'customer' || kind === 'refund' || e?.source === 'income') {
      const c = incomes.get(e?.source === 'income' ? e.id : '')?.customerId ?? orders.get(o.orderId ?? '')?.customerId;
      if (c && customers.has(c)) out.c = c;
    }
    if (kind === 'credit_buy' && o.counterparty && nameOf(o.counterparty) !== who) out.owe = nameOf(o.counterparty);
    if (e?.source === 'credit') {
      // A debt paid back: what had been bought on it.
      const bought = expenses.get(e.credit?.expenseId ?? '');
      const p = bought ? paperOf(bought) : undefined;
      const what = p?.lines.length ? p.lines.map((l) => (l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name)).join(', ') : p?.note;
      if (what) out.note = what;
      else if (e.voucher) out.note = ['Voucher', e.note].filter(Boolean).join(' · ');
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
    // (v1.168: written down by him — how he was paid, and that it is his to take back)
    const his = e?.source === 'payment' ? paymentById.get(e.id) : e?.source === 'income' ? incomes.get(e.id) : undefined;
    if (his?.byOwner && his.method === 'outside') out.got = his.byOwner.way;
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

  /* ---------- The invoices given to customers ---------- */
  // Each job's debt with its term, as «Долги» have it.
  const debtOf = new Map(debtors.flatMap((d) => d.cars.flatMap((c) => c.jobs.map((j) => [j.order.id, debtDueOf(j, d.customer)] as const))));
  const inv: Feed['inv'] = {};
  for (const [orderId, all] of invoicesOf) {
    const o = orders.get(orderId);
    if (!o || o.imported?.history) continue;
    for (const i of invoicesShown(all)) {
      const c = customers.get(o.customerId);
      const off = i.status === 'credited';
      const payments = paymentsOf.get(orderId) ?? [];
      const got = Math.max(0, paidNet(payments));
      const byOwner = o.waived?.via === 'owner';
      // (a part of it paid to the garage before: it is paid, not «paid to you»)
      const you = byOwner && got === 0;
      const paidAt = off ? undefined : invoicePaidAt(i, all, payments, o);
      const due = off || byOwner ? 0 : Math.min(i.totalFils, Math.max(0, dueOf(o)));
      const paid = off ? 0 : byOwner ? i.totalFils : Math.min(i.totalFils, got);
      const lines = discountInTotals(i.lines).lines.map(({ line: l, gross }): FeedInvoice['lines'][number] => ({
        n: l.description,
        ...(l.qty !== 1 ? { q: l.qty } : {}),
        f: gross,
        ...(l.kind === 'part' ? {} : { w: 1 as const }),
        ...(l.detail ? { x: l.detail } : {}),
        ...(l.section ? { s: l.section } : {}),
      }));
      const less = lines.reduce((s, l) => s + l.f, 0) - i.totalFils;
      const who = nameOf(invoiceBuyer(i.buyer ?? { name: '' }, c).name || customerTitle(c));
      const by = debtOf.get(orderId);
      const d = dubaiDate(i.issuedAt);
      (inv[d.slice(0, 7)] ??= []).push({
        id: i.id,
        n: i.number,
        j: o.number,
        d,
        at: i.issuedAt,
        ...(who ? { who } : {}),
        ...(c ? { c: c.id } : {}),
        ...carOf(o.vehicleId),
        ...looksOf(o.vehicleId, o),
        f: i.totalFils,
        vat: i.vatFils,
        paid,
        due,
        st: off ? 'off' : due > 0 ? (paid > 0 ? 'part' : 'open') : paid >= i.totalFils && i.totalFils > 0 ? 'paid' : 'free',
        ...(due > 0 && by ? { by } : {}),
        ...(paidAt ? { on: dubaiDate(paidAt) } : {}),
        ...(you ? { you: 1 as const } : {}),
        ...(due > 0 && !LEFT.has(o.stage) ? { here: 1 as const } : {}),
        lines,
        ...(less > 0 ? { off: less } : {}),
      });
    }
  }
  for (const l of Object.values(inv)) l.sort((a, b) => a.at.localeCompare(b.at) || a.j - b.j);
  const counted = (l: FeedInvoice[]) => l.filter((i) => i.st !== 'off');
  const sumOf = (l: FeedInvoice[], f: (i: FeedInvoice) => number) => l.reduce((s, i) => s + f(i), 0);

  const list = debtors.map((d) => debtorRow(d, today, carOf)).sort((a, b) => (b.late ?? 0) - (a.late ?? 0) || b.f - a.f);
  const head: Feed['head'] = {
    v: 1,
    garage: calmName(settings.name ?? ''),
    owner: owner.decided ? owner.name : '',
    today,
    cash: { f: book.cash, ...(count ? { count } : {}) },
    months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([m, s]) => ({ m, ...s, h: hashOf(JSON.stringify(byMonth[m])) })),
    cats,
    inv: Object.entries(inv)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, l]) => ({ m, n: counted(l).length, f: sumOf(counted(l), (i) => i.f), due: sumOf(l, (i) => i.due), h: hashOf(JSON.stringify(l)) })),
    can: { got: 1 },
    debts: { toUs: { f: list.reduce((s, d) => s + d.f, 0), list }, weOwe: { f: owedTo.reduce((s, c) => s + c.f, 0), list: owedTo } },
  };
  return { head, ops: byMonth, inv };
}

/**
 * The invoices of a job he sees: the one in force (open for changes — it stands as it was); one cancelled by a credit note only where
 * nothing took its place. Credit notes are not in the list: they are what cancelled it.
 */
function invoicesShown(all: readonly Invoice[]): Invoice[] {
  const now = activeInvoice([...all]);
  if (now) return [now];
  const gone = all.filter((i) => i.type !== 'credit_note' && i.status === 'credited').sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  return gone.slice(0, 1);
}

/** The invoices as the customers have them: one the manager has open for changes is what it was till he saves them. */
export const asGiven = (all: readonly Invoice[]): Invoice[] => all.map((i) => (i.amending ? { ...i, amending: undefined } : i));

/** An invoice as the paper the customer was given: its page as it is drawn now (PAID on it, once it is), the recommendations after it. */
export interface InvoicePaper {
  view: InvoicePageView;
  advice?: { car: string; job: number; rows: AdviceRow[] };
  /** The file's name. */
  name: string;
  /** The garage's server has the very file it was given as: that is the paper, there is nothing to draw. */
  kept?: 1;
}
export function invoicePaper(r: OwnerRecords, id: string): InvoicePaper | undefined {
  const all = asGiven(r.invoices);
  const invoice = all.find((i) => i.id === id);
  const order = invoice && r.orders.find((o) => o.id === invoice.orderId);
  const customer = order && r.customers.find((c) => c.id === order.customerId);
  const vehicle = order && r.vehicles.find((v) => v.id === order.vehicleId);
  if (!invoice || !order || !customer || !vehicle || !r.settings) return undefined;
  const invoices = all.filter((i) => i.orderId === order.id);
  // (in their order, as the manager's app reads them: «Payment method: Card, Bank transfer»)
  const payments = r.payments.filter((p) => p.orderId === order.id).sort((x, y) => x.receivedAt.localeCompare(y.receivedAt));
  const original = invoice.originalInvoiceId ? r.invoices.find((i) => i.id === invoice.originalInvoiceId) : undefined;
  const rows = adviceRows(
    order,
    r.items.filter((i) => i.orderId === order.id),
  );
  return {
    view: invoicePageOf({ invoice, original, invoices, payments, customer, vehicle, settings: r.settings }, invoicePaidAt(invoice, invoices, payments, order)),
    ...(rows.length ? { advice: { car: adviceCar(vehicle), job: order.number, rows } } : {}),
    name: documentName(invoice.number, vehicle),
  };
}

/** Of the PDFs kept of an invoice — the one that is the paper the customer has, as the manager's app opens it; none — it is drawn (`invoicePaper`). */
export function invoiceKept(r: OwnerRecords, id: string, pdfs: readonly Pick<Media, 'id' | 'createdAt' | 'name'>[]): string | undefined {
  const all = asGiven(r.invoices);
  const inv = all.find((i) => i.id === id);
  const order = inv && r.orders.find((o) => o.id === inv.orderId);
  if (!inv || !order) return undefined;
  const invoices = all.filter((i) => i.orderId === order.id);
  const payments = r.payments.filter((p) => p.orderId === order.id);
  const customer = r.customers.find((c) => c.id === order.customerId);
  return givenAsIssued(inv, invoices, payments, order, customer) ? pdfs.find((m) => keptPdfHolds(inv, m))?.id : undefined;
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
