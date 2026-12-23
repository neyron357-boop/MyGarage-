import { dubaiDate, dubaiTime } from './dates';
import { expenseEntry, incomeEntry, type LedgerEntry, type LedgerSource } from './ledger';
import type { CashClosing, CashMovement, CreditPayment, Customer, Expense, Income, IncomeCategory, MoneyLogRow, Order, Payment, Settings } from './types';

/*
 * The money book read the way the owner needs it (v1.96, «Money Tracker — Complete Financial Reporting Redesign»): every
 * line of the book (domain/ledger.ts) becomes an operation with separate answers to separate questions —
 * - its type (`TxnType`): what kind of money it is — a customer paying, the owner giving money to the administrator, the
 *   owner paying himself, cash handed back to the owner, an expense, a purchase on credit and its repayment, a move between
 *   the garage's own purses, a correction of the cash;
 * - how it was paid (`FinMethod`): cash, card, bank transfer, cheque — «not recorded» when the owner paid or took it himself
 *   (the app does not know how), «none» for a purchase on credit (no money moved). «Owner» is never a method;
 * - where the money is (`Holder`): the administrator's cash box, the garage's bank, the owner's hands;
 * - whom it came from or went to (`counterparty`), its category, its job, its receipt, the owner advances it was paid from.
 *
 * Three ways a type is known, and they are never mixed up:
 * - `recorded` — from how the app recorded it (a job's payment, an expense on credit, cash handed to the owner…);
 * - `rule` — an income of the category the owner confirmed as «money from the owner» (`OwnerRule.confirmed`);
 * - `hand` — set by a person for this one operation (`MoneyTagLike.type`).
 * What only looks like something else — an income of a category named like the owner before he confirmed it, an expense
 * that names the owner, a few fils «income» that only evens the cash — is a `proposal`: shown, never counted as it until a
 * person confirms. Links between money in and money out are never guessed: an expense is paid from an advance only when a
 * person linked them (`funds`); the FIFO estimate (domain/financeReport.ts) says so in its name.
 * Money is integer fils. Pure.
 */

export type TxnType =
  | 'customer_payment'
  | 'customer_deposit'
  | 'customer_refund'
  | 'other_income'
  | 'owner_cash_advance'
  | 'owner_bank_advance'
  | 'owner_direct_payment'
  | 'owner_direct_collection'
  | 'cash_returned_to_owner'
  | 'operating_expense'
  | 'credit_purchase'
  | 'credit_repayment'
  | 'internal_transfer'
  | 'cash_adjustment';

export const TXN_TYPES: readonly TxnType[] = [
  'customer_payment',
  'customer_deposit',
  'customer_refund',
  'other_income',
  'owner_cash_advance',
  'owner_bank_advance',
  'owner_direct_payment',
  'owner_direct_collection',
  'cash_returned_to_owner',
  'operating_expense',
  'credit_purchase',
  'credit_repayment',
  'internal_transfer',
  'cash_adjustment',
];

/** The types a person may give money in / money out (an advance by its purse: cash or bank). */
export const IN_TYPES: readonly TxnType[] = ['customer_payment', 'customer_deposit', 'other_income', 'owner_cash_advance', 'internal_transfer', 'cash_adjustment'];
export const OUT_TYPES: readonly TxnType[] = ['operating_expense', 'credit_repayment', 'cash_returned_to_owner', 'customer_refund', 'internal_transfer', 'cash_adjustment'];

export type FinMethod = 'cash' | 'card' | 'transfer' | 'cheque' | 'not_recorded' | 'none';
export type Holder = 'cash_box' | 'bank' | 'owner' | 'none';

/**
 * The lines of a day's cash flow (the cash box only). `adjust` — corrections a person made (signed); `count` — the differences
 * the day counts found (signed: the box set to what was counted), kept apart so «Closing» reads as what the records say should
 * be in the box, then «Actual» and «Difference» (the owner's template).
 */
export type FlowLine = 'owner' | 'customers' | 'other_in' | 'transfer_in' | 'parts' | 'staff' | 'workshop' | 'credit_repay' | 'returned' | 'refunds' | 'transfer_out' | 'adjust' | 'count';
export const IN_LINES: readonly FlowLine[] = ['owner', 'customers', 'other_in', 'transfer_in'];
export const OUT_LINES: readonly FlowLine[] = ['parts', 'staff', 'workshop', 'credit_repay', 'returned', 'refunds', 'transfer_out'];

/** A person's word on one operation (stored in `moneyTags`, keyed by the operation's key). */
export interface MoneyTagLike {
  type?: TxnType;
  /** The owner advances this money out was paid from — confirmed links, by the advance's key. */
  funds?: { adv: string; fils: number }[];
  /** An owner advance: who gave it, who took it, what for. */
  advance?: { from?: string; to?: string; purpose?: string };
  /** Why (a difference explained, a type changed). */
  why?: string;
}

export interface OwnerRule {
  /** The owner's name(s) — an expense naming him may be cash handed back to him (a proposal). */
  names: string[];
  /** Income categories (codes) of money from the owner. */
  categories: string[];
  /** The owner (or the manager for him) said these categories are money from the owner. */
  confirmed: boolean;
}

/** An order closed «paid to the owner» (v0.18 `closeUnpaid(…, 'owner')`): money the owner took from a customer himself. */
export interface OwnerTook {
  orderId: string;
  at: string;
  fils: number;
  customerId?: string;
  vehicleId?: string;
}

export interface FinContext {
  owner: OwnerRule;
  /** Expense category id → its code (parts, salaries, debts…). */
  expenseCodes: Map<string, string>;
  tags: Map<string, MoneyTagLike>;
  /** Operation key → the moment it was recorded: its time of day is known only when recorded on its own day. */
  recordedAt: Map<string, string>;
  /** Operation key → the moment it was written down in the app, whatever was changed since (`writtenAtOf`). */
  writtenAt?: Map<string, string>;
  /** Record ids with a receipt or a proof photo. */
  receipts: Set<string>;
  /** Names for the lines: a customer, an employee. */
  customerName?: (id: string) => string | undefined;
  employeeName?: (id: string) => string | undefined;
}

export interface FinOp {
  /** `${source}:${id}` — the key of its tag. */
  key: string;
  source: LedgerSource | 'owner_took';
  id: string;
  date: string;
  /** Sort key: the day, then the moment recorded. */
  at: string;
  /** HH:MM (Dubai) — only when recorded on its own day; else the time is not known. */
  time?: string;
  /** v1.115 (the owner's note №136): the moment it was written down in the app (ISO) — a new day of the operation never moves it. */
  writtenAt?: string;
  kind: 'in' | 'out';
  amountFils: number;
  /** Signed effect on the cash box / the bank (card, transfer, cheque). */
  cash: number;
  bank: number;
  type: TxnType;
  by: 'recorded' | 'rule' | 'hand';
  proposal?: { type: TxnType; why: 'owner_category' | 'owner_named' | 'tiny' };
  method: FinMethod;
  holder: Holder;
  /** Its line of the day's cash flow (cash only). */
  line?: FlowLine;
  counterparty?: string;
  /** An expense's category (id and code); an income's category code. */
  categoryId?: string;
  categoryCode?: string;
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  receipt: boolean;
  /** Confirmed links to owner advances (only money out of a cash box or a bank). */
  funds: { adv: string; fils: number }[];
  /** A day count: what was counted and the difference found. */
  count?: { actualFils: number; expectedFils: number; diffFils: number; why?: string };
  /** The line of the book (none for an order paid to the owner). */
  entry?: LedgerEntry;
}

export const opKey = (source: string, id: string) => `${source}:${id}`;

/* ---------------- What the book was made of ---------------- */

/** When each line of the book was typed, by its key: its time on its day, and a line typed later for an earlier day. */
export function recordedAtOf(raw: {
  payments: readonly Pick<Payment, 'id' | 'typedAt' | 'receivedAt'>[];
  incomes: readonly Pick<Income, 'id' | 'createdAt'>[];
  expenses: readonly Pick<Expense, 'id' | 'createdAt'>[];
  creditPayments: readonly Pick<CreditPayment, 'id' | 'paidAt'>[];
  movements: readonly Pick<CashMovement, 'id' | 'at'>[];
  closings: readonly Pick<CashClosing, 'id' | 'closedAt'>[];
}): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of raw.payments) out.set(opKey('payment', p.id), p.typedAt ?? p.receivedAt);
  for (const i of raw.incomes) out.set(opKey('income', i.id), i.createdAt);
  for (const e of raw.expenses) out.set(opKey('expense', e.id), e.createdAt);
  for (const c of raw.creditPayments) out.set(opKey('credit', c.id), c.paidAt);
  for (const m of raw.movements) out.set(opKey('movement', m.id), m.at);
  for (const c of raw.closings) out.set(opKey('closing', c.id), c.closedAt);
  return out;
}

/**
 * When each line was written down in the app (v1.115, the owner's note №136: «я могу добавить расход задним числом, но время записи
 * должно оставаться неизменённым, фиксированным»): the clock of that moment — not the day the operation is said to be of, and not moved
 * by any change since. A payment or a cash movement moved to another day before v1.115 lost it; the change log (v1.96) still has it: its
 * first row — the record added — says the moment, or, of a record older than the log, the first change of the time says what it was.
 */
export function writtenAtOf(raw: Parameters<typeof recordedAtOf>[0] & { payments: readonly Pick<Payment, 'id' | 'typedAt' | 'receivedAt' | 'writtenAt'>[]; movements: readonly Pick<CashMovement, 'id' | 'at' | 'writtenAt'>[] }, log: readonly Pick<MoneyLogRow, 'table' | 'recId' | 'act' | 'at' | 'was'>[] = []): Map<string, string> {
  const out = recordedAtOf(raw);
  for (const p of raw.payments) if (p.writtenAt) out.set(opKey('payment', p.id), p.writtenAt);
  for (const m of raw.movements) if (m.writtenAt) out.set(opKey('movement', m.id), m.writtenAt);
  const source: Record<string, string> = { payments: 'payment', cashMovements: 'movement' };
  const rows = new Map<string, (typeof log)[number][]>();
  for (const r of log) {
    if (!source[r.table]) continue;
    const key = opKey(source[r.table], r.recId);
    if (out.has(key)) (rows.get(key) ?? rows.set(key, []).get(key)!).push(r);
  }
  for (const [key, list] of rows) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    // (`add` further on — put back by «Отменить» after a deletion: not the first writing)
    if (list[0].act === 'add') {
      out.set(key, list[0].at);
      continue;
    }
    const was = list.map((r) => (list[0].table === 'payments' ? (r.was?.typedAt ?? r.was?.receivedAt) : r.was?.at)).find((x) => typeof x === 'string');
    if (was) out.set(key, was as string);
  }
  return out;
}

/** The orders closed «paid to the owner»: money he took from a customer himself. */
export const ownerTookOf = (orders: readonly Pick<Order, 'id' | 'waived' | 'customerId' | 'vehicleId'>[]): OwnerTook[] =>
  orders.filter((o) => o.waived?.via === 'owner' && o.waived.fils > 0).map((o) => ({ orderId: o.id, at: o.waived!.at, fils: o.waived!.fils, customerId: o.customerId, vehicleId: o.vehicleId }));

/** A customer as the money book names it: a company by its company name. */
export const customerTitle = (c?: Pick<Customer, 'type' | 'companyName' | 'name'>): string | undefined => (c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) || undefined : undefined);

/* ---------------- The owner ---------------- */

export interface OwnerSetup {
  name: string;
  /** Codes of the income categories that are money from the owner (confirmed) — or look like it (not yet). */
  categories: string[];
  confirmed: boolean;
  /** Said by a person — that no category is the owner's included. */
  decided: boolean;
}

const plainWords = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Who the owner is and which income categories are his money: as confirmed, else what looks like it. */
export function ownerSetupOf(settings: Pick<Settings, 'owner'>, incomeCats: readonly IncomeCategory[]): OwnerSetup {
  const o = settings.owner;
  if (o?.confirmedAt) {
    const first = incomeCats.find((c) => o.categories?.includes(c.code));
    return { name: o.name || first?.nameEn || first?.nameRu || '', categories: o.categories ?? [], confirmed: !!o.categories?.length, decided: true };
  }
  const named = o?.name ? plainWords(o.name) : '';
  // The garage's own «Emil» (v0.26) — the owner's money, as the garage writes it; or a category by the owner's name.
  const looks = incomeCats.filter((c) => c.code === 'emil' || (!!named && (plainWords(c.nameEn) === named || plainWords(c.nameRu) === named)));
  return { name: o?.name || looks[0]?.nameEn || looks[0]?.nameRu || '', categories: looks.map((c) => c.code), confirmed: false, decided: false };
}

const letters = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  // One letter added, dropped or changed («Emill», «Emel»).
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Whether words name one of these people (a word of each name, one letter off at most). */
export function namesSomeone(text: string | undefined, names: readonly string[]): boolean {
  if (!text) return false;
  const words = letters(text).split(' ').filter(Boolean);
  const wanted = names.map(letters).flatMap((n) => n.split(' ')).filter((w) => w.length >= 3);
  return words.some((w) => wanted.some((n) => near(w, n)));
}

/* ---------------- One operation ---------------- */

const METHOD = (e: LedgerEntry): FinMethod =>
  e.purse === 'cash' ? 'cash' : e.purse === 'outside' ? 'not_recorded' : e.purse === 'credit' ? 'none' : e.method === 'transfer' ? 'transfer' : e.method === 'cheque' ? 'cheque' : 'card';
const HOLDER = (e: LedgerEntry): Holder => (e.purse === 'cash' ? 'cash_box' : e.purse === 'outside' ? 'owner' : e.purse === 'credit' ? 'none' : 'bank');

/** An advance's type follows its purse: given in cash or to the bank. */
const advanceFor = (e: LedgerEntry): TxnType => (e.purse === 'card' ? 'owner_bank_advance' : 'owner_cash_advance');

/** The type as the app recorded it (and, for what only looks like something else, a proposal). */
function recordedType(e: LedgerEntry, ctx: FinContext): Pick<FinOp, 'type' | 'by' | 'proposal'> {
  const outside = e.purse === 'outside';
  switch (e.source) {
    case 'payment':
      if (e.category === 'refund') return { type: outside ? 'owner_direct_payment' : 'customer_refund', by: 'recorded' };
      if (outside) return { type: 'owner_direct_collection', by: 'recorded' };
      return { type: e.category === 'prepayment' ? 'customer_deposit' : 'customer_payment', by: 'recorded' };
    case 'income': {
      const ownerCat = ctx.owner.categories.includes(e.category);
      if (outside) return { type: 'owner_direct_collection', by: 'recorded' };
      if (e.category === 'debt' || e.category === 'service' || e.category === 'sales') return { type: 'customer_payment', by: 'recorded' };
      if (ownerCat && ctx.owner.confirmed) return { type: advanceFor(e), by: 'rule' };
      if (ownerCat) return { type: 'other_income', by: 'recorded', proposal: { type: advanceFor(e), why: 'owner_category' } };
      // A few fils «received» only to even the cash: a correction, not money (a person confirms).
      if (e.purse === 'cash' && e.amountFils < 100) return { type: 'other_income', by: 'recorded', proposal: { type: 'cash_adjustment', why: 'tiny' } };
      return { type: 'other_income', by: 'recorded' };
    }
    case 'expense': {
      if (e.purse === 'credit') return { type: 'credit_purchase', by: 'recorded' };
      if (outside) return { type: 'owner_direct_payment', by: 'recorded' };
      const code = ctx.expenseCodes.get(e.category);
      // «Долги» (v1.61): a debt the garage owed a person, paid back — not new spending.
      if (code === 'debts') return { type: 'credit_repayment', by: 'recorded' };
      // An expense that names the owner may be cash handed back to him: only a proposal.
      if (!e.salary && namesSomeone([e.vendor, e.expenseNote].filter(Boolean).join(' '), ctx.owner.names)) {
        return { type: 'operating_expense', by: 'recorded', proposal: { type: 'cash_returned_to_owner', why: 'owner_named' } };
      }
      return { type: 'operating_expense', by: 'recorded' };
    }
    case 'credit':
      return { type: 'credit_repayment', by: 'recorded' };
    case 'movement':
      switch (e.category) {
        case 'collection':
          return { type: 'cash_returned_to_owner', by: 'recorded' };
        case 'adjustment':
          return { type: 'cash_adjustment', by: 'recorded' };
        case 'refund':
          return { type: 'customer_refund', by: 'recorded' };
        case 'order_payment':
        case 'debt_payment':
          return { type: 'customer_payment', by: 'recorded' };
        case 'prepayment':
          return { type: 'customer_deposit', by: 'recorded' };
        case 'credit':
        case 'credit_payment':
          return { type: 'credit_repayment', by: 'recorded' };
        default:
          return { type: e.kind === 'in' ? 'other_income' : 'operating_expense', by: 'recorded' };
      }
    case 'closing':
    default:
      return { type: 'cash_adjustment', by: 'recorded' };
  }
}

/** A type a person gave, kept to what the money can be: an advance by its purse, money in stays in. */
function handType(t: TxnType, e: LedgerEntry): TxnType | undefined {
  if (t === 'owner_cash_advance' || t === 'owner_bank_advance') return e.kind === 'in' && (e.purse === 'cash' || e.purse === 'card') ? advanceFor(e) : undefined;
  if (e.purse === 'outside') return t === 'owner_direct_payment' || t === 'owner_direct_collection' ? t : undefined;
  if (e.purse === 'credit') return t === 'credit_purchase' ? t : undefined;
  if (e.kind === 'in') return IN_TYPES.includes(t) ? t : undefined;
  return OUT_TYPES.includes(t) ? t : undefined;
}

/** The types a person may give an operation (the sheet «Тип операции»): only what its money can be. */
export function typesFor(e: LedgerEntry): TxnType[] {
  return TXN_TYPES.filter((t) => handType(t, e) === t);
}

/** The line of the day's cash flow of an operation of the cash box. */
export function flowLine(type: TxnType, kind: 'in' | 'out', categoryCode?: string, salary?: boolean): FlowLine {
  switch (type) {
    case 'owner_cash_advance':
    case 'owner_bank_advance':
      return 'owner';
    case 'customer_payment':
    case 'customer_deposit':
      return kind === 'in' ? 'customers' : 'refunds';
    case 'customer_refund':
      return 'refunds';
    case 'other_income':
      return 'other_in';
    case 'cash_returned_to_owner':
      return 'returned';
    case 'credit_repayment':
      return 'credit_repay';
    case 'internal_transfer':
      return kind === 'in' ? 'transfer_in' : 'transfer_out';
    case 'cash_adjustment':
      return 'adjust';
    default:
      if (kind === 'in') return 'other_in';
      if (salary || categoryCode === 'salaries') return 'staff';
      return categoryCode === 'parts' ? 'parts' : 'workshop';
  }
}

/** Whom the money came from or went to, as its line knows it. */
function counterpartyOf(e: LedgerEntry, type: TxnType, ctx: FinContext): string | undefined {
  if (type === 'owner_cash_advance' || type === 'owner_bank_advance') return ctx.tags.get(opKey(e.source, e.id))?.advance?.from || ctx.owner.names[0];
  if (type === 'cash_returned_to_owner') return ctx.owner.names[0];
  if (e.salary) return ctx.employeeName?.(e.salary.employeeId);
  if (e.kind === 'out') return e.owedTo || e.vendor || undefined;
  return e.customerId ? ctx.customerName?.(e.customerId) : undefined;
}

export function classify(e: LedgerEntry, ctx: FinContext): FinOp {
  const key = opKey(e.source, e.id);
  const tag = ctx.tags.get(key);
  const rec = recordedType(e, ctx);
  const hand = tag?.type ? handType(tag.type, e) : undefined;
  const type = hand ?? rec.type;
  const recorded = ctx.recordedAt.get(key);
  const time = recorded && dubaiDate(recorded) === e.date ? dubaiTime(recorded) : undefined;
  const signed = e.kind === 'in' ? e.amountFils : -e.amountFils;
  const code = e.source === 'expense' ? ctx.expenseCodes.get(e.category) : e.source === 'credit' ? ctx.expenseCodes.get(e.credit?.categoryId ?? '') : e.source === 'income' ? e.category : undefined;
  const canFund = e.kind === 'out' && (e.purse === 'cash' || e.purse === 'card') && type !== 'cash_adjustment' && type !== 'internal_transfer';
  const funds = canFund ? (tag?.funds ?? []).filter((f) => f.fils > 0) : [];
  return {
    key,
    source: e.source,
    id: e.id,
    date: e.date,
    at: e.at,
    time,
    writtenAt: ctx.writtenAt?.get(key),
    kind: e.kind,
    amountFils: e.amountFils,
    cash: e.purse === 'cash' ? signed : 0,
    bank: e.purse === 'card' ? signed : 0,
    type,
    by: hand ? 'hand' : rec.by,
    proposal: hand ? undefined : rec.proposal,
    method: METHOD(e),
    holder: HOLDER(e),
    line: e.purse === 'cash' ? (e.closing ? 'count' : flowLine(type, e.kind, code, !!e.salary)) : undefined,
    counterparty: counterpartyOf(e, type, ctx),
    categoryId: e.source === 'expense' ? e.category : e.source === 'credit' ? e.credit?.categoryId : undefined,
    categoryCode: code,
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId,
    receipt: ctx.receipts.has(e.id) || !!e.receiptMediaId,
    funds,
    count: e.closing ? { actualFils: e.closing.actualFils, expectedFils: e.closing.actualFils - e.closing.diffFils, diffFils: e.closing.diffFils, why: e.note || tag?.why || undefined } : undefined,
    entry: e,
  };
}

/** Money that is neither earned nor spent: the owner's own, given or handed back, moved between purses, put to even the cash. */
const NOT_PROFIT: ReadonlySet<TxnType> = new Set<TxnType>(['owner_cash_advance', 'owner_bank_advance', 'cash_returned_to_owner', 'internal_transfer', 'cash_adjustment']);

/** What of the incomes and the expenses the profit leaves aside (v1.115): by their type — recorded, by the owner's rule, or by hand; never a proposal. */
export function profitAside(raw: { incomes: readonly Income[]; expenses: readonly Expense[] }, ctx: Pick<FinContext, 'owner' | 'expenseCodes' | 'tags'>): { incomes: Set<string>; expenses: Set<string> } {
  const full: FinContext = { ...ctx, recordedAt: new Map(), receipts: new Set() };
  const aside = (e: Omit<LedgerEntry, 'cashAfter' | 'cardAfter'>) => NOT_PROFIT.has(classify({ ...e, cashAfter: 0, cardAfter: 0 }, full).type);
  return {
    incomes: new Set(raw.incomes.filter((i) => aside(incomeEntry(i))).map((i) => i.id)),
    expenses: new Set(raw.expenses.filter((e) => aside(expenseEntry(e))).map((e) => e.id)),
  };
}

/** An order closed «paid to the owner»: money the owner took himself — not the cash box's. */
export function ownerTookOp(o: OwnerTook, ctx: FinContext): FinOp {
  const date = dubaiDate(o.at);
  return {
    key: opKey('owner_took', o.orderId),
    source: 'owner_took',
    id: o.orderId,
    date,
    at: `${date}T${dubaiTime(o.at)}`,
    time: dubaiTime(o.at),
    writtenAt: o.at,
    kind: 'in',
    amountFils: o.fils,
    cash: 0,
    bank: 0,
    type: 'owner_direct_collection',
    by: 'recorded',
    method: 'not_recorded',
    holder: 'owner',
    counterparty: o.customerId ? ctx.customerName?.(o.customerId) : undefined,
    orderId: o.orderId,
    vehicleId: o.vehicleId,
    customerId: o.customerId,
    receipt: false,
    funds: [],
  };
}

/**
 * Every operation of the book, oldest first — by the day, the moment recorded (a day count after what was recorded
 * with it), the order recorded and the id: the same order every time.
 */
export function financeOps(entries: LedgerEntry[], ctx: FinContext, tookByOwner: OwnerTook[] = []): FinOp[] {
  const ops = [...entries.map((e) => classify(e, ctx)), ...tookByOwner.filter((o) => o.fils > 0).map((o) => ownerTookOp(o, ctx))];
  const rec = (o: FinOp) => ctx.recordedAt.get(o.key) ?? '';
  return ops.sort(
    (a, b) =>
      a.at.localeCompare(b.at) ||
      Number(a.source === 'closing') - Number(b.source === 'closing') ||
      rec(a).localeCompare(rec(b)) ||
      a.key.localeCompare(b.key),
  );
}

/* ---------------- Advances ---------------- */

export const isAdvance = (o: Pick<FinOp, 'type'>) => o.type === 'owner_cash_advance' || o.type === 'owner_bank_advance';
/** An income that may be an advance, not yet confirmed. */
export const mayBeAdvance = (o: Pick<FinOp, 'proposal'>) => o.proposal?.type === 'owner_cash_advance' || o.proposal?.type === 'owner_bank_advance';

/**
 * The advance's number: «ADV-» + its day (YYMMDD) + the first letters of its record id — the same every time it is read;
 * two advances of a day with the same letters get more of them.
 */
export function advanceNumbers(advances: Pick<FinOp, 'key' | 'id' | 'date'>[]): Map<string, string> {
  const out = new Map<string, string>();
  const code = (a: Pick<FinOp, 'id' | 'date'>, n: number) => `ADV-${a.date.slice(2, 4)}${a.date.slice(5, 7)}${a.date.slice(8, 10)}-${a.id.replace(/[^0-9a-z]/gi, '').slice(0, n).toUpperCase()}`;
  const byDay = new Map<string, Pick<FinOp, 'key' | 'id' | 'date'>[]>();
  for (const a of advances) byDay.set(a.date, [...(byDay.get(a.date) ?? []), a]);
  for (const list of byDay.values()) {
    let n = 4;
    while (n < 32 && new Set(list.map((a) => code(a, n))).size < list.length) n++;
    for (const a of list) out.set(a.key, code(a, n));
  }
  return out;
}

/** Money out that an advance may pay: out of the cash box or the bank, not a correction or a move between purses. */
export const canBeFunded = (o: Pick<FinOp, 'kind' | 'holder' | 'type'>) => o.kind === 'out' && (o.holder === 'cash_box' || o.holder === 'bank') && o.type !== 'cash_adjustment' && o.type !== 'internal_transfer';
