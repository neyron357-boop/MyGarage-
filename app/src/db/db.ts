import Dexie, { type Table } from 'dexie';
import type {
  Addendum,
  BatteryWarranty,
  ChatFact,
  ClientDoc,
  ScanDiag,
  ScanLink,
  ScannerState,
  PricePoint,
  StockPart,
  StockMove,
  StaffPosition,
  Marketer,
  SupplierPaper,
  CashClosing,
  CashMovement,
  ClientLink,
  Claim,
  Counter,
  CreditPayment,
  Customer,
  DamageMark,
  Debt,
  Driver,
  Employee,
  EstimateVersion,
  Expense,
  ExpenseCategory,
  HistoryInvoice,
  HistorySummaryRow,
  Incident,
  Income,
  IncomeCategory,
  Inspection,
  Invoice,
  ItemDecision,
  JobNote,
  JobTemplate,
  Lender,
  MoneyLogRow,
  MoneyTag,
  NewsRow,
  Reminder,
  Todo,
  Media,
  MediaBlob,
  MessageLog,
  Order,
  OrderEvent,
  OrderItem,
  Ownership,
  Payment,
  RelatedRule,
  SalaryPayment,
  Service,
  ServiceCategory,
  ServiceMapEntry,
  Settings,
  StoredBook,
  Supplier,
  SupplierReturn,
  Vehicle,
} from '../domain/types';
import { fixWritten, installMoneyLog } from './moneyLog';
import { installQuickReads } from './quickReads';
import { installSyncHooks, isRemote, STAMP } from './syncHooks';

/** Thrown when code tries to change a record that must stay as it was signed/issued. */
export class ImmutableError extends Error {
  constructor(table: string, fields: string[]) {
    super(`Immutable record in "${table}": ${fields.join(', ')}`);
    this.name = 'ImmutableError';
  }
}

/*
 * The database's schema, step by step (v1 … v14) — the history of its tables and indexes, each step only what it changed.
 * v1.13: Dexie is given their sum once, as the last version. Given every step it parsed them all again at each one (14
 * steps, every table — about a fifth of the app's start on a phone), and none of them moves data (no `upgrade`): from
 * any version on a device it adds what is missing (Dexie ≥ 3 compares with the tables there). A new step — added here;
 * one that moves data — its own `this.version(n).upgrade(…)` after the sum.
 */
export const SCHEMA_STEPS: readonly Record<string, string>[] = [
  // v1: the app on the device (v0.1).
  {
    settings: 'id',
    customers: 'id, name, phone, createdAt',
    vehicles: 'id, customerId, plateSearch, vin',
    ownerships: 'id, vehicleId, customerId',
    orders: 'id, number, customerId, vehicleId, stage, createdAt',
    events: 'id, orderId, at',
    inspections: 'id, orderId',
    damageMarks: 'id, inspectionId',
    addenda: 'id, inspectionId',
    media: 'id, ownerId',
    mediaBlobs: 'id',
    items: 'id, orderId, supplierId, procurementStatus',
    versions: 'id, orderId',
    decisions: 'id, versionId, itemId, orderId',
    suppliers: 'id, name',
    supplierReturns: 'id, status, supplierId, orderId',
    payments: 'id, orderId, receivedAt',
    invoices: 'id, orderId, number, issuedAt',
    debts: 'id, orderId, status',
    cashMovements: 'id, at, closingId',
    cashClosings: 'id, date',
    expenses: 'id, date, categoryId',
    expenseCategories: 'id, code',
    employees: 'id',
    salaryPayments: 'id, employeeId, month',
    messages: 'id, orderId, customerId',
    jobTemplates: 'id, code',
    relatedRules: 'id, triggerTemplateCode',
    claims: 'id, orderId, vehicleId',
    incidents: 'id, orderId',
    counters: 'name',
  },
  // v2: money book — other income, expenses linked to a car / customer.
  {
    expenses: 'id, date, categoryId, orderId, vehicleId, customerId',
    incomes: 'id, date, orderId, vehicleId, customerId',
  },
  // v3: a job's notes (text, photo, voice).
  {
    notes: 'id, orderId, createdAt',
  },
  // v4: the supplier base workbook last brought in (its other sheets go back out with an export).
  {
    books: 'id',
  },
  // v5: expenses on credit and what was paid towards them; a job's payments found by the income they came in.
  {
    creditPayments: 'id, expenseId, date',
    payments: 'id, orderId, receivedAt, incomeId',
  },
  // v6: categories of money in (v0.26) — the four of the app (`ensureSeed` puts them in) and the garage's own.
  {
    incomeCategories: 'id, code',
  },
  // v7 (v0.40): syncing with the garage's server — every record's stamp of its last change here, indexed (`_t`, see
  // db/syncHooks.ts); a photo's files waiting to be sent (`up`); deletions waiting to be told (`syncTombs`).
  {
    settings: 'id, _t',
    customers: 'id, name, phone, createdAt, _t',
    vehicles: 'id, customerId, plateSearch, vin, _t',
    ownerships: 'id, vehicleId, customerId, _t',
    orders: 'id, number, customerId, vehicleId, stage, createdAt, _t',
    events: 'id, orderId, at, _t',
    inspections: 'id, orderId, _t',
    damageMarks: 'id, inspectionId, _t',
    addenda: 'id, inspectionId, _t',
    media: 'id, ownerId, _t',
    mediaBlobs: 'id, up',
    items: 'id, orderId, supplierId, procurementStatus, _t',
    versions: 'id, orderId, _t',
    decisions: 'id, versionId, itemId, orderId, _t',
    suppliers: 'id, name, _t',
    supplierReturns: 'id, status, supplierId, orderId, _t',
    payments: 'id, orderId, receivedAt, incomeId, _t',
    invoices: 'id, orderId, number, issuedAt, _t',
    debts: 'id, orderId, status, _t',
    cashMovements: 'id, at, closingId, _t',
    cashClosings: 'id, date, _t',
    expenses: 'id, date, categoryId, orderId, vehicleId, customerId, _t',
    incomes: 'id, date, orderId, vehicleId, customerId, _t',
    expenseCategories: 'id, code, _t',
    incomeCategories: 'id, code, _t',
    employees: 'id, _t',
    salaryPayments: 'id, employeeId, month, _t',
    messages: 'id, orderId, customerId, _t',
    jobTemplates: 'id, code, _t',
    relatedRules: 'id, triggerTemplateCode, _t',
    claims: 'id, orderId, vehicleId, _t',
    incidents: 'id, orderId, _t',
    counters: 'name, _t',
    notes: 'id, orderId, createdAt, _t',
    books: 'id, _t',
    creditPayments: 'id, expenseId, date, _t',
    syncTombs: '++n',
  },
  // v8 (v0.43): the customers' drivers (synced like every table, `_t`); the jobs a driver brought, by `driver.id`.
  // Nothing to move: a job from before has no driver, and stays so.
  {
    drivers: 'id, phone, _t',
    orders: 'id, number, customerId, vehicleId, stage, createdAt, _t, driver.id',
  },
  // v9 (v0.45): a customer's invoices from before this app and its monthly summaries, read off their PDFs; the
  // catalogue of standard services. New tables only — nothing to move (a car's body type is a field of its own).
  {
    historyInvoices: 'id, customerId, vehicleId, orderId, date, _t',
    historySummaryRows: 'id, customerId, month, _t',
    serviceCategories: 'id, _t',
    services: 'id, categoryId, _t',
    serviceMap: 'id, serviceId, _t',
  },
  // v10 (v0.61): whom the garage owes because they paid for it — a new table only; an expense on credit from before
  // has no `lenderId` and owes its seller, as it did.
  {
    lenders: 'id, phone, _t',
  },
  // v11 (v0.74): the manager's own reminders — a new table only.
  {
    reminders: 'id, at, orderId, _t',
  },
  // v12 (v0.91): what the garage knows of its WhatsApp chats — a new table only (a supplier of the base by `phone`).
  {
    chatFacts: 'id, phone, _t',
  },
  // v13 (v0.91.7): the price book — what the suppliers said, part by part, car by car.
  {
    priceBook: 'id, part, make, supplierId, at, itemId, _t',
  },
  // v14 (v1.05): the suppliers' paper invoices read by the multi-scanner — a new table only.
  {
    papers: 'id, hash, supplierId, state, date, _t',
  },
  // v15 (v1.24): the garage's own stock of parts — a new table; a job's line found by the stock part it took (`fromStock.id`).
  // Nothing to move: a line from before took nothing off the stock.
  {
    stock: 'id, name, make, _t',
    items: 'id, orderId, supplierId, procurementStatus, _t, fromStock.id',
  },
  // v16 (v1.25): the garage's own staff positions (and the app's ones renamed or taken out) — a new table only; an
  // employee from before keeps his code ('mechanic', 'electrician', 'other' are the app's).
  {
    positions: 'id, code, _t',
  },
  // v17 (v1.46): the customers' pages of their cars — a new table only (one link a car: found by `vehicleId`).
  {
    clientLinks: 'id, vehicleId, customerId, _t',
  },
  // v18 (v1.64): the day's things to do from WhatsApp's messages (and typed) — a new table only (a chat's own by `from.chat`).
  {
    todos: 'id, from.chat, _t',
  },
  // v19 (v1.75): the batteries' warranty cards — a new table only (a job's by `orderId`, a line's by `itemId`, a car's by `vehicleId`).
  {
    warranties: 'id, orderId, itemId, vehicleId, _t',
  },
  // v20 (v1.79): the standing stock's arrivals and counts — a new table (a product's by `stockId`, an arrival found by what it came
  // off — `key`); a job's line found by the products it used (`shelfIds`, many). Nothing to move: no line used one before.
  {
    stockMoves: 'id, stockId, key, _t',
    items: 'id, orderId, supplierId, procurementStatus, _t, fromStock.id, *shelfIds',
  },
  // v21 (v1.82): the news kept until seen («Зам» says what was missed) — a new table only (a job's by `orderId`).
  {
    news: 'id, orderId, at, _t',
  },
  // v22 (v1.96): the Money Tracker — a person's word on an operation (type, links to owner advances, why) and the change log of
  // money records; new tables only.
  {
    moneyTags: 'id, _t',
    moneyLog: 'id, at, rec, _t',
  },
  // v23 (v1.101): a customer's documents the garage keeps (the owner's note №99) — a new table only (a customer's by `customerId`, a
  // car's by `vehicleId`, a job's by `orderId`).
  {
    clientDocs: 'id, customerId, vehicleId, orderId, _t',
  },
  // v24 (v1.102): the LAUNCH scanner's diagnostics (written by the server), the garage's word on them, the scanner's state — new tables.
  {
    scanDiags: 'id, vin, startedAt, _t',
    scanLinks: 'id, vehicleId, orderId, _t',
    scanners: 'id, _t',
  },
  // v25 (v1.133): the parts a mechanic confirmed — the feature is gone (v1.166, №10), nothing reads the table; a device's base only goes on.
  {
    partChecks: 'id, orderId, _t',
  },
  // v26 (v1.172): who brings customers to the garage — a new table only (whose a customer is stands on the customer).
  {
    marketers: 'id, _t',
  },
];
/** The schema now: every table with its indexes as the last step that named it left them. */
export const SCHEMA_NOW: Record<string, string> = Object.assign({}, ...SCHEMA_STEPS);
export const SCHEMA_VERSION = SCHEMA_STEPS.length;


export class GarageDB extends Dexie {
  settings!: Table<Settings, string>;
  customers!: Table<Customer, string>;
  vehicles!: Table<Vehicle, string>;
  ownerships!: Table<Ownership, string>;
  orders!: Table<Order, string>;
  events!: Table<OrderEvent, string>;
  inspections!: Table<Inspection, string>;
  damageMarks!: Table<DamageMark, string>;
  addenda!: Table<Addendum, string>;
  media!: Table<Media, string>;
  mediaBlobs!: Table<MediaBlob, string>;
  items!: Table<OrderItem, string>;
  versions!: Table<EstimateVersion, string>;
  decisions!: Table<ItemDecision, string>;
  suppliers!: Table<Supplier, string>;
  supplierReturns!: Table<SupplierReturn, string>;
  payments!: Table<Payment, string>;
  invoices!: Table<Invoice, string>;
  debts!: Table<Debt, string>;
  cashMovements!: Table<CashMovement, string>;
  cashClosings!: Table<CashClosing, string>;
  expenses!: Table<Expense, string>;
  incomes!: Table<Income, string>;
  expenseCategories!: Table<ExpenseCategory, string>;
  incomeCategories!: Table<IncomeCategory, string>;
  employees!: Table<Employee, string>;
  salaryPayments!: Table<SalaryPayment, string>;
  messages!: Table<MessageLog, string>;
  jobTemplates!: Table<JobTemplate, string>;
  relatedRules!: Table<RelatedRule, string>;
  claims!: Table<Claim, string>;
  incidents!: Table<Incident, string>;
  counters!: Table<Counter, string>;
  notes!: Table<JobNote, string>;
  books!: Table<StoredBook, string>;
  creditPayments!: Table<CreditPayment, string>;
  /** The customers' drivers (v0.43): who brings a company's cars; a job keeps its own (`order.driver`). */
  drivers!: Table<Driver, string>;
  /** Whom the garage owes because they paid for it (v0.61): an expense on credit's `lenderId`. */
  lenders!: Table<Lender, string>;
  reminders!: Table<Reminder, string>;
  /** What the garage knows of its WhatsApp chats (v0.91): requests and answers, makes, the AI's word. */
  chatFacts!: Table<ChatFact, string>;
  /** v0.91.7: every price a supplier said, with its car (services/priceBook.ts). */
  priceBook!: Table<PricePoint, string>;
  /** v1.05: the suppliers' paper invoices read by the multi-scanner (services/papers.ts) — knowledge, not money. */
  papers!: Table<SupplierPaper, string>;
  /** v1.24: the parts on the garage's own shelf (services/stock.ts) — what is left, the jobs' lines say. */
  stock!: Table<StockPart, string>;
  /** v1.79: the standing stock's arrivals and counts (services/shelf.ts) — the lines' uses say the rest. */
  stockMoves!: Table<StockMove, string>;
  /** v1.25: the staff positions of the garage's own, and the app's renamed or taken out (services/payroll.ts). */
  positions!: Table<StaffPosition, string>;
  /** v1.172: who brings customers (services/marketers.ts). */
  marketers!: Table<Marketer, string>;
  clientLinks!: Table<ClientLink, string>;
  /** v1.64: the day's things to do — the AI's from WhatsApp's messages and the manager's own (services/todos.ts). */
  todos!: Table<Todo, string>;
  /** v1.82: what happened and has not been looked at yet (services/news.ts). */
  news!: Table<NewsRow, string>;
  /** v1.96: a person's word on an operation of the money book (domain/finance.ts, services/finance.ts). */
  moneyTags!: Table<MoneyTag, string>;
  /** v1.96: every change of a money record, as it was made (db/moneyLog.ts). */
  moneyLog!: Table<MoneyLogRow, string>;
  /** v1.75: the batteries' warranty cards (services/warranties.ts). */
  warranties!: Table<BatteryWarranty, string>;
  /** v1.101: a customer's documents the garage keeps — a passing, an insurance, a registration… (services/clientDocs.ts). */
  clientDocs!: Table<ClientDoc, string>;
  /** v1.102: the LAUNCH scanner (MyGarage Scanner Sync): its sessions, the garage's links, its state (services/scanDiags.ts). */
  scanDiags!: Table<ScanDiag, string>;
  scanLinks!: Table<ScanLink, string>;
  scanners!: Table<ScannerState, string>;
  /** Invoices given before this app, read off their PDFs (v0.45): the customer's reports read them, money here does not. */
  historyInvoices!: Table<HistoryInvoice, string>;
  /** The rows of the monthly summaries that came with them (v0.45): the garage's own check. */
  historySummaryRows!: Table<HistorySummaryRow, string>;
  /** The standard services and their categories (v0.45), and which description is which service. */
  serviceCategories!: Table<ServiceCategory, string>;
  services!: Table<Service, string>;
  serviceMap!: Table<ServiceMapEntry, string>;
  /** Records deleted here, waiting to be told to the server (v0.40). */
  syncTombs!: Table<{ n?: number; t: string; k: string }, number>;

  constructor(name = 'mygarage') {
    // No second copy of what a live query read (v1.108, the speed audit): Dexie's own cache keeps each answer and hands every asker
    // a deep copy of it — whole tables of the garage copied by hand on the page's thread, and held in an iPhone's memory twice.
    super(name, { cache: 'disabled' });
    this.version(SCHEMA_VERSION).stores(SCHEMA_NOW);
    installQuickReads(this);
    installGuards(this);
    installSyncHooks(this);
    installMoneyLog(this);
    fixWritten(this);
  }
}

type Guarded = { name: string; hook: Table['hook'] };

/**
 * Database-level protection of evidence records (docs/04, section 4.3) — money is not among them since v0.23.
 * `allowed` lists the only fields that may still change; `isLocked` decides when the rule applies.
 */
function guard<T>(table: Table<T, string>, allowed: string[], isLocked: (obj: T) => boolean = () => true) {
  const t = table as unknown as Guarded;
  t.hook('updating', (modifications: object, key: unknown, obj: T, trans: unknown) => {
    // What the server brings was signed on another device (v0.40): taken as it is.
    if (isRemote(trans) || !isLocked(obj) || (t.name === 'invoices' && rewritable.has(String(key)))) return;
    const mods = modifications as Record<string, unknown>;
    // Dexie may report unchanged arrays/objects as modified, so compare values, not just keys.
    const bad = Object.keys(mods).filter(
      (k) => k !== STAMP && !allowed.includes(k.split('.')[0]) && !sameValue(mods[k], valueAt(obj, k)),
    );
    if (bad.length) throw new ImmutableError(t.name, bad);
  });
  t.hook('deleting', (key: unknown, obj: T, trans: unknown) => {
    if (isRemote(trans) || purgeable.has(String(key))) return;
    if (isLocked(obj)) throw new ImmutableError(t.name, ['(delete)']);
  });
}

function valueAt(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, p) => (o == null ? undefined : (o as Record<string, unknown>)[p]), obj);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Guarded records that may go: only those of a job being deleted whole (services/orders `deleteJob`) — its journal;
 * since v0.38 (the user's call: «сделай так чтобы можно было удалить с подтверждением») also its invoices, debts, sent
 * estimates, the customer's answers, signed reports and their stored PDFs, after the manager confirmed it — and only
 * while that deletion runs.
 */
const purgeable = new Set<string>();
export async function purge(table: Table<any, string>, ids: string[]): Promise<void> {
  if (!ids.length) return;
  ids.forEach((id) => purgeable.add(id));
  try {
    await table.bulkDelete(ids);
  } finally {
    ids.forEach((id) => purgeable.delete(id));
  }
}
/**
 * The one door for changing an issued invoice in place (v1.107, the owner's call: «изменить выпущенный инвойс без отмены и
 * перевыпуска»): only services/money.ts `issueInvoice` and services/flow.ts `editInvoice` go through it — what the invoice said
 * before stays in its `edits`. Everything else that would change an issued invoice is refused as ever.
 */
const rewritable = new Set<string>();
export async function rewriteInvoice(id: string, changes: Partial<Pick<Invoice, 'amending' | 'edits' | 'number' | 'type' | 'issuedAt' | 'seller' | 'buyer' | 'lines' | 'subtotalFils' | 'vatFils' | 'totalFils'>>): Promise<void> {
  rewritable.add(id);
  try {
    await db.invoices.update(id, changes);
  } finally {
    rewritable.delete(id);
  }
}
export async function purgeJournal(ids: string[]): Promise<void> {
  await purge(db.events, ids);
}

function installGuards(db: GarageDB) {
  guard(db.inspections, ['pdfMediaId', 'pdfSha256'], (o) => o.locked);
  guard(db.media, [], (m) => m.locked);
  guard(db.versions, ['status', 'answeredAt']);
  guard(db.decisions, []);
  // An invoice's number changes once (v0.42.3): cancelled by a credit note, it gives the job's own number to the next
  // one — «INV-2026-319» becomes «INV-2026-319-1» (services/money.ts issueCreditNote, as the server does).
  guard(db.invoices, ['status', 'number']);
  guard(db.debts, ['status']);
  guard(db.events, [], (e) => !purgeable.has(e.id));
  guard(db.addenda, []);
  // Money (payments, income, expenses, payments of credits, the cash box and its closings) is not guarded since
  // v0.23 — the user's call: any operation can be deleted or changed. Only through services/entries.ts, which takes
  // an operation whole and keeps the cash box and the book in step.
}

export let db = new GarageDB();

/** Replace the database instance (used by tests and by backup restore). */
export function setDb(next: GarageDB) {
  db = next;
}

/**
 * Random UUID v4. `crypto.randomUUID` exists only on HTTPS/localhost; when the app is opened from a phone
 * over the local network (http://192.168…) we build the same kind of id from `getRandomValues`, which
 * works everywhere.
 */
/**
 * Records whose `index` is any of `keys`, by key and then by primary key — a request a key, not a cursor record by record
 * (v0.37: sixty jobs' journals, 1 440 records, took a third of a second). Since v1.108 any `anyOf` of the app is read so
 * (db/quickReads.ts, which also takes the whole table when that is less); this is its short name.
 */
export async function whereAnyOf<T>(table: Table<T, string>, index: string, keys: readonly string[]): Promise<T[]> {
  return keys.length ? table.where(index).anyOf(keys as string[]).toArray() : [];
}

/** From so many ids on, the jobs, the cars or the customers are read as a whole table: a request, not one an id. */
const MANY_IDS = 40;
/**
 * The records of these ids, in their order (`bulkGet`), of a table of hundreds — the jobs, the cars, the customers (v1.108: the debts asked
 * for hundreds of jobs one at a time). For the lists; a job's own few are asked for by themselves.
 */
export async function recordsOf<T extends { id: string }>(table: Table<T, string>, ids: string[]): Promise<(T | undefined)[]> {
  if (ids.length < MANY_IDS) return table.bulkGet(ids);
  const by = new Map((await table.toArray()).map((r) => [r.id, r]));
  return ids.map((id) => by.get(id));
}

export function uid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Next value of a named counter (call inside a transaction that includes db.counters). */
export async function nextNumber(name: string, start = 1): Promise<number> {
  const c = await db.counters.get(name);
  const value = c ? c.value + 1 : start;
  await db.counters.put({ name, value });
  return value;
}
