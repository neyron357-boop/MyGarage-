import { dubaiDate } from '../domain/dates';
import { debtQueue, historyDues, historyKeyOf, isCustomerDebt, jobsOwing, orderDue, spread, withPeople } from '../domain/debts';
import { customerTitle } from '../domain/finance';
import { activeInvoice, formatDocNumber, paidNet, reissueDue } from '../domain/invoice';
import { jobMoment } from '../domain/jobDay';
import { formatPlate, hasPlate } from '../domain/plates';
import { checkTransition } from '../domain/stages';
import type { ByOwner, Income, MoneyLogRow, NewsRow, Order, OrderEvent, Payment } from '../domain/types';
import { asGiven, type OwnerRecords } from './feed';
import { fill, sum } from './words';

/*
 * The one thing the owner writes (v1.168, the manager: «нужно добавить возможность, чтобы владелец мог провести оплату… ему напрямую
 * перевели или дали наличными… а я об этом не знаю и у меня все еще висит как неоплаченный. Нужно чтобы он мог провести без меня»): a
 * customer paid him straight. The garage's server writes it (server/src/owner.mjs — one writer, whatever phones are on), by these rules:
 * what the manager's app would have written for «Забрал владелец» (services/money.ts `addPayment`, services/debts.ts `payDebts`), with how
 * he was paid beside it. The cash and the card do not change. He takes back only what he wrote himself.
 *
 * Pure: the records in, the changes out.
 */

export type GotWay = ByOwner['way'];
export const GOT_WAYS: readonly GotWay[] = ['cash', 'transfer', 'cheque'];

/** What his app sends: an invoice — or a customer, whose debts are paid the oldest first. */
export interface GotAsk {
  /** Made by his phone once for this payment: sent twice (the answer lost on its way), it is written once. */
  id: string;
  inv?: string;
  c?: string;
  f: number;
  way: GotWay;
  /** The day he got it (YYYY-MM-DD); none — today. */
  d?: string;
}
export interface Change {
  t: string;
  k: string;
  d: object | null;
}
export interface Counter {
  name: string;
  value: number;
}
/** `bad` — not a question of his app; the rest he is told: nothing is owed any more, more than is owed (`due` — what is). */
export type GotNo = { no: 'bad' | 'none' | 'over' | 'moved'; due?: number };
export type GotYes = { k: string; changes: Change[]; news: NewsRow };

const ID = /^[A-Za-z0-9_-]{8,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** As far back as he may say he was paid. */
const BACK_DAYS = 366;

export const gotId = (id: string) => `own-${id}`;
const realDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/** What was written of this very question before (its answer never came to him): the operation's key. */
export function gotBefore(r: Pick<OwnerRecords, 'payments' | 'incomes'>, id: string): string | undefined {
  if (!ID.test(String(id))) return undefined;
  const at = gotId(id);
  return r.payments.some((p) => p.id === at) ? `payment:${at}` : r.incomes.some((i) => i.id === at) ? `income:${at}` : undefined;
}

const of = <T extends { orderId: string }>(list: readonly T[], orderId: string) => list.filter((x) => x.orderId === orderId);
const event = (id: string, orderId: string, at: string, type: string, payload: Record<string, unknown>): Change => ({ t: 'events', k: id, d: { id, orderId, at, type, payload } satisfies OrderEvent });
const later = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** The change log's line (db/moneyLog.ts: the device that changes a record of money writes it — here it is the server). */
function logged(table: 'payments' | 'incomes', rec: Payment | Income, act: 'add' | 'delete', at: string): Change {
  const fields = table === 'payments' ? ['orderId', 'kind', 'method', 'amountFils', 'receivedAt'] : ['date', 'category', 'method', 'amountFils', 'customerId'];
  const said = Object.fromEntries(fields.flatMap((f) => ((rec as unknown as Record<string, unknown>)[f] === undefined ? [] : [[f, (rec as unknown as Record<string, unknown>)[f]]])));
  const id = `${rec.id}-${act}`;
  return { t: 'moneyLog', k: id, d: { id, at, rec: `${table}:${rec.id}`, table, recId: rec.id, act, ...(act === 'add' ? { now: said } : { was: said }) } satisfies MoneyLogRow };
}

const carOf = (r: OwnerRecords, order?: Order) => {
  const v = order && r.vehicles.find((x) => x.id === order.vehicleId);
  return v ? [[v.make, v.model].filter(Boolean).join(' '), hasPlate(v.plate) ? formatPlate(v.plate, 'en') : ''].filter(Boolean).join(' ') : '';
};

const WAYS: Record<'ru' | 'en', Record<GotWay, string>> = { ru: { cash: 'наличными', transfer: 'переводом', cheque: 'чеком' }, en: { cash: 'in cash', transfer: 'by transfer', cheque: 'by cheque' } };
const SAYS = { ru: { got: '👤 Владелец получил {sum} AED {way}', off: '❌ Владелец отменил свою оплату {sum} AED' }, en: { got: '👤 The owner got {sum} AED {way}', off: '❌ The owner cancelled his payment of {sum} AED' } };
/** What the manager is told: on the phones, and by «Зам» till it is seen (services/news.ts). Taken back — the same piece of news says so. */
function newsOf(r: OwnerRecords, rec: Payment | Income, at: string, lang: 'ru' | 'en', orders: Order[], off = false): NewsRow {
  const one = orders.length === 1 ? orders[0] : undefined;
  const c = r.customers.find((x) => x.id === rec.customerId);
  return {
    id: `owner:${rec.id}`,
    kind: off ? 'ownerOff' : 'ownerPaid',
    title: fill(SAYS[lang][off ? 'off' : 'got'], { sum: sum(rec.amountFils), way: WAYS[lang][rec.byOwner!.way] }),
    body: [customerTitle(c), carOf(r, one), orders.map((o) => `№${o.number}`).slice(0, 4).join(', ') + (orders.length > 4 ? '…' : '')].filter(Boolean).join(' · '),
    ...(orders[0] ? { orderId: orders[0].id } : {}),
    at,
  };
}

/**
 * After money came: nothing is due — the signed debt is paid, a car gone closes its job (services/money.ts `settleIfPaid`). What is due is
 * what he was shown: an invoice the manager has open for changes counts as the customer has it (and its job is not closed over them).
 */
function settled(r: OwnerRecords, order: Order, payments: Payment[], at: string, id?: string): Change[] {
  const items = of(r.items, order.id);
  const invoices = of(r.invoices, order.id);
  const due = orderDue(order, items, asGiven(invoices), payments);
  if (due > 0) return [];
  const out: Change[] = openDebts(r, order.id).map((d) => ({ t: 'debts', k: d.id, d: { ...d, status: 'paid' } }));
  const may = checkTransition(order.stage, 'closed', { order, items, intakeDone: true, sentVersions: 0, amountDueFils: due, debtSigned: false, qcComplete: true, invoiced: !!activeInvoice(invoices), reissue: reissueDue(invoices) });
  if (order.stage !== 'delivered' || !may.ok) return out;
  const moment = jobMoment({ order, invoices, payments }, at);
  out.push({ t: 'orders', k: order.id, d: { ...order, stage: 'closed', stageChangedAt: moment, updatedAt: at, closedAt: order.closedAt ?? moment } });
  if (id) out.push(event(`${id}-closed`, order.id, later(at, 1), 'stage', { from: 'delivered', to: 'closed', backward: false }));
  return out;
}

const openDebts = (r: OwnerRecords, orderId: string) => of(r.debts, orderId).filter((d) => d.status === 'open');

/**
 * What his payment had closed stands open again: a phone that had not yet heard of it sent its own copy of the job (a whole record — the last
 * one stays), and a job delivered, with nothing due, is on no list. Closed once more.
 */
export function ownerSettled(r: OwnerRecords, now: string): Change[] {
  const jobs = new Set(r.payments.filter((p) => p.byOwner && p.method === 'outside').map((p) => p.orderId));
  return r.orders.filter((o) => o.stage === 'delivered' && jobs.has(o.id)).flatMap((o) => settled(r, o, of(r.payments, o.id), now));
}

/** He was paid: what is written. `counter` — the year's receipt numbers as the server has them. */
export function ownerGot(r: OwnerRecords, ask: GotAsk, now: string, counter: (name: string) => Counter | undefined, lang: 'ru' | 'en' = 'ru'): GotYes | GotNo {
  const today = dubaiDate(now);
  const d = ask.d ?? today;
  const bad = { no: 'bad' } as const;
  if (!ID.test(String(ask.id)) || !Number.isSafeInteger(ask.f) || ask.f <= 0 || !GOT_WAYS.includes(ask.way) || typeof d !== 'string' || !realDay(d)) return bad;
  if (d > today || Date.parse(today) - Date.parse(d) > BACK_DAYS * 86_400_000) return bad;
  if (!ask.inv === !ask.c) return bad;

  const id = gotId(ask.id);
  const byOwner: ByOwner = { way: ask.way, at: now };
  // (an earlier day: noon in Dubai, as the manager's own are — services/debts.ts)
  const receivedAt = d === today ? now : `${d}T08:00:00.000Z`;
  // (receipts of a count of their own: a phone without a connection gives the garage's next number meanwhile)
  const year = Number(today.slice(0, 4));
  const name = `receipt-owner-${year}`;
  let n = counter(name)?.value ?? 0;
  const payment = (pid: string, order: Order, f: number, more: Partial<Payment> = {}): Payment => ({
    id: pid,
    orderId: order.id,
    customerId: order.customerId,
    kind: 'payment',
    method: 'outside',
    amountFils: f,
    receiptNumber: formatDocNumber('RCO', year, ++n),
    receivedAt,
    typedAt: now,
    byOwner,
    ...more,
  });
  const paidOn = (made: Payment, order: Order, more: Record<string, unknown> = {}): Change[] => {
    const settles = settled(r, order, [...of(r.payments, order.id), made], now, made.id);
    const debts = settles.flatMap((c) => (c.t === 'debts' ? [c.k] : []));
    const p = debts.length ? { ...made, byOwner: { ...byOwner, debts } } : made;
    return [
      { t: 'payments', k: p.id, d: p },
      event(`${p.id}-paid`, order.id, now, 'payment', { kind: p.kind, method: p.method, amount: p.amountFils, receipt: p.receiptNumber, byOwner: ask.way, ...more }),
      logged('payments', p, 'add', now),
      ...settles,
    ];
  };

  if (ask.inv) {
    const invoice = r.invoices.find((i) => i.id === ask.inv);
    const order = invoice && r.orders.find((o) => o.id === invoice.orderId);
    if (!invoice || !order) return { no: 'none' };
    // (one the manager has open for changes is for him what it was — as in his feed)
    const given = asGiven(of(r.invoices, order.id));
    if (activeInvoice(given)?.id !== invoice.id) return { no: 'none' };
    const due = Math.min(invoice.totalFils, orderDue(order, of(r.items, order.id), given, of(r.payments, order.id)));
    if (due <= 0) return { no: 'none' };
    if (ask.f > due) return { no: 'over', due };
    const p = payment(id, order, ask.f);
    const changes = paidOn(p, order);
    return { k: `payment:${id}`, changes: [...changes, { t: 'counters', k: name, d: { name, value: n } }], news: newsOf(r, p, now, lang, [order]) };
  }

  const customer = r.customers.find((c) => c.id === ask.c);
  if (!customer) return { no: 'none' };
  const orders = r.orders.filter((o) => o.customerId === customer.id);
  const by = <T extends { orderId: string }>(list: readonly T[]) => new Map(orders.map((o) => [o.id, of(list, o.id)]));
  const jobs = withPeople(jobsOwing({ orders, invoices: by(asGiven(r.invoices)), payments: by(r.payments), items: by(r.items), debts: by(r.debts) }), new Map([[customer.id, customer]]), new Map(r.vehicles.map((v) => [v.id, v])));
  const old = historyDues(
    r.historyInvoices.filter((h) => h.customerId === customer.id),
    r.incomes.filter((i) => i.customerId === customer.id),
  );
  const queue = debtQueue(jobs, old);
  const due = queue.reduce((s, x) => s + x.dueFils, 0);
  if (due <= 0) return { no: 'none' };
  if (ask.f > due) return { no: 'over', due };
  const { parts } = spread(ask.f, queue);
  const historyParts = parts.flatMap((p) => {
    const invoiceId = historyKeyOf(p.key);
    return invoiceId ? [{ invoiceId, amountFils: p.amountFils }] : [];
  });
  const income: Income = { id, date: d, category: 'debt', amountFils: ask.f, method: 'outside', customerId: customer.id, createdAt: now, ...(historyParts.length ? { historyParts } : {}), byOwner };
  const changes: Change[] = [{ t: 'incomes', k: id, d: income }, logged('incomes', income, 'add', now)];
  const paid: Order[] = [];
  for (const part of parts) {
    const order = historyKeyOf(part.key) ? undefined : orders.find((o) => o.id === part.key);
    if (!order) continue;
    paid.push(order);
    changes.push(...paidOn(payment(`${id}-${paid.length}`, order, part.amountFils, { incomeId: id }), order, { debt: true }));
  }
  if (paid.length) changes.push({ t: 'counters', k: name, d: { name, value: n } });
  return { k: `income:${id}`, changes, news: newsOf(r, income, now, lang, paid) };
}

/** An operation he wrote down himself, as it still is (the manager changed its way since — it is the manager's now). */
export function gotRecord(r: Pick<OwnerRecords, 'payments' | 'incomes'>, k: string): Payment | Income | undefined {
  const [source, id] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)];
  const rec = source === 'payment' ? r.payments.find((p) => p.id === id && !p.incomeId) : source === 'income' ? r.incomes.find((i) => i.id === id && !i.voidedAt) : undefined;
  return rec?.byOwner && rec.method === 'outside' ? rec : undefined;
}

/** Taken back: what he wrote goes, and what it had paid is owed again (services/entries.ts `resettle`). */
export function ownerUngot(r: OwnerRecords, k: string, now: string, lang: 'ru' | 'en' = 'ru'): GotYes | GotNo {
  const rec = gotRecord(r, k);
  if (!rec) return { no: 'none' };
  const mine = 'orderId' in rec && 'receiptNumber' in rec ? [rec as Payment] : r.payments.filter((p) => p.incomeId === rec.id);
  const out: Change[] = [];
  if (!mine.includes(rec as Payment)) out.push({ t: 'incomes', k: rec.id, d: null }, logged('incomes', rec as Income, 'delete', now));
  for (const p of mine) out.push({ t: 'payments', k: p.id, d: null }, logged('payments', p, 'delete', now));
  const gone = new Set(mine.map((p) => p.id));
  const orders: Order[] = [];
  for (const orderId of new Set(mine.map((p) => p.orderId))) {
    const order = r.orders.find((o) => o.id === orderId);
    if (!order) continue;
    orders.push(order);
    const payments = of(r.payments, orderId).filter((p) => !gone.has(p.id));
    // (given back to the customer since: without it more would have been given back than was paid)
    if (paidNet(payments) < 0) return { no: 'moved' };
    const items = of(r.items, orderId);
    const invoices = asGiven(of(r.invoices, orderId));
    if (order.waived) {
      const fils = Math.max(0, orderDue({ imported: order.imported }, items, invoices, payments));
      if (fils !== order.waived.fils) out.push({ t: 'orders', k: orderId, d: { ...order, waived: { ...order.waived, fils } } });
      continue;
    }
    const due = orderDue(order, items, invoices, payments);
    // (what this payment had paid off — wherever the car is now: back in the workshop it is no debtor yet, its signed paper still stands)
    const signed = new Set(mine.flatMap((p) => (p.orderId === orderId ? (p.byOwner?.debts ?? []) : [])));
    const again = due > 0 ? of(r.debts, orderId).filter((d) => d.status === 'paid' && signed.has(d.id)) : [];
    for (const d of again) out.push({ t: 'debts', k: d.id, d: { ...d, status: 'open' } });
    if (!isCustomerDebt(order, due)) continue;
    if (order.stage === 'closed') {
      out.push({ t: 'orders', k: orderId, d: { ...order, stage: 'delivered', stageChangedAt: now, updatedAt: now } });
      out.push(event(`${rec.id}-back-${order.number}`, orderId, now, 'stage', { from: 'closed', to: 'delivered', reason: 'payment' }));
    }
    const debts = of(r.debts, orderId);
    if (again.length || debts.some((d) => d.status === 'open')) continue;
    const paid = debts.filter((d) => d.status === 'paid').sort((a, b) => b.signedAt.localeCompare(a.signedAt))[0];
    if (paid) out.push({ t: 'debts', k: paid.id, d: { ...paid, status: 'open' } });
  }
  return { k, changes: out, news: newsOf(r, rec, now, lang, orders, true) };
}
