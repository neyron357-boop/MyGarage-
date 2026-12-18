import { db } from '../db/db';
import { moneyLogSettled } from '../db/moneyLog';
import { dubaiDate, nowIso } from '../domain/dates';
import { canBeFunded, financeOps, isAdvance, opKey, type FinContext, type FinOp, type MoneyTagLike, type OwnerTook, type TxnType } from '../domain/finance';
import { advancesOf, financeReport, type Advance, type FinanceReport, type Period } from '../domain/financeReport';
import type { Customer, Employee, ExpenseCategory, Income, IncomeCategory, MoneyLogRow, MoneyTag, Order, Settings, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { addIncome, loadLedgerWith } from './ledger';
import { proofIndex } from './proofs';
import { getSettings, saveSettings } from './settings';

/*
 * The Money Tracker's data (v1.96): the money book read as operations (domain/finance.ts), the person's word on them
 * (`moneyTags`), the owner, the change log — and the only writes the tracker makes: the owner confirmed (which income
 * categories are money from him), a type set by hand, an expense linked to the advances it was paid from, an advance's
 * details, a cash difference explained, money received from the owner. Each returns what was there before, for «Отменить».
 * Nothing here changes a money record: the book stays as it was recorded.
 */

export interface OwnerSetup {
  name: string;
  /** Codes of the income categories that are money from the owner (confirmed) — or look like it (not yet). */
  categories: string[];
  confirmed: boolean;
  /** Said by a person — that no category is the owner's included. */
  decided: boolean;
}

export interface FinanceLookups {
  expenseCats: Map<string, ExpenseCategory>;
  incomeCats: Map<string, IncomeCategory>;
  orders: Map<string, Order>;
  vehicles: Map<string, Vehicle>;
  customers: Map<string, Customer>;
  employees: Map<string, Employee>;
}

export interface FinanceData {
  ops: FinOp[];
  tags: Map<string, MoneyTag>;
  owner: OwnerSetup;
  cashStartFils: number;
  cardStartFils: number;
  today: string;
  settings: Settings;
  lookups: FinanceLookups;
  log: MoneyLogRow[];
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Who the owner is and which income categories are his money: as confirmed, else what looks like it. */
export function ownerSetupOf(settings: Settings, incomeCats: IncomeCategory[]): OwnerSetup {
  const o = settings.owner;
  if (o?.confirmedAt) {
    const first = incomeCats.find((c) => o.categories?.includes(c.code));
    return { name: o.name || first?.nameEn || first?.nameRu || '', categories: o.categories ?? [], confirmed: !!o.categories?.length, decided: true };
  }
  const named = o?.name ? words(o.name) : '';
  // The garage's own «Emil» (v0.26) — the owner's money, as the garage writes it; or a category by the owner's name.
  const looks = incomeCats.filter((c) => c.code === 'emil' || (!!named && (words(c.nameEn) === named || words(c.nameRu) === named)));
  return { name: o?.name || looks[0]?.nameEn || looks[0]?.nameRu || '', categories: looks.map((c) => c.code), confirmed: false, decided: false };
}

const customerName = (c?: Customer) => (c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) || undefined : undefined);

/** Everything the tracker reads, at once. */
export async function loadFinance(): Promise<FinanceData> {
  await moneyLogSettled();
  const [book, settings, expenseCats, incomeCats, vehicles, customers, employees, tags, log] = await Promise.all([
    loadLedgerWith(),
    getSettings(),
    db.expenseCategories.toArray(),
    db.incomeCategories.toArray(),
    db.vehicles.toArray(),
    db.customers.toArray(),
    db.employees.toArray(),
    db.moneyTags.toArray(),
    db.moneyLog.toArray(),
  ]);
  const { raw } = book;
  const owner = ownerSetupOf(settings, incomeCats);
  const recordedAt = new Map<string, string>();
  for (const p of raw.payments) recordedAt.set(opKey('payment', p.id), p.typedAt ?? p.receivedAt);
  for (const i of raw.incomes) recordedAt.set(opKey('income', i.id), i.createdAt);
  for (const e of raw.expenses) recordedAt.set(opKey('expense', e.id), e.createdAt);
  for (const c of raw.creditPayments) recordedAt.set(opKey('credit', c.id), c.paidAt);
  for (const m of raw.movements) recordedAt.set(opKey('movement', m.id), m.at);
  for (const c of raw.closings) recordedAt.set(opKey('closing', c.id), c.closedAt);
  const customerBy = new Map(customers.map((c) => [c.id, c]));
  const employeeBy = new Map(employees.map((e) => [e.id, e]));
  const tagBy = new Map(tags.map((t) => [t.id, t]));
  const receipts = new Set((await proofIndex(book.entries.filter((e) => e.source !== 'closing').map((e) => e.id))).keys());
  const ctx: FinContext = {
    owner: { names: owner.name ? [owner.name] : [], categories: owner.categories, confirmed: owner.confirmed },
    expenseCodes: new Map(expenseCats.map((c) => [c.id, c.code])),
    tags: tagBy as Map<string, MoneyTagLike>,
    recordedAt,
    receipts,
    customerName: (id) => customerName(customerBy.get(id)),
    employeeName: (id) => employeeBy.get(id)?.name,
  };
  const took: OwnerTook[] = raw.orders
    .filter((o) => o.waived?.via === 'owner' && o.waived.fils > 0)
    .map((o) => ({ orderId: o.id, at: o.waived!.at, fils: o.waived!.fils, customerId: o.customerId, vehicleId: o.vehicleId }));
  return {
    ops: financeOps(book.entries, ctx, took),
    tags: tagBy,
    owner,
    cashStartFils: book.cashStartFils,
    cardStartFils: book.cardStartFils,
    today: dubaiDate(),
    settings,
    lookups: {
      expenseCats: new Map(expenseCats.map((c) => [c.id, c])),
      incomeCats: new Map(incomeCats.map((c) => [c.code, c])),
      orders: new Map(raw.orders.map((o) => [o.id, o])),
      vehicles: new Map(vehicles.map((v) => [v.id, v])),
      customers: customerBy,
      employees: employeeBy,
    },
    log: log.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
  };
}

/** The report of a period (or of one advance) from what was read. */
export function reportOf(data: FinanceData, period: Period & { advance?: string }): FinanceReport {
  return financeReport({ ops: data.ops, tags: data.tags as Map<string, MoneyTagLike>, cashStartFils: data.cashStartFils, cardStartFils: data.cardStartFils, today: data.today }, period);
}

/**
 * The owner's advances that may still pay something (confirmed, money left in them): what the expense sheet offers — offers,
 * never links by itself (v1.96, the owner: «предлагать источник финансирования, но не подтверждать его автоматически»).
 */
export async function openAdvances(): Promise<Advance[]> {
  const data = await loadFinance();
  return advancesOf(data.ops, data.tags as Map<string, MoneyTagLike>, { cash: data.cashStartFils, bank: data.cardStartFils }).filter((a) => a.confirmed && a.balanceFils > 0);
}

/* ---------------- Writes ---------------- */

/**
 * The owner and his money: his name and the income categories that are money he gives (none — no category is). Confirming
 * turns those incomes — the old ones too — into owner advances; returns what was there before.
 */
export async function saveOwner(next: { name: string; categories: string[] }): Promise<Settings['owner']> {
  const before = (await getSettings()).owner;
  await saveSettings({ owner: { name: next.name.trim() || undefined, categories: [...new Set(next.categories)], confirmedAt: nowIso() } });
  return before;
}

export async function restoreOwner(before: Settings['owner']): Promise<void> {
  await saveSettings({ owner: before });
}

async function tagOf(key: string): Promise<MoneyTag | undefined> {
  return db.moneyTags.get(key);
}

/** A tag with the patch applied — or no tag at all when nothing is left in it. */
async function writeTag(key: string, patch: Partial<Omit<MoneyTag, 'id' | 'at'>>): Promise<MoneyTag | undefined> {
  const before = await tagOf(key);
  const next: MoneyTag = { ...(before ?? { id: key, at: nowIso() }), ...patch, id: key, at: nowIso() };
  for (const k of Object.keys(next) as (keyof MoneyTag)[]) if (next[k] === undefined) delete next[k];
  const empty = !next.type && !next.funds?.length && !next.why && !next.advance;
  if (empty) {
    if (before) await db.moneyTags.delete(key);
  } else await db.moneyTags.put(next);
  return before;
}

/** «Отменить» of any of the writes below: the tag as it was. */
export async function restoreTag(key: string, before: MoneyTag | undefined): Promise<void> {
  if (before) await db.moneyTags.put({ ...before, at: nowIso() });
  else await db.moneyTags.delete(key);
}

/** An operation's type set by hand (a proposal confirmed, or a type corrected); `null` — as recorded again. */
export async function setOpType(key: string, type: TxnType | null): Promise<MoneyTag | undefined> {
  return writeTag(key, { type: type ?? undefined });
}

/** An owner advance's details: who gave it, who took it, what for. */
export async function setAdvanceInfo(key: string, info: { from?: string; to?: string; purpose?: string }): Promise<MoneyTag | undefined> {
  const clean = { from: info.from?.trim() || undefined, to: info.to?.trim() || undefined, purpose: info.purpose?.trim() || undefined };
  return writeTag(key, { advance: clean.from || clean.to || clean.purpose ? clean : undefined });
}

/** Words that explain a difference found at a count (the count itself never changes). */
export async function explainCount(key: string, why: string): Promise<MoneyTag | undefined> {
  return writeTag(key, { why: why.trim() || undefined });
}

/**
 * Money out paid from owner advances — links a person confirms: each to a confirmed advance of the same purse (cash with
 * cash, bank with bank), received no later than the money went, never more than the advance has left, all together never
 * more than the money out. Empty — not linked.
 */
export async function linkFunds(key: string, funds: { adv: string; fils: number }[]): Promise<MoneyTag | undefined> {
  const data = await loadFinance();
  const op = data.ops.find((o) => o.key === key);
  if (!op || !canBeFunded(op)) throw new AppError('err.finNotFundable');
  const clean = funds.filter((f) => f.fils > 0);
  if (clean.reduce((s, f) => s + f.fils, 0) > op.amountFils) throw new AppError('err.finOverAmount');
  for (const f of clean) {
    const adv = data.ops.find((o) => o.key === f.adv);
    if (!adv || !isAdvance(adv) || adv.holder !== op.holder) throw new AppError('err.finNotFundable');
    if (adv.date > op.date) throw new AppError('err.finAdvanceLater');
    const used = data.ops.filter((o) => o.key !== key).reduce((s, o) => s + o.funds.filter((x) => x.adv === f.adv).reduce((a, x) => a + x.fils, 0), 0);
    if (used + f.fils > adv.amountFils) throw new AppError('err.finOverAdvance');
  }
  return writeTag(key, { funds: clean.length ? clean : undefined });
}

export type OwnerFundsMethod = 'cash' | 'card' | 'transfer';

/**
 * Money received from the owner — the amount, how and the day; what for, who gave and who took it if said. An income of the
 * owner's category (the confirmed one; never a guess), the cash box's when in cash.
 */
export async function addOwnerFunds(input: { amountFils: number; method: OwnerFundsMethod; date?: string; purpose?: string; from?: string; to?: string }): Promise<Income> {
  const [settings, incomeCats] = await Promise.all([getSettings(), db.incomeCategories.toArray()]);
  const owner = ownerSetupOf(settings, incomeCats);
  const category = owner.confirmed ? owner.categories[0] : undefined;
  if (!category) throw new AppError('err.finOwnerUnknown');
  const income = await addIncome({ date: input.date, category, amountFils: input.amountFils, method: input.method, note: input.purpose });
  if (input.purpose?.trim() || input.from?.trim() || input.to?.trim()) await setAdvanceInfo(opKey('income', income.id), input);
  return income;
}

/** The changes of money records of a period (by the day they were made, Dubai). */
/** The day a logged record says it is of: its own date, else its time. */
export function recordDay(x: Record<string, unknown> | undefined): string | undefined {
  if (!x) return undefined;
  if (typeof x.date === 'string') return x.date;
  if (typeof x.receivedAt === 'string') return dubaiDate(x.receivedAt);
  if (typeof x.at === 'string') return dubaiDate(x.at);
  return undefined;
}

/**
 * The changes the owner sees with a period: every change and deletion of its records, whenever made; its records entered
 * later than their own date; and the decisions taken by hand about them (a type, an explanation, a link changed or taken
 * away). Ordinary additions are not changes — they are the period's operations themselves.
 */
export function changesFor(log: MoneyLogRow[], period: Period, keys: ReadonlySet<string>): MoneyLogRow[] {
  const inPeriod = (d?: string) => !!d && d >= period.from && d <= period.to;
  return log
    .filter((r) => {
      if (r.table === 'settings') return false;
      const madeOn = dubaiDate(r.at);
      if (r.table === 'moneyTags') {
        if (!keys.has(r.recId) && !inPeriod(madeOn)) return false;
        return r.act !== 'add' || !!r.now?.type || !!r.now?.why;
      }
      const days = [recordDay(r.was), recordDay(r.now)];
      if (!(days.some(inPeriod) || (!days.some(Boolean) && inPeriod(madeOn)))) return false;
      if (r.act !== 'add') return true;
      const own = recordDay(r.now);
      return !!own && own < madeOn;
    })
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
