import { outShelf } from './shelf';
import { isToSend } from '../domain/flow';
import { sectionsOf } from '../domain/lineGroups';
import { db, nextNumber, rewriteInvoice, uid } from '../db/db';
import { asksArrival } from '../domain/arrival';
import { boxDay, cashTotals } from '../domain/cash';
import { dubaiDate, monthKey, nowIso, onDubaiDay } from '../domain/dates';
import { partsFit, shareVat, type ExpensePart } from '../domain/expenseParts';
import type { OwedPick } from '../domain/lenders';
import { atDay, jobDay } from '../domain/jobDay';
import { discountBase, discountGross, discountTo, grossOf, type DiscountSpec } from '../domain/discount';
import { toInvoice } from '../domain/oldDiscount';
import { itemAmounts } from '../domain/items';
import { activeInvoice, amendingInvoice, chooseInvoiceType, formatDocNumber, invoiceLines, invoiceSays, invoiceTotals, jobDocNumber, paidNet } from '../domain/invoice';
import { formatAed } from '../domain/money';
import { cleanPaperLines } from '../domain/paperLines';
import type { CashClosing, CashMovement, CashReason, Debt, Expense, ExpenseMethod, Invoice, InvoiceType, PaperLine, PartySnapshot, PayMethod, Payment, SalaryPayment } from '../domain/types';
import { countTables, entriesOf, entryOf, keepBeside, placeInDay, placeOfNew, putInto, recountClosings, settleByCount } from './cashDays';
import { billedOnly, setDiscount, syncDiscount } from './discount';
import { AppError } from './errors';
import { garageNamed } from '../product';
import { addSignature } from './payroll';
import { assertDayOpen, assertJobOpen } from './monthLock';
import { recordDecisions, sendVersion, setDone, setDoneMany } from './estimate';
import { settleGroups } from './groupFlags';
import { owedFields, paidFields } from './lenders';
import { addMedia } from './media';
import { bundleAmountDue, loadOrderBundle, logEvent, tryStage } from './orders';
import { oneAtATime } from './serial';
import { syncNow } from './sync/engine';
import { jobsSure, jobUnsure, takeKeptNumber } from './sync/numbers';

const year = () => Number(dubaiDate().slice(0, 4));

/**
 * How this customer paid last time (v0.99, audit С29): the payment sheet's first choice — a customer who pays by card
 * does not get cash put on him silently. Newest payments first, until his (a few hundred a year at most).
 */
export async function lastPayMethod(customerId: string, orderId?: string): Promise<PayMethod | undefined> {
  if (!customerId) return undefined;
  // Not this job's payment of today (v1.18.2, audit Г4): its second part is not offered the way of the first.
  const today = dubaiDate();
  const p = await db.payments
    .orderBy('receivedAt')
    .reverse()
    .filter(
      (x) =>
        x.customerId === customerId &&
        x.kind !== 'refund' &&
        !x.incomeId &&
        (x.method === 'cash' || x.method === 'card' || x.method === 'transfer' || x.method === 'cheque') &&
        !(orderId && x.orderId === orderId && dubaiDate(x.typedAt ?? x.receivedAt) === today),
    )
    .first();
  return p?.method;
}

export interface PaymentInput {
  kind: Payment['kind'];
  method: PayMethod;
  amountFils: number;
  reference?: string;
  /** The day it was paid (YYYY-MM-DD, Dubai) — today when not said; an earlier day keeps the time it was typed at. */
  date?: string;
}

export async function addPayment(orderId: string, input: PaymentInput): Promise<Payment> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  // Not after today — the services say it too, not only the day picker (audit 25/11).
  if (input.date && input.date > dubaiDate()) throw new AppError('err.futureDate');
  // A refund gives back no more than was paid on the job (v1.18.2, audit Г6).
  if (input.kind === 'refund') {
    const paid = (await db.payments.where('orderId').equals(orderId).toArray()).reduce((s, x) => s + (x.kind === 'refund' ? -x.amountFils : x.amountFils), 0);
    if (input.amountFils > paid) throw new AppError('err.refundTooMuch');
  }
  const typedAt = nowIso();
  const earlier = !!input.date && input.date !== dubaiDate(typedAt);
  const now = earlier ? onDubaiDay(typedAt, input.date!) : typedAt;
  const movementId = uid();
  const payment = await db.transaction('rw', [db.payments, db.counters, db.cashMovements, db.events], async () => {
    const n = await nextNumber(`receipt-${year()}`);
    const p: Payment = {
      id: uid(),
      orderId,
      customerId: order.customerId,
      kind: input.kind,
      method: input.method,
      amountFils: input.amountFils,
      reference: input.reference?.trim() || undefined,
      receiptNumber: formatDocNumber('RC', year(), n),
      receivedAt: now,
      typedAt,
      ...(asksArrival({ method: input.method, kind: input.kind === 'refund' ? 'out' : 'in', date: dubaiDate(now) }) ? { arrived: false as const } : {}),
    };
    await db.payments.add(p);
    if (p.method === 'cash') {
      await db.cashMovements.add({
        id: movementId,
        at: now,
        direction: p.kind === 'refund' ? 'out' : 'in',
        amountFils: p.amountFils,
        reason: p.kind === 'refund' ? 'refund' : p.kind === 'prepayment' ? 'prepayment' : 'order_payment',
        orderId,
        paymentId: p.id,
      });
    }
    await logEvent(orderId, 'payment', { kind: p.kind, method: p.method, amount: p.amountFils, receipt: p.receiptNumber });
    return p;
  });
  // Paid on a day already counted: into that day's closing (the count had this money already).
  if (earlier) await placeInDay(`payment:${payment.id}`, input.date!, typedAt, payment.method === 'cash' ? movementId : undefined);
  await settleIfPaid(orderId);
  return payment;
}

/** After a payment (on the job, or within a "debt payment"): close the order and its debt when nothing is due any more. */
export async function settleIfPaid(orderId: string) {
  const b = await loadOrderBundle(orderId);
  if (!b) return;
  if (bundleAmountDue(b) > 0) return;
  for (const d of b.debts) if (d.status === 'open') await db.debts.update(d.id, { status: 'paid' });
  if (b.order.stage === 'delivered') await tryStage(orderId, 'closed');
}

/**
 * Quick invoice: the work and parts typed on the invoice screen are agreed with the customer in person
 * (a version and decisions are still recorded), marked done — bought parts as received — and the
 * invoice is issued. The job moves to "ready": it waits only for payment and pickup.
 */
export function quickInvoice(orderId: string, { day, shelf, total }: { day?: string; shelf?: boolean; /** v1.138: «Округлить» — the sum to come to, by a discount written here. */ total?: number } = {}): Promise<Invoice> {
  return oneAtATime(`invoice:${orderId}`, () => issueQuick(orderId, day, shelf, total));
}

/**
 * The job's number made sure before its paper (v0.84.2, audit 25/11): a job made here that the garage's server has not
 * had yet is sent first (a few seconds at most — in touch, its number is the server's at once); still not — it takes a
 * number the server keeps for this device, nobody else's, so its invoice is never another job's. Without one kept (an
 * older server, never in touch since) it stays as it was.
 */
async function sureJobNumber(orderId: string): Promise<void> {
  if (!jobUnsure(orderId)) return;
  await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 4000))]);
  if (!jobUnsure(orderId)) return;
  const order = await db.orders.get(orderId);
  if (!order) return;
  const n = await takeKeptNumber();
  if (n === undefined) return;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { number: n });
    await logEvent(orderId, 'renumbered', { from: order.number, to: n, kept: true });
  });
  jobsSure([orderId]);
}

async function issueQuick(orderId: string, day: string | undefined, shelf?: boolean, total?: number): Promise<Invoice> {
  await sureJobNumber(orderId);
  await settleGroups(orderId);
  // Everything that would stop the invoice — said before anything is written (audit 25/11: a day of a closed month
  // refused only after the version and the customer's answers were recorded for good).
  let b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  // (Not the unconfirmed lines — v0.88: they stay on the job, out of the invoice.)
  invoiceCheck(b, day, toInvoice(b));
  // v1.138: rounded in the window — the discount only now, with nothing left to stop the invoice.
  const round = total === undefined ? undefined : discountTo(billedOnly(b.items), total);
  if (round) {
    await setDiscount(orderId, round, { quiet: true, billed: true });
    b = (await loadOrderBundle(orderId)) ?? b;
  }
  const drafts = b.items.filter((i) => isToSend(i) && (i.kind !== 'discount' || itemAmounts(i).gross !== 0));
  if (drafts.length) {
    // v1.52 (the status audit: 139 of 154 «quotes sent in person» and 291 of 313 «agreed in person» were written here, in the
    // same minute): marked as agreed at the invoice — the history says so, not that a quote went.
    const v = await sendVersion(orderId, { via: 'in_person', atInvoice: true });
    await recordDecisions(
      v.id,
      drafts.map((i) => ({ itemId: i.id, decision: 'approve' as const })),
      'in_person',
      undefined,
      { atInvoice: true },
    );
  }
  // (v1.154.1: a percentage waiting with a line he has not answered yet is on the invoice for the lines he agreed to)
  await syncDiscount(orderId, { billed: true, why: 'invoice' });
  const approved = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.approvalState === 'approved');
  // One write for all of them (v1.61.1: line by line, 16 lines took 2 s of the invoice's 4 on the iPhone).
  await setDoneMany(approved.map((i) => i.id), { receive: true });
  const inv = await issueInvoice(orderId, undefined, { day });
  // v1.79: «Готово» takes the lines' oil and filters off the standing stock — what its window showed (services/shelf.ts). Only
  // here: a document carried over from before (a contractor's invoices, a PDF) takes nothing off today's shelf.
  if (shelf) await outShelf(orderId, inv.issuedAt);
  await tryStage(orderId, 'ready');
  // Issued again for a car gone on credit (v0.34): paid already in full — the debt is settled, the job closes.
  await settleIfPaid(orderId);
  return inv;
}

/** What stops an invoice of these lines on that day; the moment it is issued at. */
function invoiceCheck(b: NonNullable<Awaited<ReturnType<typeof loadOrderBundle>>>, day: string | undefined, items = b.items): string {
  const typed = nowIso();
  // Open for changes (v1.107): it keeps its own moment, unless another day is picked.
  const open = amendingInvoice(b.invoices);
  const own = open && dubaiDate(open.issuedAt);
  if (day && day > dubaiDate(typed)) throw new AppError('err.futureDate');
  if (day && day !== own && day < jobDay(b.order)) throw new AppError('err.beforeJobDay');
  const issuedAt = open && (!day || day === own) ? open.issuedAt : atDay(day, typed);
  // Not on a day of the customer's closed month (v0.69).
  assertDayOpen(b.customer, dubaiDate(issuedAt));
  if (activeInvoice(b.invoices)) throw new AppError('err.invoiceExists');
  const billed = items.filter((i) => i.approvalState === 'approved');
  if (!billed.some((i) => i.kind !== 'discount')) throw new AppError('err.nothingToInvoice');
  // v1.154.1: an amount off that outgrew the lines (the dear one refused or taken off) — no invoice below nothing.
  if (grossOf(billed) < 0) throw new AppError('err.discountTooBig');
  // A paper in nobody's name is no invoice: the screens ask for it and go on (ui/hooks.ts `useAction`).
  if (!garageNamed(b.settings.name)) throw new AppError('err.garageName');
  return issuedAt;
}

/**
 * `day` (v0.53): the invoice issued on an earlier day — a job typed in after the fact; not after today, not before the
 * job's own day. Its number takes that day's year.
 * v1.107: the job's invoice open for changes (`editInvoice`) is written anew itself — the same record, number and day; what it said
 * before stays in its `edits`; nothing changed — it is only closed again.
 */
export async function issueInvoice(orderId: string, type?: Exclude<InvoiceType, 'credit_note'>, { day }: { day?: string } = {}): Promise<Invoice> {
  await sureJobNumber(orderId);
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const issuedAt = invoiceCheck(b, day);
  // v1.56: the job's parts — one invoice, a section each (domain/lineGroups.ts).
  const lines = invoiceLines(b.items, 'en', sectionsOf(b.order, b.items));
  const s = b.settings;
  const c = b.customer;
  const invType = type ?? chooseInvoiceType(c);
  const seller: PartySnapshot = { name: s.name, nameAr: s.nameAr, address: s.address, addressAr: s.addressAr, trn: s.trn, phone: s.phone, email: s.email };
  const buyer: PartySnapshot = { name: c.type === 'company' && c.companyName ? c.companyName : c.name, address: c.address, trn: c.trn, phone: c.phone, email: c.email };
  const yearOf = (iso: string) => Number(dubaiDate(iso).slice(0, 4));
  return db.transaction('rw', [db.invoices, db.counters, db.events], async () => {
    // Asked again inside the write (audit 25/11): an invoice issued since the check above — no second one with its number.
    const kept = await db.invoices.where('orderId').equals(orderId).toArray();
    if (activeInvoice(kept)) throw new AppError('err.invoiceExists');
    const open = amendingInvoice(kept);
    if (open) {
      const was = invoiceSays(open);
      const says = { number: yearOf(issuedAt) === yearOf(open.issuedAt) ? open.number : jobDocNumber('INV', yearOf(issuedAt), b.order.number), type: invType, issuedAt, seller, buyer, lines, ...invoiceTotals(lines) };
      if (sameSaid(was, says)) {
        await rewriteInvoice(open.id, { amending: undefined });
        return { ...open, amending: undefined };
      }
      const edits = [...(open.edits ?? []), { at: nowIso(), was }];
      await rewriteInvoice(open.id, { ...says, edits, amending: undefined });
      await logEvent(orderId, 'invoice_changed', { number: says.number, from: was.totalFils, to: says.totalFils });
      return { ...open, ...says, edits, amending: undefined };
    }
    // The job's own number (v0.42.3): the invoice in force has it; the one a credit note cancelled before becomes «-1»
    // (the garage's server renames it — invoices never change here).
    const inv: Invoice = {
      id: uid(),
      number: jobDocNumber('INV', yearOf(issuedAt), b.order.number),
      type: invType,
      orderId,
      issuedAt,
      seller,
      buyer,
      lines,
      ...invoiceTotals(lines),
      currency: 'AED',
      status: 'issued',
    };
    await db.invoices.add(inv);
    await logEvent(orderId, 'invoice', { number: inv.number, total: inv.totalFils });
    return inv;
  });
}

/** The same thing said (a field left out and one with nothing in it are the same). */
function sameSaid(a: unknown, b: unknown): boolean {
  const plain = (x: unknown): unknown => (Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, plain(v)])) : x);
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}

/** The accountant's way (v1.107: the other one is `editInvoice`): a credit note cancels an invoice, then a corrected one can be issued. */
export async function issueCreditNote(invoiceId: string, reason: string): Promise<Invoice> {
  const orig = await db.invoices.get(invoiceId);
  if (!orig || orig.type === 'credit_note') throw new AppError('err.notFound');
  if (orig.status !== 'issued') throw new AppError('err.alreadyCredited');
  if (!reason.trim()) throw new AppError('err.reasonRequired');
  const order = await db.orders.get(orig.orderId);
  return db.transaction('rw', [db.invoices, db.counters, db.events], async () => {
    // The job's own number too (v0.42.3): «CN-2026-319», a second one — «-2».
    const before = await db.invoices.where('orderId').equals(orig.orderId).filter((i) => i.type === 'credit_note').count();
    const cn: Invoice = {
      ...orig,
      id: uid(),
      number: jobDocNumber('CN', year(), order?.number ?? 0, before + 1),
      type: 'credit_note',
      originalInvoiceId: orig.id,
      issuedAt: nowIso(),
      reason: reason.trim(),
      status: 'issued',
    };
    await db.invoices.add(cn);
    // Cancelled, it gives the job's own number to the invoice issued next (v0.42.3): «INV-2026-319» → «-1», «-2» in the
    // order they were cancelled — as the garage's server numbers them (server/src/numbers.mjs).
    const cancelled = await db.invoices.where('orderId').equals(orig.orderId).filter((i) => i.type !== 'credit_note' && i.status === 'credited' && i.id !== orig.id).count();
    const base = jobDocNumber('INV', Number(dubaiDate(orig.issuedAt).slice(0, 4)), order?.number ?? 0);
    if (orig.amending) await rewriteInvoice(orig.id, { amending: undefined });
    await db.invoices.update(orig.id, { status: 'credited', number: `${base}-${cancelled + 1}` });
    await logEvent(orig.orderId, 'credit_note', { number: cn.number, original: orig.number, reason });
    return cn;
  });
}

/**
 * A discount once the invoice is out, the accountant's way: it is cancelled with a credit note and a new invoice with the
 * discount is issued at once (same type); payments already made count towards it. The total cannot drop below what was paid —
 * that would be a refund.
 */
export async function discountIssuedInvoice(orderId: string, spec: DiscountSpec | null): Promise<{ credit: Invoice; invoice: Invoice }> {
  const { credit, invoice } = await discountIssued(orderId, spec, false);
  return { credit: credit!, invoice };
}
/** The same discount written into the invoice itself (v1.107): its number and day stay, no credit note. */
export async function discountInInvoice(orderId: string, spec: DiscountSpec | null): Promise<Invoice> {
  return (await discountIssued(orderId, spec, true)).invoice;
}
async function discountIssued(orderId: string, spec: DiscountSpec | null, inPlace: boolean): Promise<{ credit?: Invoice; invoice: Invoice }> {
  await assertJobOpen(orderId);
  const done = await db.transaction('rw', db.tables, async () => {
    const [invoices, items, payments] = await Promise.all([
      db.invoices.where('orderId').equals(orderId).toArray(),
      db.items.where('orderId').equals(orderId).toArray(),
      db.payments.where('orderId').equals(orderId).toArray(),
    ]);
    const inv = activeInvoice(invoices);
    if (!inv || inv.type === 'credit_note') throw new AppError('err.notFound');
    // Only the invoiced lines are issued again: lines added since would slip onto the new invoice unasked.
    if (items.some((i) => isToSend(i) && i.kind !== 'discount')) throw new AppError('err.discountDrafts');
    const before = grossOf(discountBase(billedOnly(items)));
    const off = spec ? discountGross(spec, before) : 0;
    if (spec && !(off > 0)) throw new AppError('err.amountRequired');
    if (off > before) throw new AppError('err.discountTooBig');
    if (before - off < paidNet(payments)) throw new AppError('err.discountOverPaid');
    if (before - off === inv.totalFils) throw new AppError('err.discountSame');
    const credit = inPlace ? undefined : await issueCreditNote(inv.id, off ? `Discount ${formatAed(off, 'en')}` : 'Discount withdrawn');
    if (inPlace) await rewriteInvoice(inv.id, { amending: { at: nowIso(), stage: (await db.orders.get(orderId))!.stage } });
    const ids = await setDiscount(orderId, spec, { quiet: true, billed: true });
    if (ids.length) {
      // The garage gives it in person: recorded like the quick invoice's lines — agreed and done.
      const v = await sendVersion(orderId, { via: 'in_person', kind: 'price_change', reason: 'Discount' });
      await recordDecisions(v.id, ids.map((itemId) => ({ itemId, decision: 'approve' as const })), 'in_person');
      for (const id of ids) await setDone(id, true);
    }
    const invoice = await issueInvoice(orderId, inv.type);
    await logEvent(orderId, 'discount', { amount: off, pct: spec && 'pctBp' in spec ? spec.pctBp : undefined, credit: credit?.number, invoice: invoice.number });
    return { credit, invoice };
  });
  // A debt (v0.34: a discount on a car gone on credit too) that the discount leaves nothing of is settled.
  await settleIfPaid(orderId);
  return done;
}

export async function createDebt(orderId: string, amountFils: number, dueDate: string, signature: Blob): Promise<Debt> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (!(amountFils > 0) || !dueDate) throw new AppError('err.amountRequired');
  const id = uid();
  const sig = await addMedia({ ownerType: 'debt', ownerId: id, slot: 'signature', file: signature, kind: 'signature', compress: false, locked: true });
  const debt: Debt = { id, orderId, customerId: order.customerId, amountFils, dueDate, signatureMediaId: sig.id, signedAt: nowIso(), status: 'open' };
  await db.transaction('rw', db.debts, db.events, async () => {
    await db.debts.add(debt);
    await logEvent(orderId, 'debt', { amount: amountFils, dueDate });
  });
  return debt;
}

// ---------- Cash ----------

export async function addCashMovement(input: { direction: 'in' | 'out'; amountFils: number; reason: CashReason; note?: string }): Promise<string> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  if ((input.reason === 'other' || input.reason === 'adjustment' || input.reason === 'collection') && !input.note?.trim()) {
    throw new AppError('err.commentRequired');
  }
  const id = uid();
  await db.cashMovements.add({ id, at: nowIso(), ...input, note: input.note?.trim() || undefined });
  return id;
}

export async function cashState() {
  const [open, closings, settings] = await Promise.all([
    db.cashMovements.filter((m) => !m.closingId).sortBy('at'),
    db.cashClosings.toArray(),
    db.settings.get('main'),
  ]);
  // The last count by the moment it was made: two closings of one day are not told apart by their date.
  const last = closings.sort((a, b) => a.closedAt.localeCompare(b.closedAt))[closings.length - 1];
  // Before the first closing the cash box starts from the book's opening cash ("Cash Start").
  const opening = last?.actualFils ?? settings?.cashStartFils ?? 0;
  const t = cashTotals(open);
  // Each movement at the moment of its operation: an income, an expense or a payment of a credit has its own
  // day (typed a day later, or a row of a money sheet brought in) — in that order, with what was in the box after it.
  const entries = await entriesOf(open);
  const placed = open
    .map((m) => {
      const e = entryOf(m, entries);
      const date = e?.date ?? dubaiDate(m.at);
      // The time is shown when it is the operation's own (made that day), not the day a sheet was brought in.
      return { m, date, timed: !e || dubaiDate(m.at) === e.date, key: `${date} ${e?.createdAt ?? m.at} ${m.at}` };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  let box = opening;
  const lines = placed.map(({ m, date, timed }) => {
    box += m.direction === 'in' ? m.amountFils : -m.amountFils;
    return { m, date, timed, after: box };
  });
  return { opening, movements: open, lines, inFils: t.inFils, outFils: t.outFils, expected: opening + t.inFils - t.outFils, lastClosing: last };
}

/**
 * The cash in the box an entry of this day is taken from (v1.147, «в кассе останется …» in the expense's sheet). Nothing when it is not
 * known: a day counted already (the money was gone by that count — the box now does not move), or a box nobody ever gave a start to that
 * went below zero (the app does not know what was in it). `takesFils` — the entry's cash, as typed so far. (v1.154.1: others' forgotten cash
 * it moves is in the sum — what the sheet says stays is what stays.)
 */
export async function cashBoxFor(day: string, takesFils = 0): Promise<number | undefined> {
  const place = await placeOfNew(day, -takesFils);
  if (place.closingId && !place.boxFils) return undefined;
  const box = await knownBox();
  return box === undefined ? undefined : box + place.boxFils + takesFils;
}

/** What «Касса» says is in the box; nothing — nobody ever gave it a start, and it is below zero. */
async function knownBox(): Promise<number | undefined> {
  const [st, settings] = await Promise.all([cashState(), db.settings.get('main')]);
  return !!st.lastClosing || settings?.cashStartFils !== undefined || st.expected > 0 ? st.expected : undefined;
}

/** The cash there is to give out now (v1.161, «Зарплаты») — the sum of «Касса». Nothing when it is not known, or below zero: something is not written. */
export async function cashToGive(): Promise<number | undefined> {
  const box = await knownBox();
  return box === undefined || box < 0 ? undefined : box;
}

export async function closeCashDay(actualFils: number, comment?: string): Promise<CashClosing> {
  const st = await cashState();
  const today = dubaiDate();
  const box = boxDay(st.lines.map((l) => l.date), st.lastClosing, today);
  // (v1.153: one day closed twice with nothing in between — a second tap, another device: the first one stands)
  if (box.state === 'closed' && box.day >= today) throw new AppError('err.dayClosed');
  const diff = actualFils - st.expected;
  if (diff !== 0 && !comment?.trim()) throw new AppError('err.diffCommentRequired');
  const closing: CashClosing = {
    id: uid(),
    // (the day whose money it counts — yesterday's, when it was forgotten and nothing moved since)
    date: box.state === 'closed' ? today : box.day,
    openingFils: st.opening,
    cashInFils: st.inFils,
    cashOutFils: st.outFils,
    expectedFils: st.expected,
    actualFils,
    diffFils: diff,
    comment: comment?.trim() || undefined,
    cardTotalFils: 0,
    transferTotalFils: 0,
    closedAt: nowIso(),
  };
  await db.transaction('rw', [...countTables(), db.orders], async () =>
    keepBeside(`closing:${closing.id}`, async () => {
      await db.cashClosings.add(closing);
      for (const m of st.movements) await putInto(m, closing.id);
      const closings = new Set([closing.id]);
      // (v1.154.1: not what was expected — was it this count, not the early one of the day before, that missed its forgotten cash?)
      if (diff) await settleByCount(closings, undefined, putInto, closing.id, diff);
      // Card and transfer: the job payments this count counted (services/cashDays.ts) — not one typed for a day
      // counted before, nor one moved past this moment.
      await recountClosings(closings);
    }),
  );
  return (await db.cashClosings.get(closing.id)) ?? closing;
}

/**
 * Why a count differs, written after it was made (v1.146, from «Отчёт дня»): a day that matched is moved by a later edit, and its
 * difference has no words of its own. Gives back what stood there — for «Отменить».
 */
export async function setClosingReason(id: string, comment: string | undefined): Promise<string | undefined> {
  const c = await db.cashClosings.get(id);
  if (!c) return undefined;
  await db.cashClosings.update(id, { comment: comment?.trim() || undefined });
  return c.comment;
}

// ---------- Expenses ----------

export interface ExpenseInput {
  date: string;
  categoryId: string;
  amountFils: number;
  vatFils: number;
  vendor?: string;
  /** The supplier it was bought from (v0.50.2). */
  supplierId?: string;
  /** "credit" — not paid yet: no money moves, the garage owes it (services/debts.ts, `payCredit`). */
  method: ExpenseMethod;
  /** v1.138: the paper did not say the way (`Expense.wayAsk`). */
  wayAsk?: boolean;
  /** What it was spent on: a job, or a car / a customer without a job. */
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  note?: string;
  /** The receipt's positions (v0.77): a list of their own, not in the note. */
  lines?: PaperLine[];
  overLimitComment?: string;
  /** v1.140: the money is spent already (a receipt scanned, the old sheet read) — the category's limit is not asked about. */
  noLimit?: true;
  receipt?: Blob;
  /** v1.107: 'wait' — no category picked: it stands in `categoryId` («Прочее») until the garage's AI sorts it; 'off' — «Прочее» by hand. */
  catAi?: 'wait' | 'off';
  /** Read off a scanned receipt (v0.81): on a job by hand, to the boss by hand only. */
  scanned?: boolean;
  /**
   * Paid in parts (v0.58, the user: «часть наличными, а часть в кредит остаётся»): a part a way, adding up to
   * `amountFils` — each saved as an expense of its own (its cash moves, its credit is owed), the VAT shared by their sums,
   * the receipt with each; `method` is then not read. One transaction: all the parts or none.
   */
  parts?: ExpensePart[];
  /**
   * On credit — whom the garage owes (v0.61): a person who paid for it (one of the list, or new), a supplier of the base,
   * or the seller by its name (services/lenders.ts). Not read when nothing is on credit; a person goes on the credit part only.
   */
  owedTo?: OwedPick;
  /**
   * Whom it is paid to (v1.61: a debt given back — «Долги»): a person — his `lenderId` on every part; a supplier or a seller —
   * the seller of every part. Not read when it is on credit (`owedTo` says whom).
   */
  paidTo?: OwedPick;
}

export async function categoryMonthSpent(categoryId: string, month: string = monthKey()): Promise<number> {
  const list = await db.expenses.where('categoryId').equals(categoryId).filter((e) => e.date.startsWith(month) && !e.voidedAt).toArray();
  return list.reduce((s, e) => s + e.amountFils, 0);
}

/** A new expense (the first part, when it is paid in parts — `ExpenseInput.parts`). */
export async function addExpense(input: ExpenseInput): Promise<Expense> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  const split = !!input.parts && input.parts.length > 1;
  if (split && !partsFit(input.amountFils, input.parts!)) throw new AppError('err.partsSum');
  const parts: ExpensePart[] = split ? input.parts! : [{ method: input.method, amountFils: input.amountFils }];
  const cat = await db.expenseCategories.get(input.categoryId);
  if (!cat) throw new AppError('err.categoryRequired');
  const spent = await categoryMonthSpent(cat.id, input.date.slice(0, 7));
  // (one waiting to be sorted is not «Прочее»'s: its limit is not asked about)
  if (input.catAi !== 'wait' && cat.monthlyLimitFils > 0 && spent + input.amountFils > cat.monthlyLimitFils && !input.noLimit && !input.overLimitComment?.trim()) {
    throw new AppError('err.overLimitComment');
  }
  // A job brings its car and customer; a car brings its owner.
  const order = input.orderId ? await db.orders.get(input.orderId) : undefined;
  const vehicleId = input.vehicleId || order?.vehicleId || undefined;
  const customerId = input.customerId || order?.customerId || (vehicleId ? (await db.vehicles.get(vehicleId))?.customerId : undefined) || undefined;
  const ids = parts.map(() => uid());
  const vats = split ? shareVat(input.vatFils, parts) : [input.vatFils];
  const createdAt = nowIso();
  const owe = input.owedTo && parts.some((p) => p.method === 'credit') ? input.owedTo : undefined;
  const list: Expense[] = [];
  for (const [i, p] of parts.entries()) {
    // The receipt with each part: a part is an operation of its own (deleted with its photos).
    const receiptMediaId = input.receipt ? (await addMedia({ ownerType: 'expense', ownerId: ids[i], slot: 'receipt', file: input.receipt })).id : undefined;
    list.push({
      id: ids[i],
      date: input.date,
      categoryId: input.categoryId,
      amountFils: p.amountFils,
      vatFils: vats[i],
      vendor: input.vendor?.trim() || undefined,
      supplierId: input.supplierId || undefined,
      method: p.method,
      receiptMediaId,
      orderId: input.orderId || undefined,
      vehicleId,
      customerId,
      note: input.note?.trim() || undefined,
      lines: cleanPaperLines(input.lines),
      overLimitComment: input.overLimitComment?.trim() || undefined,
      ...(input.scanned ? { scanned: true as const } : {}),
      ...(input.wayAsk && (!split || p.method === 'cash') ? { wayAsk: true as const } : {}),
      ...(input.catAi ? { catAi: input.catAi } : {}),
      createdAt,
      splitId: split ? ids[0] : undefined,
    });
  }
  const cash = list.filter((e) => e.method === 'cash').map((e) => ({ e, movementId: uid() }));
  await db.transaction('rw', db.expenses, db.cashMovements, db.lenders, async () => {
    // Whom it is owed to (v0.61; v1.111 — a supplier who paid for another shop too): on the credit part; the seller of every part
    // stays the shop. Whom it is paid to (v1.61, «Долги»): on every part, a supplier — its seller.
    if (owe) {
      const f = await owedFields(owe, list[0]);
      for (const e of list) if (e.method === 'credit') Object.assign(e, f);
    } else if (input.paidTo) {
      const f = await paidFields(input.paidTo);
      for (const e of list) Object.assign(e, { ...(f.lenderId ? { lenderId: f.lenderId } : {}), vendor: f.vendor || undefined, supplierId: f.supplierId || undefined });
    }
    await db.expenses.bulkAdd(list);
    for (const { e, movementId } of cash) {
      await db.cashMovements.add({ id: movementId, at: e.createdAt, direction: 'out', amountFils: e.amountFils, reason: 'expense', expenseId: e.id, note: e.vendor ?? e.note });
    }
  });
  // Spent on a day already counted: into that day's closing (the count had this money gone already).
  for (const { e, movementId } of cash) if (e.date !== dubaiDate(e.createdAt)) await placeInDay(`expense:${e.id}`, e.date, e.createdAt, movementId);
  return list[0];
}

// ---------- Salaries ----------

/**
 * Money given to an employee — an advance, the salary or a bonus for a month (v1.25: any day up to today, a note, and his
 * signature that he got it — the picture goes with the payment). Its expense of «Зарплаты» is the money: its cash, its
 * day, its way; the payment says whose and for which month. A deduction moves no money — `addDeduction` (services/payroll.ts).
 */
export async function paySalary(input: {
  employeeId: string;
  month: string;
  kind: Exclude<SalaryPayment['kind'], 'deduction'>;
  amountFils: number;
  method: PayMethod;
  date?: string;
  note?: string;
  signature?: Blob;
}): Promise<string> {
  if (!(input.amountFils > 0)) throw new AppError('err.amountRequired');
  const date = input.date ?? dubaiDate();
  if (date > dubaiDate()) throw new AppError('err.futureDate');
  const [emp, cat] = await Promise.all([db.employees.get(input.employeeId), db.expenseCategories.where('code').equals('salaries').first()]);
  if (!emp || !cat) throw new AppError('err.notFound');
  const note = input.note?.trim() || undefined;
  const expense = await addExpense({
    date,
    categoryId: cat.id,
    amountFils: input.amountFils,
    vatFils: 0,
    vendor: emp.name,
    method: input.method,
    note,
  });
  const id = uid();
  const signatureMediaId = input.signature ? await addSignature(id, input.signature) : undefined;
  const paidAt = nowIso();
  await db.salaryPayments.add({
    id,
    employeeId: input.employeeId,
    month: input.month,
    kind: input.kind,
    amountFils: input.amountFils,
    method: input.method,
    paidAt,
    expenseId: expense.id,
    note,
    ...(signatureMediaId ? { signatureMediaId, signedAt: paidAt } : {}),
  });
  // Its expense: the payment's «Отменить» takes it away (with the salary record, its signature and the cash, `removeEntry`).
  return expense.id;
}

export type { CashMovement };
